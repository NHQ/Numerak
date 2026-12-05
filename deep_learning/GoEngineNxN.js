/**
 * GoEngineNxN: General Scale-Invariant Pure-Integer N x N Go Engine (5x5 .. 19x19),
 * Tight Tactical Heuristics, 32-Feature Graph Extractor, and Pure-Integer Batched-GPU PUCT MCTS.
 *
 * Designed to scale Numerak's pure-integer Golden GNN (`GoldenGraphWebGPU`) smoothly from
 * 5x5 -> 9x9 -> 13x13 -> 19x19 (361 intersections + Pass = 362 actions) with zero float math
 * inside tree scoring or neural evaluation.
 */

import { GoldenIntRNG } from './GoldenCSP.js';
import { GoBoardFeaturesWebGPU } from './GoBoardFeaturesWebGPU.js';

export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;

const COL_LETTERS = 'ABCDEFGHJKLMNOPQRST'; // Standard Go coordinates (skips 'I')

export const GO_NXN_FEATURE_SCHEMA_V2 = [
    { bit: 0, name: 'own_stone', description: 'Friendly stone (current player POV)' },
    { bit: 1, name: 'opp_stone', description: 'Opponent stone (current player POV)' },
    { bit: 2, name: 'empty_cell', description: 'Empty intersection' },
    { bit: 3, name: 'own_lib_1', description: 'Friendly stone in Atari (1 liberty)' },
    { bit: 4, name: 'own_lib_2', description: 'Friendly stone with 2 liberties' },
    { bit: 5, name: 'own_lib_3plus', description: 'Friendly stone with 3 or more liberties' },
    { bit: 6, name: 'opp_lib_1', description: 'Opponent stone in Atari (1 liberty)' },
    { bit: 7, name: 'opp_lib_2', description: 'Opponent stone with 2 liberties' },
    { bit: 8, name: 'opp_lib_3plus', description: 'Opponent stone with 3 or more liberties' },
    { bit: 9, name: 'legal_move', description: 'Legal move for current player (Ko/suicide checked)' },
    { bit: 10, name: 'captures_opp', description: 'Empty legal move that immediately captures opponent stone(s)' },
    { bit: 11, name: 'saves_own_atari', description: 'Empty legal move rescuing friendly Atari group to >= 2 liberties' },
    { bit: 12, name: 'puts_opp_atari', description: 'Empty legal move adjacent to 2-liberty opponent group' },
    { bit: 13, name: 'self_atari', description: 'Non-capturing move leaving placed group in Atari (1 liberty)' },
    { bit: 14, name: 'own_true_eye', description: 'Exact orthogonal + diagonal friendly true eye' },
    { bit: 15, name: 'edge_line_1', description: '1st line (edge distance 0)' },
    { bit: 16, name: 'edge_line_2', description: '2nd line (edge distance 1)' },
    { bit: 17, name: 'edge_line_3', description: '3rd line (edge distance 2)' },
    { bit: 18, name: 'edge_line_4plus', description: '4th line or center (edge distance >= 3)' },
    { bit: 19, name: 'prev_move', description: 'Opponent last played move' },
    { bit: 20, name: 'prev_move_orth', description: 'Orthogonally adjacent to opponent last move' },
    { bit: 21, name: 'prev_move_diag', description: 'Diagonally adjacent to opponent last move' },
    { bit: 22, name: 'adj_own_stone', description: 'Orthogonally adjacent to at least one friendly stone' },
    { bit: 23, name: 'adj_opp_stone', description: 'Orthogonally adjacent to at least one opponent stone' },
    { bit: 24, name: 'semeai_counter_atari', description: 'Capturing-race move putting enemy in Atari while adjacent to threatened friendly group' },
    { bit: 25, name: 'multi_stone_capture', description: 'Empty legal move immediately capturing 2 or more opponent stones' },
    { bit: 26, name: 'strong_shape_connect', description: 'Tiger mouth or solid connection under enemy contact with >= 2 liberties' },
    { bit: 27, name: 'cut_enemy_stones', description: 'Cutting or peeping point between 2+ opponent stones with >= 2 liberties' },
    { bit: 28, name: 'bouzy_own_zone', description: '2-hop pure-integer Bouzy influence >= +10 (friendly territory/moyo)' },
    { bit: 29, name: 'bouzy_opp_zone', description: '2-hop pure-integer Bouzy influence <= -10 (opponent territory/moyo)' },
    { bit: 30, name: 'bouzy_contested_frontier', description: 'Contested territorial boundary near active stones' },
    { bit: 31, name: 'fuseki_open_corner', description: 'Unoccupied corner quadrant 4-4 or 3-4 opening point' }
];

export function defaultKomiHalfPts(N) {
    if (N <= 5) return 1;   // 0.5
    if (N <= 7) return 7;   // 3.5
    if (N <= 9) return 11;  // 5.5
    if (N <= 13) return 13; // 6.5
    return 15;              // 7.5 (standard 19x19 area-scoring komi)
}

export function formatGoCoord(move, N) {
    const pass = N * N;
    if (move === pass || move < 0 || move >= pass) return 'PASS';
    const r = (move / N) | 0;
    const c = move % N;
    return `${COL_LETTERS[c] || '?'}${N - r}`;
}

export function parseGoCoord(coordStr, N) {
    if (typeof coordStr === 'number') {
        return coordStr >= 0 && coordStr <= N * N ? (coordStr | 0) : -1;
    }
    if (typeof coordStr !== 'string') return -1;
    const s = coordStr.trim().toUpperCase();
    if (s === 'PASS' || s === 'TT' || s === '') return N * N;
    const col = COL_LETTERS.indexOf(s[0]);
    const rowNum = Number.parseInt(s.slice(1), 10);
    if (col < 0 || col >= N || !Number.isFinite(rowNum) || rowNum < 1 || rowNum > N) return -1;
    const r = N - rowNum;
    return r * N + col;
}

export function isqrtInt(n) {
    if (n <= 0) return 0;
    if (n < 4) return 1;
    let x = n;
    let y = (x + 1) >> 1;
    while (y < x) {
        x = y;
        y = (x + Math.trunc(n / x)) >> 1;
    }
    return x;
}

// Per-board-size cached geometry & 64-bit Golden Zobrist tables
const GEOM_CACHE = new Map();

export function getGoGeometry(N) {
    if (GEOM_CACHE.has(N)) return GEOM_CACHE.get(N);
    const numCells = N * N;
    const orth = Array.from({ length: numCells }, (_, idx) => {
        const r = (idx / N) | 0;
        const c = idx % N;
        const list = [];
        if (r > 0) list.push(idx - N);
        if (r + 1 < N) list.push(idx + N);
        if (c > 0) list.push(idx - 1);
        if (c + 1 < N) list.push(idx + 1);
        return list;
    });
    const diag = Array.from({ length: numCells }, (_, idx) => {
        const r = (idx / N) | 0;
        const c = idx % N;
        const list = [];
        if (r > 0 && c > 0) list.push(idx - N - 1);
        if (r > 0 && c + 1 < N) list.push(idx - N + 1);
        if (r + 1 < N && c > 0) list.push(idx + N - 1);
        if (r + 1 < N && c + 1 < N) list.push(idx + N + 1);
        return list;
    });
    const edgeDist = new Uint8Array(numCells);
    for (let idx = 0; idx < numCells; idx++) {
        const r = (idx / N) | 0;
        const c = idx % N;
        edgeDist[idx] = Math.min(r, N - 1 - r, c, N - 1 - c);
    }

    const zRng = new GoldenIntRNG((0x9E3779B9 ^ (N * 2654435761)) >>> 0);
    const zobrist = Array.from({ length: numCells }, () => {
        const mk = () => (BigInt(zRng.nextU32()) << 32n) | BigInt(zRng.nextU32());
        return [0n, mk(), mk()];
    });
    const zobristTurn = (BigInt(zRng.nextU32()) << 32n) | BigInt(zRng.nextU32());

    const edgesType0 = [];
    const edgesType1 = [];
    for (let u = 0; u < numCells; u++) {
        for (const v of orth[u]) edgesType0.push([u, v]);
        for (const v of diag[u]) edgesType1.push([u, v]);
    }

    const geom = {
        N,
        numCells,
        passMove: numCells,
        numActions: numCells + 1,
        orth,
        diag,
        edgeDist,
        zobrist,
        zobristTurn,
        topology: { numNodes: numCells, edgesType0, edgesType1 }
    };
    GEOM_CACHE.set(N, geom);
    return geom;
}

export function transformNxNCoord(idx, N, sym) {
    const pass = N * N;
    if (idx === pass || idx < 0 || idx >= pass) return idx;
    let r = (idx / N) | 0;
    let c = idx % N;
    if (sym & 4) { const t = r; r = c; c = t; }
    if (sym & 1) r = N - 1 - r;
    if (sym & 2) c = N - 1 - c;
    return r * N + c;
}

export function transformNxNBoard(board, N, sym) {
    const out = new Uint8Array(N * N);
    for (let i = 0; i < N * N; i++) {
        out[transformNxNCoord(i, N, sym)] = board[i];
    }
    return out;
}

export function flipNxNBoard(board) {
    const out = new Uint8Array(board.length);
    for (let i = 0; i < board.length; i++) {
        out[i] = board[i] === BLACK ? WHITE : (board[i] === WHITE ? BLACK : EMPTY);
    }
    return out;
}

/**
 * Fast, pure-integer N x N Go Board (5x5 .. 19x19) with zero-allocation scratch BFS,
 * exact captures, simple Ko + optional Superko, true-eye detection, and tight tactical scoring.
 */
export class GoBoardNxN {
    constructor(N = 9, komiHalfPts = null) {
        this.N = N;
        this.geom = getGoGeometry(N);
        this.numCells = N * N;
        this.passMove = this.numCells;
        this.komiHalfPts = komiHalfPts !== null ? komiHalfPts : defaultKomiHalfPts(N);

        this.cells = new Uint8Array(this.numCells);
        this.toPlay = BLACK;
        this.koPoint = -1;
        this.prevMove = -1;
        this.consecutivePasses = 0;
        this.plies = 0;
        this.blackCaptures = 0;
        this.whiteCaptures = 0;
        this.hash = this.geom.zobristTurn;

        // Reusable zero-GC BFS scratch buffers
        this._stamp = 1;
        this._vis = new Int32Array(this.numCells);
        this._libVis = new Int32Array(this.numCells);
        this._queue = new Int32Array(this.numCells);
    }

    clone() {
        const b = new GoBoardNxN(this.N, this.komiHalfPts);
        b.cells.set(this.cells);
        b.toPlay = this.toPlay;
        b.koPoint = this.koPoint;
        b.prevMove = this.prevMove;
        b.consecutivePasses = this.consecutivePasses;
        b.plies = this.plies;
        b.blackCaptures = this.blackCaptures;
        b.whiteCaptures = this.whiteCaptures;
        b.hash = this.hash;
        return b;
    }

    _nextStamp() {
        this._stamp++;
        if (this._stamp > 0x70000000) {
            this._vis.fill(0);
            this._libVis.fill(0);
            this._stamp = 1;
        }
        return this._stamp;
    }

    /**
     * Inspects connected chain starting at startIdx. Returns { color, count, liberties, stones (slice) }.
     */
    inspectChain(startIdx) {
        const cells = this.cells;
        const orth = this.geom.orth;
        const color = cells[startIdx];
        const st = this._nextStamp();
        const vis = this._vis;
        const libVis = this._libVis;
        const q = this._queue;

        let head = 0;
        let tail = 0;
        q[tail++] = startIdx;
        vis[startIdx] = st;
        let liberties = 0;

        while (head < tail) {
            const cur = q[head++];
            const nbs = orth[cur];
            for (let k = 0; k < nbs.length; k++) {
                const nb = nbs[k];
                const v = cells[nb];
                if (v === EMPTY) {
                    if (libVis[nb] !== st) {
                        libVis[nb] = st;
                        liberties++;
                    }
                } else if (v === color && vis[nb] !== st) {
                    vis[nb] = st;
                    q[tail++] = nb;
                }
            }
        }
        return { color, count: tail, liberties, stones: q.subarray(0, tail) };
    }

    /**
     * Collects up to `maxCollect` distinct empty liberty coordinates for the chain containing `startIdx`.
     */
    getChainLibertyList(startIdx, maxCollect = 4) {
        const cells = this.cells;
        const orth = this.geom.orth;
        const color = cells[startIdx];
        if (color === EMPTY) return [];
        const st = this._nextStamp();
        const vis = this._vis;
        const libVis = this._libVis;
        const q = this._queue;
        const libsOut = [];

        let head = 0;
        let tail = 0;
        q[tail++] = startIdx;
        vis[startIdx] = st;

        while (head < tail) {
            const cur = q[head++];
            const nbs = orth[cur];
            for (let k = 0; k < nbs.length; k++) {
                const nb = nbs[k];
                const v = cells[nb];
                if (v === EMPTY) {
                    if (libVis[nb] !== st) {
                        libVis[nb] = st;
                        libsOut.push(nb);
                        if (libsOut.length >= maxCollect) return libsOut;
                    }
                } else if (v === color && vis[nb] !== st) {
                    vis[nb] = st;
                    q[tail++] = nb;
                }
            }
        }
        return libsOut;
    }

    /**
     * Exact bounded pure-integer 1-liberty Ladder (Shicho) reader.
     * Given a chain at `targetCell` that currently has <= 2 liberties and it is the ATTACKER's turn
     * (opponent of `targetColor`), returns `true` if the attacker can force capture within `maxDepth` plies.
     */
    isChainLadderCaptured(targetCell, maxDepth = 16) {
        const targetColor = this.cells[targetCell];
        if (targetColor === EMPTY) return true;
        const attacker = targetColor === BLACK ? WHITE : BLACK;
        const sim = this.clone();
        const orth = sim.geom.orth;

        const solveAttacker = (depth) => {
            if (sim.cells[targetCell] !== targetColor) return true;
            const libs = sim.getChainLibertyList(targetCell, 3);
            if (libs.length === 0) return true;
            if (libs.length === 1) return true; // Immediate capture on attacker's turn
            if (libs.length >= 3 || depth <= 0) return false;

            // Try both atari moves; attacker wins if either forces a capture
            for (let i = 0; i < 2; i++) {
                const mv = libs[i];
                sim.toPlay = attacker;
                const u = sim.playMove(mv);
                if (!u) continue;
                let captured = false;
                if (sim.cells[targetCell] !== targetColor) {
                    captured = true;
                } else {
                    const attLibs = sim.inspectChain(mv).liberties;
                    // Avoid giving defender an immediate counter-capture of the atari stone
                    if (attLibs >= 2) {
                        captured = solveDefender(depth - 1);
                    }
                }
                sim.undoMove(u);
                if (captured) return true;
            }
            return false;
        };

        const solveDefender = (depth) => {
            if (sim.cells[targetCell] !== targetColor) return true;
            const libs = sim.getChainLibertyList(targetCell, 3);
            if (libs.length === 0) return true;
            if (libs.length >= 2) return false; // Already escaped to >= 2 liberties
            if (depth <= 0) return false;

            // Check if defender can counter-capture any adjacent attacker chain in Atari
            const grp = sim.inspectChain(targetCell);
            const seenOpp = new Set();
            for (let s = 0; s < grp.count; s++) {
                const nbs = orth[grp.stones[s]];
                for (let k = 0; k < nbs.length; k++) {
                    const nb = nbs[k];
                    if (sim.cells[nb] === attacker && !seenOpp.has(nb)) {
                        seenOpp.add(nb);
                        const oppLibs = sim.getChainLibertyList(nb, 2);
                        if (oppLibs.length === 1) {
                            sim.toPlay = targetColor;
                            const uCap = sim.playMove(oppLibs[0]);
                            if (uCap) {
                                const escaped = sim.cells[targetCell] === targetColor && sim.getChainLibertyList(targetCell, 3).length >= 2;
                                sim.undoMove(uCap);
                                if (escaped) return false;
                            }
                        }
                    }
                }
            }

            // Otherwise defender must extend at the sole remaining liberty
            const escMove = libs[0];
            sim.toPlay = targetColor;
            const u = sim.playMove(escMove);
            if (!u) return true; // Suicide: cannot extend
            let captured = false;
            const postLibs = sim.getChainLibertyList(targetCell, 3).length;
            if (postLibs <= 1) {
                captured = true;
            } else if (postLibs >= 3) {
                captured = false;
            } else {
                captured = solveAttacker(depth - 1);
            }
            sim.undoMove(u);
            return captured;
        };

        return solveAttacker(maxDepth);
    }

    /**
     * Precomputes exact liberty count and group size per cell in O(N^2).
     */
    computeAllChainStats() {
        const cells = this.cells;
        const orth = this.geom.orth;
        const n = this.numCells;
        const libs = new Int32Array(n);
        const sizes = new Int32Array(n);
        const done = new Uint8Array(n);

        for (let i = 0; i < n; i++) {
            if (cells[i] === EMPTY || done[i]) continue;
            const grp = this.inspectChain(i);
            const l = grp.liberties;
            const sz = grp.count;
            for (let k = 0; k < sz; k++) {
                const s = grp.stones[k];
                done[s] = 1;
                libs[s] = l;
                sizes[s] = sz;
            }
        }
        return { libs, sizes };
    }

    /**
     * Exact Go true-eye detector:
     *   - All orthogonal neighbors must be friendly `color`
     *   - On edge/corner: 0 enemy/empty diagonals allowed (all diagonals friendly)
     *   - In interior: at most 1 non-friendly diagonal allowed (>= 3 friendly diagonals)
     */
    isTrueEye(idx, color) {
        const cells = this.cells;
        if (cells[idx] !== EMPTY) return false;
        const orth = this.geom.orth[idx];
        for (let k = 0; k < orth.length; k++) {
            if (cells[orth[k]] !== color) return false;
        }
        const diag = this.geom.diag[idx];
        const opp = color === BLACK ? WHITE : BLACK;
        let oppOrWeak = 0;
        for (let k = 0; k < diag.length; k++) {
            if (cells[diag[k]] === opp) oppOrWeak++;
        }
        if (diag.length < 4) return oppOrWeak === 0;
        return oppOrWeak <= 1;
    }

    /**
     * Plays move (0..N^2-1 or passMove) mutating the board if legal.
     * Returns an undo record on success, or null if illegal (occupied, Ko, suicide, Superko).
     */
    playMove(move, historySet = null) {
        const player = this.toPlay;
        const opp = player === BLACK ? WHITE : BLACK;
        const prevKo = this.koPoint;
        const prevMove = this.prevMove;
        const prevPasses = this.consecutivePasses;
        const prevHash = this.hash;

        if (move === this.passMove) {
            this.toPlay = opp;
            this.koPoint = -1;
            this.prevMove = this.passMove;
            this.consecutivePasses = prevPasses + 1;
            this.plies++;
            this.hash ^= this.geom.zobristTurn;
            return { move: this.passMove, player, opp, captured: null, prevKo, prevMove, prevPasses, prevHash, addedHash: null };
        }

        if (move < 0 || move >= this.numCells || this.cells[move] !== EMPTY || move === this.koPoint) {
            return null;
        }

        const cells = this.cells;
        const orth = this.geom.orth;
        const zob = this.geom.zobrist;

        cells[move] = player;
        let nextHash = prevHash ^ this.geom.zobristTurn ^ zob[move][player];

        // 1. Capture any 0-liberty adjacent opponent chains
        let captured = null;
        const nbs = orth[move];
        for (let k = 0; k < nbs.length; k++) {
            const nb = nbs[k];
            if (cells[nb] === opp) {
                const grp = this.inspectChain(nb);
                if (grp.liberties === 0) {
                    if (!captured) captured = [];
                    for (let j = 0; j < grp.count; j++) {
                        const s = grp.stones[j];
                        cells[s] = EMPTY;
                        nextHash ^= zob[s][opp];
                        captured.push(s);
                    }
                }
            }
        }

        // 2. Suicide check
        const selfGrp = this.inspectChain(move);
        if (selfGrp.liberties === 0) {
            cells[move] = EMPTY;
            if (captured) {
                for (let j = 0; j < captured.length; j++) cells[captured[j]] = opp;
            }
            return null;
        }

        // 3. Optional positional Superko check
        if (historySet && historySet.has(nextHash)) {
            cells[move] = EMPTY;
            if (captured) {
                for (let j = 0; j < captured.length; j++) cells[captured[j]] = opp;
            }
            return null;
        }

        // 4. Exact simple-Ko detection (single stone captured by single stone with 1 liberty)
        let newKo = -1;
        if (captured && captured.length === 1 && selfGrp.count === 1 && selfGrp.liberties === 1) {
            newKo = captured[0];
        }

        this.toPlay = opp;
        this.koPoint = newKo;
        this.prevMove = move;
        this.consecutivePasses = 0;
        this.plies++;
        this.hash = nextHash;
        if (captured) {
            if (player === BLACK) this.blackCaptures += captured.length;
            else this.whiteCaptures += captured.length;
        }
        if (historySet) historySet.add(nextHash);

        return {
            move,
            player,
            opp,
            captured,
            prevKo,
            prevMove,
            prevPasses,
            prevHash,
            addedHash: historySet ? nextHash : null
        };
    }

    undoMove(undo, historySet = null) {
        if (!undo) return;
        if (historySet && undo.addedHash !== null) historySet.delete(undo.addedHash);
        this.toPlay = undo.player;
        this.koPoint = undo.prevKo;
        this.prevMove = undo.prevMove;
        this.consecutivePasses = undo.prevPasses;
        this.plies--;
        this.hash = undo.prevHash;
        if (undo.move !== this.passMove) {
            this.cells[undo.move] = EMPTY;
            if (undo.captured) {
                for (let j = 0; j < undo.captured.length; j++) {
                    this.cells[undo.captured[j]] = undo.opp;
                }
                if (undo.player === BLACK) this.blackCaptures -= undo.captured.length;
                else this.whiteCaptures -= undo.captured.length;
            }
        }
    }

    /**
     * Exact Tromp-Taylor area scoring + per-intersection territory ownership map
     * (`+1` = Black stone/territory, `-1` = White stone/territory, `0` = neutral dame).
     */
    computeTrompTaylorMap() {
        const cells = this.cells;
        const orth = this.geom.orth;
        const n = this.numCells;
        const territory = new Int8Array(n);
        let blackArea = 0;
        let whiteArea = 0;
        const st = this._nextStamp();
        const vis = this._vis;
        const q = this._queue;

        for (let i = 0; i < n; i++) {
            const v = cells[i];
            if (v === BLACK) { blackArea++; territory[i] = 1; continue; }
            if (v === WHITE) { whiteArea++; territory[i] = -1; continue; }
            if (vis[i] === st) continue;

            let head = 0;
            let tail = 0;
            q[tail++] = i;
            vis[i] = st;
            let touchesB = false;
            let touchesW = false;
            while (head < tail) {
                const cur = q[head++];
                const nbs = orth[cur];
                for (let k = 0; k < nbs.length; k++) {
                    const nb = nbs[k];
                    const nv = cells[nb];
                    if (nv === EMPTY) {
                        if (vis[nb] !== st) { vis[nb] = st; q[tail++] = nb; }
                    } else if (nv === BLACK) {
                        touchesB = true;
                    } else {
                        touchesW = true;
                    }
                }
            }
            if (touchesB && !touchesW) {
                blackArea += tail;
                for (let k = 0; k < tail; k++) territory[q[k]] = 1;
            } else if (touchesW && !touchesB) {
                whiteArea += tail;
                for (let k = 0; k < tail; k++) territory[q[k]] = -1;
            }
        }
        return {
            scoreHalfPts: 2 * (blackArea - whiteArea) - this.komiHalfPts,
            blackArea,
            whiteArea,
            territory
        };
    }

    /**
     * Exact Tromp-Taylor area score in pure odd half-points (Black perspective):
     *   returns 2 * (blackArea - whiteArea) - komiHalfPts
     */
    scoreTrompTaylorHalfPts() {
        const cells = this.cells;
        const orth = this.geom.orth;
        const n = this.numCells;
        let blackArea = 0;
        let whiteArea = 0;
        const st = this._nextStamp();
        const vis = this._vis;
        const q = this._queue;

        for (let i = 0; i < n; i++) {
            const v = cells[i];
            if (v === BLACK) { blackArea++; continue; }
            if (v === WHITE) { whiteArea++; continue; }
            if (vis[i] === st) continue;

            let head = 0;
            let tail = 0;
            q[tail++] = i;
            vis[i] = st;
            let touchesB = false;
            let touchesW = false;
            while (head < tail) {
                const cur = q[head++];
                const nbs = orth[cur];
                for (let k = 0; k < nbs.length; k++) {
                    const nb = nbs[k];
                    const nv = cells[nb];
                    if (nv === EMPTY) {
                        if (vis[nb] !== st) { vis[nb] = st; q[tail++] = nb; }
                    } else if (nv === BLACK) {
                        touchesB = true;
                    } else {
                        touchesW = true;
                    }
                }
            }
            if (touchesB && !touchesW) blackArea += tail;
            else if (touchesW && !touchesB) whiteArea += tail;
        }
        return 2 * (blackArea - whiteArea) - this.komiHalfPts;
    }

    /**
     * Computes 2-hop pure-integer Bouzy influence map (`inf2[0..N*N-1]`, Black-positive)
     * plus midgame positional score in signed half-points.
     */
    computeBouzyInfluenceMap(libsOverride = null) {
        const cells = this.cells;
        const n = this.numCells;
        const orth = this.geom.orth;
        const diag = this.geom.diag;
        const edgeDist = this.geom.edgeDist;

        const libs = libsOverride || this.computeAllChainStats().libs;
        const inf1 = new Int32Array(n);
        const inf2 = new Int32Array(n);
        let blackPts = 0;
        let whitePts = 0;
        let emptyCount = 0;

        // Pass 1: Stone value (liberty-pressure aware) + calibrated 1-hop influence radiation
        for (let i = 0; i < n; i++) {
            const v = cells[i];
            if (v === EMPTY) { emptyCount++; continue; }
            const l = libs[i];
            const sign = v === BLACK ? 1 : -1;
            const isOwnTurn = v === this.toPlay;

            if (l === 1) {
                if (!isOwnTurn) {
                    if (v === BLACK) whitePts += 2; else blackPts += 2;
                    inf1[i] -= sign * 8;
                }
                continue;
            }

            const sPts = (l === 2 && !isOwnTurn) ? 1 : 2;
            if (v === BLACK) blackPts += sPts; else whitePts += sPts;
            const rad1 = l >= 3 ? 5 : 3;
            const rad2 = l >= 3 ? 2 : 1;
            inf1[i] += sign * (l >= 3 ? 12 : 7);

            const oNbs = orth[i];
            for (let k = 0; k < oNbs.length; k++) inf1[oNbs[k]] += sign * rad1;
            const dNbs = diag[i];
            for (let k = 0; k < dNbs.length; k++) inf1[dNbs[k]] += sign * rad2;
        }

        // Pass 2: 2nd-hop Bouzy diffusion onto every intersection
        for (let i = 0; i < n; i++) {
            let f = inf1[i] * 2;
            const oNbs = orth[i];
            for (let k = 0; k < oNbs.length; k++) {
                const nf = inf1[oNbs[k]];
                const clamped = nf > 14 ? 14 : (nf < -14 ? -14 : nf);
                f += (clamped >> 1);
            }
            if (cells[i] === EMPTY) {
                if (edgeDist[i] === 0) {
                    if (f >= 8) f += 4;
                    else if (f <= -8) f -= 4;
                }
                if (f >= 20) blackPts += 2;
                else if (f >= 10) blackPts += 1;
                else if (f <= -20) whitePts += 2;
                else if (f <= -10) whitePts += 1;
            }
            inf2[i] = f;
        }

        const scoreHalfPts = (this.consecutivePasses >= 2 || emptyCount <= (this.N * 2))
            ? this.scoreTrompTaylorHalfPts()
            : ((blackPts - whitePts) - this.komiHalfPts);
        return { inf2, scoreHalfPts, emptyCount };
    }

    /**
     * Pure-integer midgame positional evaluator (2-hop Bouzy influence + Atari safety + komi).
     * Resolves the unfinished-board blind spot of static Tromp-Taylor during midgame MCTS search
     * while agreeing smoothly with exact Tromp-Taylor as territory encloses.
     * Returns signed half-points from Black's perspective.
     */
    evaluatePositionHalfPts() {
        return this.computeBouzyInfluenceMap().scoreHalfPts;
    }

    /**
     * UI-friendly pure-integer ownership map (`Int8Array[N*N]` in `-100..+100`, Black positive).
     * Blends stone life/Atari status with 2-hop Bouzy influence or exact Tromp-Taylor endgame.
     */
    getOwnershipMap() {
        const n = this.numCells;
        const out = new Int8Array(n);
        const { inf2, emptyCount } = this.computeBouzyInfluenceMap();
        if (this.consecutivePasses >= 2 || emptyCount <= (this.N * 2)) {
            const tt = this.computeTrompTaylorMap();
            for (let i = 0; i < n; i++) out[i] = tt.territory[i] * 100;
            return out;
        }
        for (let i = 0; i < n; i++) {
            const scaled = Math.trunc((inf2[i] * 100) / 36);
            out[i] = scaled > 100 ? 100 : (scaled < -100 ? -100 : scaled);
        }
        return out;
    }

    /**
     * Fast tight pure-integer tactical move evaluator (MoGo / Fuego style tactical patterns).
     * Returns Int32Array[numActions] of integer scores (<= -100000 means illegal/forbidden).
     */
    scoreTacticalMoves(historySet = null) {
        const player = this.toPlay;
        const opp = player === BLACK ? WHITE : BLACK;
        const cells = this.cells;
        const N = this.N;
        const numCells = this.numCells;
        const orth = this.geom.orth;
        const diag = this.geom.diag;
        const edgeDist = this.geom.edgeDist;
        const scores = new Int32Array(numCells + 1);
        scores.fill(-1000000);

        const { libs, sizes } = this.computeAllChainStats();
        const pm = this.prevMove;
        const pmR = pm >= 0 && pm < numCells ? ((pm / N) | 0) : -10;
        const pmC = pm >= 0 && pm < numCells ? (pm % N) : -10;

        // Detect completely unoccupied corner quadrants for clean Go fuseki on 9x9..19x19
        const emptyCorner = [false, false, false, false]; // TL, TR, BL, BR
        if (N >= 9 && this.plies < (N >= 19 ? 14 : 6)) {
            const qSpan = N >= 19 ? 6 : 4;
            const qRanges = [
                [0, qSpan, 0, qSpan],
                [0, qSpan, N - qSpan, N],
                [N - qSpan, N, 0, qSpan],
                [N - qSpan, N, N - qSpan, N]
            ];
            for (let q = 0; q < 4; q++) {
                const [r0, r1, c0, c1] = qRanges[q];
                let clear = true;
                for (let r = r0; r < r1 && clear; r++) {
                    for (let c = c0; c < c1; c++) {
                        if (cells[r * N + c] !== EMPTY) { clear = false; break; }
                    }
                }
                emptyCorner[q] = clear;
            }
        }

        let positiveMoves = 0;

        for (let m = 0; m < numCells; m++) {
            if (cells[m] !== EMPTY || m === this.koPoint) continue;
            if (this.isTrueEye(m, player)) continue; // Tight invariant: never fill own true eye

            // Fast legality & post-move tactical inspection
            const undo = this.playMove(m, historySet);
            if (!undo) continue;

            const capCount = undo.captured ? undo.captured.length : 0;
            const placedGrp = this.inspectChain(m);
            const postLibs = placedGrp.liberties;
            const postSize = placedGrp.count;
            let ladderDoomed = false;
            if (capCount === 0 && postLibs === 2) {
                const nbsChk = orth[m];
                for (let k = 0; k < nbsChk.length; k++) {
                    const nb = nbsChk[k];
                    if (cells[nb] === player && libs[nb] === 1) {
                        ladderDoomed = this.isChainLadderCaptured(m, 14);
                        break;
                    }
                }
            }
            this.undoMove(undo, historySet);

            let sc = 20;

            // 1. Immediate capture (scaled by stones captured)
            if (capCount > 0) {
                sc += 260 + Math.min(400, capCount * 90);
            }

            // 2. Inspect adjacent chains before move
            let savesAtariSize = 0;
            let putsOppAtariSize = 0;
            let ownNbs = 0;
            let oppNbs = 0;
            let emptyNbs = 0;
            const nbs = orth[m];
            for (let k = 0; k < nbs.length; k++) {
                const nb = nbs[k];
                const nv = cells[nb];
                if (nv === EMPTY) {
                    emptyNbs++;
                } else if (nv === player) {
                    ownNbs++;
                    if (libs[nb] === 1 && postLibs >= 2) savesAtariSize += sizes[nb];
                } else {
                    oppNbs++;
                    if (libs[nb] === 2) putsOppAtariSize += sizes[nb];
                }
            }

            // Real Atari escape (reward working escapes; penalize doomed ladder runs)
            if (savesAtariSize > 0) {
                if (ladderDoomed) {
                    sc -= 160;
                } else {
                    sc += 200 + Math.min(250, savesAtariSize * 60);
                }
            }
            // Putting opponent group in Atari
            if (putsOppAtariSize > 0 && postLibs >= 2) {
                sc += 110 + Math.min(180, putsOppAtariSize * 35);
            }

            // 3. Strict self-atari penalty (unless capturing or single-stone throw-in against 2-lib enemy)
            if (postLibs === 1 && capCount === 0) {
                sc -= (postSize >= 2 ? 220 : 140);
            } else if (postLibs === 2 && ownNbs > 0 && oppNbs > 0) {
                sc += 18;
            }

            // 4. Local tactical proximity to opponent's last move (hane, cut, connect, response)
            if (pmR >= 0) {
                const r = (m / N) | 0;
                const c = m % N;
                const dr = Math.abs(r - pmR);
                const dc = Math.abs(c - pmC);
                const cheb = Math.max(dr, dc);
                const manh = dr + dc;
                if (manh === 1) sc += 55;       // Direct contact / hane / atari response
                else if (cheb === 1) sc += 42;  // Diagonal cut / tiger's mouth
                else if (cheb === 2) sc += 18;  // One-space jump / knight's move
            }

            // 5. Cut / connect diagonal shape bonus
            let ownDiag = 0;
            let oppDiag = 0;
            const dNbs = diag[m];
            for (let k = 0; k < dNbs.length; k++) {
                const dv = cells[dNbs[k]];
                if (dv === player) ownDiag++;
                else if (dv === opp) oppDiag++;
            }
            if (oppNbs >= 2 && postLibs >= 2) sc += 32; // Peep / cut between enemy stones
            if (ownNbs === 0 && ownDiag >= 1 && emptyNbs >= 2) sc += 14; // Tiger's mouth / kosumi shape
            if (ownNbs >= 2 && oppNbs >= 1 && postLibs >= 2) sc += 38; // Solid connection under pressure

            // 6. Scale-invariant opening/territory line geometry (3rd/4th line + open corner star/komoku)
            const ed = edgeDist[m];
            if (N >= 9) {
                if (ed === 0) sc -= (oppNbs === 0 && capCount === 0 && savesAtariSize === 0) ? 45 : 10;
                else if (ed === 1) sc -= (this.plies < N * 2 && oppNbs === 0) ? 12 : 0;
                else if (ed === 2) sc += 22; // 3rd line territory
                else if (ed === 3) sc += (this.plies < N * 3 ? 26 : 12); // 4th line influence

                // Claim completely open corners first (4-4 hoshi / 3-4 komoku) for real multi-corner fuseki
                if (this.plies < (N >= 19 ? 14 : 6) && (ed === 2 || ed === 3)) {
                    const r = (m / N) | 0;
                    const c = m % N;
                    const drC = Math.min(r, N - 1 - r);
                    const dcC = Math.min(c, N - 1 - c);
                    const isCornerPt = N >= 19
                        ? ((drC === 3 && dcC === 3) || (drC === 2 && dcC === 3) || (drC === 3 && dcC === 2))
                        : ((drC === 2 && dcC === 2) || (drC === 2 && dcC === 3) || (drC === 3 && dcC === 2));
                    if (isCornerPt && ownNbs === 0 && oppNbs === 0) {
                        const qIdx = (r * 2 >= N ? 2 : 0) + (c * 2 >= N ? 1 : 0);
                        if (emptyCorner[qIdx]) {
                            sc += (N >= 19 ? 92 : 64);
                        }
                    }
                }
            }

            // Avoid playing strictly inside dead enemy-only eye
            if (emptyNbs === 0 && ownNbs === 0 && capCount === 0) sc -= 180;

            scores[m] = sc;
            if (sc > 10) positiveMoves++;
        }

        // Pass becomes attractive only when no positive tactical/territorial moves exist
        scores[numCells] = positiveMoves === 0 ? 50 : -60;
        return scores;
    }

    selectTightHeuristicMove(rng = null, historySet = null, topKNoise = 1) {
        const scores = this.scoreTacticalMoves(historySet);
        const numA = this.numCells + 1;
        if (topKNoise <= 1 || !rng) {
            let bestM = this.passMove;
            let bestS = -2000000;
            for (let m = 0; m < numA; m++) {
                if (scores[m] > bestS) { bestS = scores[m]; bestM = m; }
            }
            return bestM;
        }
        // Sample among top-K close candidates (within 20 pts of best) for diverse self-play
        let bestS = -2000000;
        for (let m = 0; m < numA; m++) if (scores[m] > bestS) bestS = scores[m];
        const cands = [];
        for (let m = 0; m < numA; m++) {
            if (scores[m] >= bestS - 20 && scores[m] > -500000) cands.push(m);
        }
        if (cands.length === 0) return this.passMove;
        return cands[rng.nextMod(cands.length)];
    }

    renderAscii() {
        const N = this.N;
        const stars = N === 19 ? new Set([3, 9, 15]) : (N === 13 ? new Set([3, 6, 9]) : (N === 9 ? new Set([2, 4, 6]) : new Set()));
        const header = '   ' + Array.from({ length: N }, (_, c) => COL_LETTERS[c]).join(' ');
        const lines = [header];
        for (let r = 0; r < N; r++) {
            const rowNum = String(N - r).padStart(2, ' ');
            let rowStr = `${rowNum} `;
            for (let c = 0; c < N; c++) {
                const idx = r * N + c;
                const v = this.cells[idx];
                if (v === BLACK) rowStr += (idx === this.prevMove ? 'X ' : 'B ');
                else if (v === WHITE) rowStr += (idx === this.prevMove ? 'O ' : 'W ');
                else rowStr += (stars.has(r) && stars.has(c)) ? '+ ' : '. ';
            }
            lines.push(rowStr + rowNum);
        }
        lines.push(header);
        return lines.join('\n');
    }
}

/**
 * Extracts a 32-bit scale-invariant, D4-equivariant binary feature vector per node
 * (always normalized to Black-to-play perspective) + 12-word (384-bit) legalWords bitmask
 * for GoldenGraphWebGPU across any board size N in [5..19].
 * Backward-compatible with 24-feature models (GNN encoder reads bits 0..numNodeFeatures-1).
 */
export function extractGoNxNGraphSample(boardObj, {
    bestMove = null,
    softMoves = null,
    softWeights = null,
    finalOwnershipBlack = null,
    scoreHalfPts = 0,
    valTargetScoreHalfPts = null,
    historySet = null,
    sym = 0
} = {}) {
    const N = boardObj.N;
    const numCells = N * N;
    const isWhiteTurn = boardObj.toPlay === WHITE;

    // Work on normalized Black-to-play clone (rotated/flipped by D4 sym if requested)
    const norm = new GoBoardNxN(N, boardObj.komiHalfPts);
    for (let i = 0; i < numCells; i++) {
        let v = boardObj.cells[i];
        if (isWhiteTurn) v = v === BLACK ? WHITE : (v === WHITE ? BLACK : EMPTY);
        norm.cells[transformNxNCoord(i, N, sym)] = v;
    }
    norm.toPlay = BLACK;
    norm.plies = boardObj.plies;
    norm.koPoint = boardObj.koPoint >= 0 ? transformNxNCoord(boardObj.koPoint, N, sym) : -1;
    norm.prevMove = boardObj.prevMove >= 0 && boardObj.prevMove < numCells
        ? transformNxNCoord(boardObj.prevMove, N, sym)
        : boardObj.prevMove;

    const { libs } = norm.computeAllChainStats();
    const { inf2 } = norm.computeBouzyInfluenceMap(libs);
    const geom = norm.geom;
    const orth = geom.orth;
    const diag = geom.diag;
    const edgeDist = geom.edgeDist;

    const featMasks = new Uint32Array(numCells);
    const legalWords = new Uint32Array(12);
    // Pass is always legal
    legalWords[numCells >> 5] = (legalWords[numCells >> 5] | (1 << (numCells & 31))) >>> 0;

    // Open corner quadrants for Bit 31 (scale-invariant & D4-equivariant on normalized board)
    const emptyCorner = [false, false, false, false];
    const checkFuseki = N >= 9 && norm.plies < (N >= 19 ? 14 : 6);
    if (checkFuseki) {
        const qSpan = N >= 19 ? 6 : 4;
        const qRanges = [
            [0, qSpan, 0, qSpan],
            [0, qSpan, N - qSpan, N],
            [N - qSpan, N, 0, qSpan],
            [N - qSpan, N, N - qSpan, N]
        ];
        for (let q = 0; q < 4; q++) {
            const [r0, r1, c0, c1] = qRanges[q];
            let clear = true;
            for (let r = r0; r < r1 && clear; r++) {
                for (let c = c0; c < c1; c++) {
                    if (norm.cells[r * N + c] !== EMPTY) { clear = false; break; }
                }
            }
            emptyCorner[q] = clear;
        }
    }

    const pm = norm.prevMove;
    const pmOrth = new Uint8Array(numCells);
    const pmDiag = new Uint8Array(numCells);
    if (pm >= 0 && pm < numCells) {
        for (const nb of orth[pm]) pmOrth[nb] = 1;
        for (const nb of diag[pm]) pmDiag[nb] = 1;
    }

    for (let i = 0; i < numCells; i++) {
        let m = 0;
        const ed = edgeDist[i];
        if (ed === 0) m |= (1 << 15);
        else if (ed === 1) m |= (1 << 16);
        else if (ed === 2) m |= (1 << 17);
        else m |= (1 << 18);

        if (i === pm) m |= (1 << 19);
        if (pmOrth[i]) m |= (1 << 20);
        if (pmDiag[i]) m |= (1 << 21);

        let ownNbs = 0;
        let oppNbs = 0;
        let emptyNbs = 0;
        let adjWAtari = false;
        let adjW2Lib = false;
        let adjBAtari = false;
        let adjBThreat = false;
        for (const nb of orth[i]) {
            const nv = norm.cells[nb];
            if (nv === BLACK) {
                ownNbs++;
                if (libs[nb] === 1) { adjBAtari = true; adjBThreat = true; }
                else if (libs[nb] === 2) { adjBThreat = true; }
            } else if (nv === WHITE) {
                oppNbs++;
                if (libs[nb] === 1) adjWAtari = true;
                else if (libs[nb] === 2) adjW2Lib = true;
            } else {
                emptyNbs++;
            }
        }
        if (ownNbs > 0) m |= (1 << 22);
        if (oppNbs > 0) m |= (1 << 23);

        // Bits 28..30: 2-hop pure-integer Bouzy territorial ownership & contested frontier
        const bf = inf2[i];
        if (bf >= 10) m |= (1 << 28);
        else if (bf <= -10) m |= (1 << 29);
        else if (ownNbs > 0 || oppNbs > 0 || bf !== 0) m |= (1 << 30);

        const v = norm.cells[i];
        if (v === BLACK) {
            m |= (1 << 0);
            if (libs[i] === 1) m |= (1 << 3);
            else if (libs[i] === 2) m |= (1 << 4);
            else m |= (1 << 5);
        } else if (v === WHITE) {
            m |= (1 << 1);
            if (libs[i] === 1) m |= (1 << 6);
            else if (libs[i] === 2) m |= (1 << 7);
            else m |= (1 << 8);
        } else {
            m |= (1 << 2);
            const trueEye = norm.isTrueEye(i, BLACK);
            if (trueEye) m |= (1 << 14);

            // Bit 31: Open corner quadrant star / komoku point during fuseki
            if (checkFuseki && (ed === 2 || ed === 3) && ownNbs === 0 && oppNbs === 0) {
                const r = (i / N) | 0;
                const c = i % N;
                const drC = Math.min(r, N - 1 - r);
                const dcC = Math.min(c, N - 1 - c);
                const isCornerPt = N >= 19
                    ? ((drC === 3 && dcC === 3) || (drC === 2 && dcC === 3) || (drC === 3 && dcC === 2))
                    : ((drC === 2 && dcC === 2) || (drC === 2 && dcC === 3) || (drC === 3 && dcC === 2));
                if (isCornerPt) {
                    const qIdx = (r * 2 >= N ? 2 : 0) + (c * 2 >= N ? 1 : 0);
                    if (emptyCorner[qIdx]) m |= (1 << 31);
                }
            }

            let ownDiag = 0;
            for (const dnb of diag[i]) {
                if (norm.cells[dnb] === BLACK) ownDiag++;
            }

            const undo = norm.playMove(i, sym === 0 && !isWhiteTurn ? historySet : null);
            if (undo) {
                m |= (1 << 9);
                legalWords[i >> 5] = (legalWords[i >> 5] | (1 << (i & 31))) >>> 0;
                const capLen = undo.captured ? undo.captured.length : 0;
                if (capLen > 0 || adjWAtari) m |= (1 << 10);
                const postLibs = norm.inspectChain(i).liberties;
                if (adjBAtari && postLibs >= 2) m |= (1 << 11);
                if (adjW2Lib) m |= (1 << 12);
                if (capLen === 0 && postLibs === 1) m |= (1 << 13);
                // Bits 24..27: Semeai counter-atari, multi-stone capture, strong shape, enemy cut
                if (adjW2Lib && adjBThreat && postLibs >= 2) m |= (1 << 24);
                if (capLen >= 2) m |= (1 << 25);
                if ((ownNbs === 0 && ownDiag >= 1 && emptyNbs >= 2) || (ownNbs >= 2 && oppNbs >= 1 && postLibs >= 2)) {
                    m |= (1 << 26);
                }
                if (oppNbs >= 2 && postLibs >= 2) m |= (1 << 27);
                norm.undoMove(undo, sym === 0 && !isWhiteTurn ? historySet : null);
            }
        }
        featMasks[i] = m >>> 0;
    }

    const mappedMove = (bestMove !== null && bestMove !== undefined)
        ? transformNxNCoord(bestMove, N, sym)
        : 0xFFFFFFFF;
    let mappedSoftMoves = null;
    let mappedSoftWeights = null;
    if (Array.isArray(softMoves) && softMoves.length > 0 && Array.isArray(softWeights)) {
        mappedSoftMoves = softMoves.map((mv) => transformNxNCoord(mv, N, sym));
        mappedSoftWeights = softWeights.slice(0, mappedSoftMoves.length);
    }
    let auxTargets = null;
    if (finalOwnershipBlack && finalOwnershipBlack.length >= numCells) {
        auxTargets = new Int8Array(numCells);
        const flip = isWhiteTurn ? -1 : 1;
        for (let i = 0; i < numCells; i++) {
            const v = Math.max(-127, Math.min(127, (finalOwnershipBlack[i] | 0) * flip));
            auxTargets[transformNxNCoord(i, N, sym)] = v;
        }
    }
    // Flip ground-truth game outcome and optional training value target to current-player POV
    const povScore = isWhiteTurn ? -scoreHalfPts : scoreHalfPts;
    const rawTarget = valTargetScoreHalfPts !== null ? valTargetScoreHalfPts : scoreHalfPts;
    const povTarget = isWhiteTurn ? -rawTarget : rawTarget;
    // Scale value target cleanly into [-512, +512] across all board sizes
    const valScale = N >= 19 ? 8 : (N >= 9 ? 14 : 28);
    const valTarget = Math.max(-512, Math.min(512, Math.trunc(povTarget * valScale))) | 0;

    return {
        featMasks,
        legalWords,
        bestMove: mappedMove >>> 0,
        softMoves: mappedSoftMoves,
        softWeights: mappedSoftWeights,
        auxTargets,
        valTarget,
        scoreHalfPts: povScore,
        blackWins: povScore > 0
    };
}

/**
 * Pure-Integer Batched-GPU PUCT MCTS (`GoldenGoMCTS`) — Zero Floating-Point Scoring.
 *
 * Unites GoldenGraphWebGPU's exact per-intersection policy + value heads with tight Go
 * tactical invariants, subtree reuse across moves, Principal Variation extraction,
 * UI-ready policy heatmaps, virtual-loss GPU batching, and exact uncatchable-lead pondering.
 */
export class GoldenGoMCTS {
    constructor(gnnEngine = null, options = {}) {
        this.gnn = gnnEngine;
        this.cPuct = options.cPuct ?? 680;            // Focused pure-integer PUCT exploration for 3-5 ply tactical depth
        this.batchLeaves = Math.max(1, options.batchLeaves ?? 4);
        this.tacticalPriorBlend = options.tacticalPriorBlend ?? 1; // 1 = blend tight tactical rays, 0 = pure GNN
        this.gnnPriorWeight = options.gnnPriorWeight ?? 2; // Relative integer weight on GNN logits vs tactical rays
        this.gnnValueWeight = options.gnnValueWeight ?? 1; // Relative integer weight on GNN value vs Bouzy influence
        this.rng = new GoldenIntRNG(options.seed ?? 1597);
        this._root = null;
        this._rootHash = null;
    }

    resetTree() {
        this._root = null;
        this._rootHash = null;
    }

    /**
     * Advances the persistent MCTS search tree to the child matching `move` so subsequent
     * searches reuse already-explored visits and subtrees.
     */
    advanceRoot(move, nextBoardHash = null) {
        if (!this._root || !this._root.children) {
            this.resetTree();
            return 0;
        }
        const edge = this._root.children.find((ch) => ch.move === move);
        if (edge && edge.node && edge.node.expanded && !edge.node.terminal) {
            this._root = edge.node;
            this._rootHash = nextBoardHash;
            return this._root.visits;
        }
        this.resetTree();
        return 0;
    }

    _makeNode(toPlay) {
        return {
            toPlay,
            expanded: false,
            terminal: false,
            terminalVal: 0,
            visits: 0,
            valueSum: 0, // From this node's toPlay perspective, scaled in [-1024, +1024]
            children: null, // Array of { move, prior, node }
            policyHeatmap: null // Cached Int32Array(numActions) in 0..1000 for UI visualization
        };
    }

    _buildPriors(board, gnnLogits = null, historySet = null, outHeatmap = null, precomputedTacScores = null) {
        const tacScores = precomputedTacScores || board.scoreTacticalMoves(historySet);
        const numA = board.numCells + 1;
        const cands = [];

        // Pure-integer scale-invariant normalization of GNN logits across legal moves
        let gMean = 0;
        let gSpan = 64;
        let gMin = 2147483647;
        let gMax = -2147483648;
        if (gnnLogits) {
            let sumG = 0;
            let cntG = 0;
            for (let m = 0; m < numA; m++) {
                if (tacScores[m] <= -500000) continue;
                const g = gnnLogits[m];
                sumG += g;
                cntG++;
                if (g > gMax) gMax = g;
                if (g < gMin) gMin = g;
            }
            if (cntG > 0) {
                gMean = Math.trunc(sumG / cntG);
                gSpan = Math.max(64, gMax - gMean);
            }
        }

        const gw = Math.max(1, this.gnnPriorWeight | 0);
        let maxComb = -2147483648;
        let minComb = 2147483647;

        for (let m = 0; m < numA; m++) {
            if (tacScores[m] <= -500000) continue; // Illegal, Superko, or own true eye
            let combined = 0;
            if (gnnLogits) {
                // Scale GNN logits so top legal move sits cleanly at +256 above mean regardless of board size
                const gNorm = Math.trunc(((gnnLogits[m] - gMean) * 256) / gSpan);
                // Keep heuristics tight: guard obvious self-atari blunders & critical captures
                const blunderGuard = (m < board.numCells && tacScores[m] < -80) ? -220 : 0;
                const capGuard = (m < board.numCells && tacScores[m] >= 350) ? 140 : 0;
                combined = this.tacticalPriorBlend > 0
                    ? (Math.trunc((gNorm * gw + tacScores[m] * 2) / (gw + 2)) + blunderGuard + capGuard)
                    : (gNorm + blunderGuard);
            } else {
                combined = tacScores[m];
            }
            if (combined > maxComb) maxComb = combined;
            if (combined < minComb) minComb = combined;
            cands.push({ move: m, sc: combined });
        }

        if (outHeatmap) {
            outHeatmap.fill(0);
            const span = Math.max(32, maxComb - minComb);
            for (let i = 0; i < cands.length; i++) {
                const c = cands[i];
                const rel = Math.max(0, c.sc - minComb);
                outHeatmap[c.move] = Math.trunc((rel * 1000) / span);
            }
        }

        if (cands.length === 0) {
            return [{ move: board.passMove, prior: 1024 }];
        }
        cands.sort((a, b) => (b.sc - a.sc) || (a.move - b.move));

        // Keep top-K sharpest candidates so 24-96 sims read 3-6 plies deep into real fights
        const maxKeep = board.N >= 19 ? 14 : (board.N >= 9 ? 10 : 8);
        const kept = cands.slice(0, maxKeep);

        // Pure-integer margin-weighted prior distribution summing to ~1024
        const topSc = kept[0].sc;
        const weights = new Int32Array(kept.length);
        let sumW = 0;
        for (let i = 0; i < kept.length; i++) {
            const diff = Math.max(0, topSc - kept[i].sc);
            const w = Math.max(4, Math.trunc(1024 / (1 + (diff >> 5) + i)));
            weights[i] = w;
            sumW += w;
        }
        return kept.map((c, i) => ({
            move: c.move,
            prior: Math.max(1, Math.trunc((weights[i] * 1024) / Math.max(1, sumW)))
        }));
    }

    _heuristicLeafValue(board, precomputedBouzyScore = null) {
        // Pure-integer smooth rational saturation of 2-hop Bouzy influence into (-512, +512)
        // Never hard-clips: preserves move discrimination even in large leads or deficits
        const pos = (precomputedBouzyScore !== null && precomputedBouzyScore !== undefined)
            ? precomputedBouzyScore
            : board.evaluatePositionHalfPts();
        const pov = board.toPlay === BLACK ? pos : -pos;
        const knee = board.N >= 19 ? 56 : (board.N >= 9 ? 32 : 16);
        return Math.trunc((pov * 512) / (Math.abs(pov) + knee)) | 0;
    }

    _combineLeafValue(board, gnnValRaw, precomputedBouzyScore = null) {
        const posVal = this._heuristicLeafValue(board, precomputedBouzyScore);
        if (!this.gnn || this.gnnValueWeight <= 0) return posVal;
        const gv = Math.max(-512, Math.min(512, gnnValRaw)) | 0;
        return Math.trunc((gv * this.gnnValueWeight + posVal * 4) / (this.gnnValueWeight + 4));
    }

    _selectChild(node) {
        const sqrtN = isqrtInt(Math.max(1, node.visits));
        // Pure-integer KataGo/Leela FPU: unvisited children inherit parent's Q minus 64
        const parentQ = node.visits > 0 ? Math.trunc(node.valueSum / node.visits) : 0;
        const fpu = parentQ - 64;
        let bestIdx = 0;
        let bestPuct = -2147483648;
        const children = node.children;
        for (let i = 0; i < children.length; i++) {
            const ch = children[i];
            const cn = ch.node;
            // Child's Q is from child's toPlay perspective -> negate for parent's perspective
            const qInt = cn.visits > 0 ? -Math.trunc(cn.valueSum / cn.visits) : fpu;
            const uInt = Math.trunc((this.cPuct * ch.prior * sqrtN) / ((1 + cn.visits) * 1024));
            const score = qInt + uInt;
            if (score > bestPuct) {
                bestPuct = score;
                bestIdx = i;
            }
        }
        return children[bestIdx];
    }

    _extractPV(edge, maxDepth = 6) {
        const pvMoves = [edge.move];
        let cur = edge.node;
        for (let d = 1; d < maxDepth; d++) {
            if (!cur || !cur.children || cur.children.length === 0) break;
            let best = null;
            for (const ch of cur.children) {
                if (!best || ch.node.visits > best.node.visits || (ch.node.visits === best.node.visits && ch.prior > best.prior)) {
                    best = ch;
                }
            }
            if (!best || best.node.visits === 0) break;
            pvMoves.push(best.move);
            cur = best.node;
        }
        return pvMoves;
    }

    /**
     * Runs up to `maxSims` batched pure-integer PUCT simulations from `rootBoard`.
     * Supports subtree reuse across turns, exact uncatchable-lead adaptive pondering,
     * and rich UI analysis output (PV lines, candidate stats, winrate, policy heatmap).
     */
    async search(rootBoard, {
        maxSims = 48,
        adaptiveHalt = true,
        minSimsBeforeHalt = 16,
        temperatureTop2 = false,
        historySet = null,
        reuseTree = true,
        collectAnalysis = false
    } = {}) {
        let simsDone = 0;
        let gpuBatches = 0;
        let haltedEarly = false;
        let reusedVisits = 0;
        let root = null;
        const numA = rootBoard.numCells + 1;

        if (
            reuseTree &&
            this._root &&
            this._rootHash === rootBoard.hash &&
            this._root.expanded &&
            this._root.toPlay === rootBoard.toPlay &&
            this._root.children &&
            this._root.children.length > 0
        ) {
            // Filter reused children against active Superko historySet for exact legality
            if (historySet) {
                const legalChildren = [];
                for (const ch of this._root.children) {
                    if (ch.move === rootBoard.passMove) { legalChildren.push(ch); continue; }
                    const u = rootBoard.playMove(ch.move, historySet);
                    if (u) { rootBoard.undoMove(u, historySet); legalChildren.push(ch); }
                }
                if (legalChildren.length > 0) {
                    this._root.children = legalChildren;
                    root = this._root;
                    reusedVisits = Math.max(0, root.visits - 1);
                }
            } else {
                root = this._root;
                reusedVisits = Math.max(0, root.visits - 1);
            }
        }

        if (!root) {
            root = this._makeNode(rootBoard.toPlay);
            let rootLogits = null;
            let rootVal = 0;
            if (this.gnn) {
                const samp = extractGoNxNGraphSample(rootBoard, { historySet });
                const ev = await this.gnn.inferBatch([samp]);
                gpuBatches++;
                rootLogits = ev.polLogitsFlat;
                rootVal = this._combineLeafValue(rootBoard, ev.valPreds[0]);
            } else {
                rootVal = this._heuristicLeafValue(rootBoard);
            }

            const heatmap = collectAnalysis ? new Int32Array(numA) : null;
            const rootPriors = this._buildPriors(rootBoard, rootLogits, historySet, heatmap);
            root.children = rootPriors.map((p) => ({
                move: p.move,
                prior: p.prior,
                node: this._makeNode(rootBoard.toPlay === BLACK ? WHITE : BLACK)
            }));
            root.policyHeatmap = heatmap;
            root.expanded = true;
            root.visits = 1;
            root.valueSum = rootVal;
        } else if (collectAnalysis && !root.policyHeatmap) {
            const heatmap = new Int32Array(numA);
            let rootLogits = null;
            if (this.gnn) {
                const samp = extractGoNxNGraphSample(rootBoard, { historySet });
                const ev = await this.gnn.inferBatch([samp]);
                gpuBatches++;
                rootLogits = ev.polLogitsFlat;
            }
            this._buildPriors(rootBoard, rootLogits, historySet, heatmap);
            root.policyHeatmap = heatmap;
        }

        this._root = root;
        this._rootHash = rootBoard.hash;

        if (root.children.length <= 1) {
            const only = root.children[0];
            const rVal = Math.trunc(root.valueSum / Math.max(1, root.visits));
            const bVal = rootBoard.toPlay === BLACK ? rVal : -rVal;
            return {
                bestMove: only.move,
                rootVal: rVal,
                winrateBlackPermille: Math.max(1, Math.min(999, 500 + Math.trunc((bVal * 490) / 512))),
                simsDone: 0,
                reusedVisits,
                gpuBatches,
                haltedEarly: true,
                topVisits: Math.max(1, only.node.visits),
                topCandidates: collectAnalysis ? [{
                    move: only.move,
                    coord: formatGoCoord(only.move, rootBoard.N),
                    visits: Math.max(1, only.node.visits),
                    priorPermille: Math.trunc((only.prior * 1000) / 1024),
                    qVal: rVal,
                    winratePermille: Math.max(1, Math.min(999, 500 + Math.trunc((rVal * 490) / 512))),
                    pvMoves: [only.move],
                    pvCoords: [formatGoCoord(only.move, rootBoard.N)]
                }] : undefined,
                policyHeatmap: collectAnalysis ? root.policyHeatmap : undefined
            };
        }

        while (simsDone < maxSims) {
            const curBatch = Math.min(this.batchLeaves, maxSims - simsDone);
            const pendingLeaves = [];

            for (let b = 0; b < curBatch; b++) {
                const simBoard = rootBoard.clone();
                const path = [root];
                let node = root;

                while (node.expanded && !node.terminal && node.children && node.children.length > 0) {
                    const edge = this._selectChild(node);
                    const undo = simBoard.playMove(edge.move);
                    if (!undo) {
                        edge.prior = 0;
                        break;
                    }
                    node = edge.node;
                    path.push(node);
                    if (simBoard.consecutivePasses >= 2 || simBoard.plies >= simBoard.numCells + 40) {
                        node.terminal = true;
                        const tt = simBoard.scoreTrompTaylorHalfPts();
                        const pov = simBoard.toPlay === BLACK ? tt : -tt;
                        node.terminalVal = pov > 0 ? 512 : -512;
                        break;
                    }
                }

                // Apply virtual loss along path: child.valueSum is from child's POV, so +256 makes
                // -child.Q = -256 for parent, genuinely diversifying concurrent GPU batch leaves
                root.visits += 1;
                for (let p = 1; p < path.length; p++) {
                    path[p].visits += 1;
                    path[p].valueSum += 256;
                }
                pendingLeaves.push({ simBoard, path, leaf: node });
            }

            // Deduplicate unique unexpanded leaves before batched Metal GPU evaluation
            const toEvalBoards = [];
            const leafToEvalIdx = new Map();
            for (let i = 0; i < pendingLeaves.length; i++) {
                const lf = pendingLeaves[i].leaf;
                if (!lf.terminal && !lf.expanded && !leafToEvalIdx.has(lf)) {
                    leafToEvalIdx.set(lf, toEvalBoards.length);
                    toEvalBoards.push(pendingLeaves[i].simBoard);
                }
            }

            let batchEv = null;
            let gpuTacList = null;
            let gpuBouzyScores = null;
            if (this.gnn && toEvalBoards.length > 0) {
                let toEvalSamples;
                if (this.gnn.device && toEvalBoards.length >= 2) {
                    const gpuFeat = GoBoardFeaturesWebGPU.getForDevice(this.gnn.device);
                    const extracted = await gpuFeat.extractAndScoreBatch(toEvalBoards);
                    toEvalSamples = extracted.samples;
                    gpuTacList = extracted.tacScoresList;
                    gpuBouzyScores = extracted.bouzyScores;
                } else {
                    toEvalSamples = toEvalBoards.map((bd) => extractGoNxNGraphSample(bd));
                }
                batchEv = await this.gnn.inferBatch(toEvalSamples);
                gpuBatches++;
            }

            const cachedLeafVals = new Map();
            for (let i = 0; i < pendingLeaves.length; i++) {
                const { simBoard, path, leaf } = pendingLeaves[i];
                let leafVal = 0;
                if (leaf.terminal) {
                    leafVal = leaf.terminalVal;
                } else if (cachedLeafVals.has(leaf)) {
                    leafVal = cachedLeafVals.get(leaf);
                } else if (!leaf.expanded) {
                    const eIdx = leafToEvalIdx.get(leaf);
                    if (batchEv && eIdx !== undefined) {
                        const logits = batchEv.polLogitsFlat.subarray(eIdx * numA, (eIdx + 1) * numA);
                        const bScore = gpuBouzyScores ? gpuBouzyScores[eIdx] : null;
                        const tacScores = gpuTacList ? gpuTacList[eIdx] : null;
                        leafVal = this._combineLeafValue(simBoard, batchEv.valPreds[eIdx], bScore);
                        const priors = this._buildPriors(simBoard, logits, null, null, tacScores);
                        leaf.children = priors.map((p) => ({
                            move: p.move,
                            prior: p.prior,
                            node: this._makeNode(simBoard.toPlay === BLACK ? WHITE : BLACK)
                        }));
                    } else {
                        leafVal = this._heuristicLeafValue(simBoard);
                        const priors = this._buildPriors(simBoard, null);
                        leaf.children = priors.map((p) => ({
                            move: p.move,
                            prior: p.prior,
                            node: this._makeNode(simBoard.toPlay === BLACK ? WHITE : BLACK)
                        }));
                    }
                    leaf.expanded = true;
                    cachedLeafVals.set(leaf, leafVal);
                } else {
                    leafVal = this._heuristicLeafValue(simBoard);
                }

                // Undo virtual loss (-256 on p >= 1) and back up exact alternating-perspective value
                let v = leafVal;
                for (let p = path.length - 1; p >= 0; p--) {
                    path[p].valueSum += (p > 0 ? (v - 256) : v);
                    v = -v;
                }
            }

            simsDone += curBatch;

            // Adaptive Pondering Early Halt: mathematically exact uncatchable-lead stopping rule
            // Stops only when runner-up cannot overtake top child even if every remaining sim went to it
            if (adaptiveHalt && simsDone >= minSimsBeforeHalt) {
                let top1 = 0;
                let top2 = 0;
                for (const ch of root.children) {
                    const v = ch.node.visits;
                    if (v > top1) { top2 = top1; top1 = v; }
                    else if (v > top2) { top2 = v; }
                }
                const rem = maxSims - simsDone;
                if (top1 > top2 + rem) {
                    haltedEarly = true;
                    break;
                }
            }
        }

        // Select highest-visit child (or light top-2 sampling during self-play opening)
        const sorted = [...root.children].sort((a, b) => (b.node.visits - a.node.visits) || (b.prior - a.prior));
        let chosen = sorted[0];
        if (temperatureTop2 && sorted.length >= 2 && sorted[1].node.visits * 2 >= sorted[0].node.visits) {
            if (this.rng.nextMod(3) === 0) chosen = sorted[1];
        }

        const rVal = Math.trunc(root.valueSum / Math.max(1, root.visits));
        const bVal = rootBoard.toPlay === BLACK ? rVal : -rVal;
        const winrateBlackPermille = Math.max(1, Math.min(999, 500 + Math.trunc((bVal * 490) / 512)));

        let topCandidates;
        if (collectAnalysis) {
            topCandidates = sorted.slice(0, 8).map((ch) => {
                const qVal = ch.node.visits > 0 ? -Math.trunc(ch.node.valueSum / ch.node.visits) : rVal;
                const pvMoves = this._extractPV(ch, 6);
                return {
                    move: ch.move,
                    coord: formatGoCoord(ch.move, rootBoard.N),
                    visits: ch.node.visits,
                    priorPermille: Math.trunc((ch.prior * 1000) / 1024),
                    qVal,
                    winratePermille: Math.max(1, Math.min(999, 500 + Math.trunc((qVal * 490) / 512))),
                    pvMoves,
                    pvCoords: pvMoves.map((m) => formatGoCoord(m, rootBoard.N))
                };
            });
        }

        const topKVisits = sorted.slice(0, 4)
            .filter((ch) => ch.node.visits > 0)
            .map((ch) => ({ move: ch.move, visits: ch.node.visits }));

        return {
            bestMove: chosen.move,
            rootVal: rVal,
            winrateBlackPermille,
            simsDone,
            reusedVisits,
            gpuBatches,
            haltedEarly,
            topVisits: chosen.node.visits,
            topKVisits,
            topCandidates,
            policyHeatmap: collectAnalysis ? root.policyHeatmap : undefined
        };
    }
}

/**
 * Plays a full N x N Go game (5x5 .. 19x19) from empty board (or custom opening) to
 * double-pass or ply cap, returning exact Tromp-Taylor area score and move history.
 */
export async function playFullGoNxNMatch(N, blackAgent, whiteAgent, {
    komiHalfPts = null,
    maxPlies = null,
    initBoard = null,
    useSuperko = true
} = {}) {
    const board = initBoard ? initBoard.clone() : new GoBoardNxN(N, komiHalfPts);
    const capPlies = maxPlies ?? Math.min(260, N * N + 20);
    const history = useSuperko ? new Set([board.hash]) : null;
    const moves = [];

    while (board.plies < capPlies && board.consecutivePasses < 2) {
        const agent = board.toPlay === BLACK ? blackAgent : whiteAgent;
        let mv = await agent(board, history);
        let undo = board.playMove(mv, history);
        if (!undo) {
            mv = board.passMove;
            undo = board.playMove(mv, history);
        }
        moves.push(mv);
    }

    const scoreHalfPts = board.scoreTrompTaylorHalfPts();
    return {
        N,
        scoreHalfPts,
        blackWins: scoreHalfPts > 0,
        plies: board.plies,
        blackCaptures: board.blackCaptures,
        whiteCaptures: board.whiteCaptures,
        moves,
        finalBoard: board
    };
}

/**
 * Lockstep Concurrent Multi-Game Batched GPU MCTS Orchestrator (`runConcurrentBatchedGoGames`).
 *
 * Advances ALL `matchSpecs.length` Go games simultaneously in lockstep so every GPU wave packs
 * `activeGames * batchLeaves` (e.g. 32..96 boards) into ONE single `evaluateBatch()` / `inferBatch()`
 * dispatch per engine, eliminating sequential Metal WebGPU sync overhead (5x..10x speedup on Apple Silicon).
 *
 * Works identically for:
 *   - Homogeneous self-play (1 shared engine playing Black & White across 12..16 concurrent games)
 *   - Heterogeneous Model-vs-Model Battle Arenas (e.g. Bidirectional DCA Transformer vs Golden GNN)
 *
 * Each entry in `matchSpecs`:
 *   {
 *     black: { engine, simsPerMove, batchLeaves?, mctsOpts?, temperaturePlies?, openingVarietyPlies? },
 *     white: { engine, simsPerMove, batchLeaves?, mctsOpts?, temperaturePlies?, openingVarietyPlies? },
 *     komiHalfPts?,
 *     activePliesCap?,
 *     maxFinishPlies?,
 *     seed?,
 *     meta?
 *   }
 */
export async function runConcurrentBatchedGoGames(N, matchSpecs, {
    adaptiveHalt = true,
    recordSoftPolicy = true,
    useSuperko = true
} = {}) {
    const numA = N * N + 1;
    const states = matchSpecs.map((spec, idx) => {
        const komi = spec.komiHalfPts ?? defaultKomiHalfPts(N);
        const board = spec.initBoard ? spec.initBoard.clone() : new GoBoardNxN(N, komi);
        const seed = ((spec.seed ?? (2026 + idx * 997)) >>> 0);
        const rng = new GoldenIntRNG(seed);
        const bCfg = spec.black || {};
        const wCfg = spec.white || {};
        const bMcts = new GoldenGoMCTS(bCfg.engine || null, {
            batchLeaves: bCfg.batchLeaves ?? 4,
            ...(bCfg.mctsOpts || {}),
            seed: seed ^ 0x1357
        });
        const wMcts = new GoldenGoMCTS(wCfg.engine || null, {
            batchLeaves: wCfg.batchLeaves ?? 4,
            ...(wCfg.mctsOpts || {}),
            seed: seed ^ 0x2468
        });
        return {
            idx,
            spec,
            board,
            history: useSuperko ? new Set([board.hash]) : null,
            rng,
            agents: { [BLACK]: { cfg: bCfg, mcts: bMcts }, [WHITE]: { cfg: wCfg, mcts: wMcts } },
            activePliesCap: spec.activePliesCap ?? (N >= 19 ? 140 : (N >= 13 ? 110 : 120)),
            maxFinishPlies: spec.maxFinishPlies ?? (N >= 19 ? 180 : (N >= 13 ? 100 : 48)),
            moves: [],
            policyTargets: {}, // ply -> { m: [m0..m3], w: [v0..v3] }
            activePlies: 0,
            phase: 'mcts', // 'mcts' | 'finish' | 'done'
            // Active-move MCTS search cursor
            moveInProgress: false,
            root: null,
            simsDone: 0,
            maxSims: 0,
            minSimsBeforeHalt: 0
        };
    });

    let totalGpuBatches = 0;
    let totalLeavesEvaluated = 0;

    const evalEngineBatch = async (engine, samples) => {
        totalGpuBatches++;
        totalLeavesEvaluated += samples.length;
        if (typeof engine.evaluateBatch === 'function') return engine.evaluateBatch(samples);
        return engine.inferBatch(samples);
    };

    const commitMove = (st, mv, topKVisits = null) => {
        const ply = st.moves.length;
        if (recordSoftPolicy && topKVisits && topKVisits.length > 0) {
            st.policyTargets[ply] = {
                m: topKVisits.map((x) => x.move),
                w: topKVisits.map((x) => x.visits)
            };
        }
        let played = mv;
        let undo = st.board.playMove(played, st.history);
        if (!undo) {
            played = st.board.passMove;
            st.board.playMove(played, st.history);
            st.agents[BLACK].mcts.resetTree();
            st.agents[WHITE].mcts.resetTree();
        } else {
            st.agents[BLACK].mcts.advanceRoot(played, st.board.hash);
            st.agents[WHITE].mcts.advanceRoot(played, st.board.hash);
        }
        st.moves.push(played);
        st.moveInProgress = false;
        st.root = null;
        st.simsDone = 0;

        if (st.board.consecutivePasses >= 2) {
            st.activePlies = st.moves.length;
            st.phase = 'done';
        } else if (st.board.plies >= st.activePliesCap) {
            st.activePlies = st.moves.length;
            st.phase = 'finish';
        }
    };

    const finishMoveFromRoot = (st) => {
        const ag = st.agents[st.board.toPlay];
        const root = st.root;
        const sorted = [...root.children].sort((a, b) => (b.node.visits - a.node.visits) || (b.prior - a.prior));
        let chosen = sorted[0];
        const tempPlies = ag.cfg.temperaturePlies ?? 0;
        if (st.board.plies < tempPlies && sorted.length >= 2 && sorted[1].node.visits * 2 >= sorted[0].node.visits) {
            if (st.rng.nextMod(3) === 0) chosen = sorted[1];
        }
        const topK = sorted.slice(0, 4)
            .filter((ch) => ch.node.visits > 0)
            .map((ch) => ({ move: ch.move, visits: ch.node.visits }));
        commitMove(st, chosen.move, topK);
    };

    // Main lockstep concurrent GPU loop
    while (true) {
        const active = states.filter((st) => st.phase === 'mcts');
        if (active.length === 0) break;

        // 1. Handle opening diversity & root initialization (batch root evals per engine)
        const needRootByEngine = new Map();
        for (const st of active) {
            if (st.moveInProgress) continue;
            const ag = st.agents[st.board.toPlay];
            const openVarPlies = ag.cfg.openingVarietyPlies ?? 0;
            if (st.board.plies < openVarPlies) {
                const mv = st.board.selectTightHeuristicMove(st.rng, st.history, 4);
                commitMove(st, mv, null);
                continue;
            }
            const mcts = ag.mcts;
            const maxSims = Math.max(1, (ag.cfg.simsPerMove ?? 32) | 0);
            st.maxSims = maxSims;
            st.minSimsBeforeHalt = Math.max(8, maxSims >> 1);
            st.simsDone = 0;

            let root = null;
            if (mcts._root && mcts._root.expanded && mcts._root.children &&
                mcts._rootHash === st.board.hash && mcts._root.toPlay === st.board.toPlay) {
                if (st.history) {
                    const legalChildren = [];
                    for (const ch of mcts._root.children) {
                        if (ch.move === st.board.passMove) { legalChildren.push(ch); continue; }
                        const u = st.board.playMove(ch.move, st.history);
                        if (u) { st.board.undoMove(u, st.history); legalChildren.push(ch); }
                    }
                    if (legalChildren.length > 0) {
                        mcts._root.children = legalChildren;
                        root = mcts._root;
                    }
                } else {
                    root = mcts._root;
                }
            }

            if (root) {
                st.root = root;
                mcts._root = root;
                mcts._rootHash = st.board.hash;
                st.moveInProgress = true;
                if (root.children.length <= 1) {
                    commitMove(st, root.children[0].move, [{ move: root.children[0].move, visits: 1 }]);
                }
            } else if (ag.cfg.engine) {
                let bucket = needRootByEngine.get(ag.cfg.engine);
                if (!bucket) { bucket = []; needRootByEngine.set(ag.cfg.engine, bucket); }
                bucket.push(st);
            } else {
                const r = mcts._makeNode(st.board.toPlay);
                const rVal = mcts._heuristicLeafValue(st.board);
                const priors = mcts._buildPriors(st.board, null, st.history);
                r.children = priors.map((p) => ({
                    move: p.move,
                    prior: p.prior,
                    node: mcts._makeNode(st.board.toPlay === BLACK ? WHITE : BLACK)
                }));
                r.expanded = true;
                r.visits = 1;
                r.valueSum = rVal;
                st.root = r;
                mcts._root = r;
                mcts._rootHash = st.board.hash;
                st.moveInProgress = true;
                if (r.children.length <= 1) {
                    commitMove(st, r.children[0].move, [{ move: r.children[0].move, visits: 1 }]);
                }
            }
        }

        // Batch-evaluate all unexpanded roots per engine in ONE GPU call each
        for (const [engine, sts] of needRootByEngine.entries()) {
            let samples;
            let gpuTacList = null;
            let gpuBouzyScores = null;
            if (engine.device && sts.length >= 2) {
                const gpuFeat = GoBoardFeaturesWebGPU.getForDevice(engine.device);
                const extracted = await gpuFeat.extractAndScoreBatch(
                    sts.map((st) => ({ board: st.board, historySet: st.history })),
                    { refineLadders: true, enforceSuperko: true }
                );
                samples = extracted.samples;
                gpuTacList = extracted.tacScoresList;
                gpuBouzyScores = extracted.bouzyScores;
            } else {
                samples = sts.map((st) => extractGoNxNGraphSample(st.board, { historySet: st.history }));
            }
            const ev = await evalEngineBatch(engine, samples);
            for (let i = 0; i < sts.length; i++) {
                const st = sts[i];
                const mcts = st.agents[st.board.toPlay].mcts;
                const r = mcts._makeNode(st.board.toPlay);
                const logits = ev.polLogitsFlat.subarray(i * numA, (i + 1) * numA);
                const bScore = gpuBouzyScores ? gpuBouzyScores[i] : null;
                const tacScores = gpuTacList ? gpuTacList[i] : null;
                const rVal = mcts._combineLeafValue(st.board, ev.valPreds[i], bScore);
                const priors = mcts._buildPriors(st.board, logits, st.history, null, tacScores);
                r.children = priors.map((p) => ({
                    move: p.move,
                    prior: p.prior,
                    node: mcts._makeNode(st.board.toPlay === BLACK ? WHITE : BLACK)
                }));
                r.expanded = true;
                r.visits = 1;
                r.valueSum = rVal;
                st.root = r;
                mcts._root = r;
                mcts._rootHash = st.board.hash;
                st.moveInProgress = true;
                if (r.children.length <= 1) {
                    commitMove(st, r.children[0].move, [{ move: r.children[0].move, visits: 1 }]);
                }
            }
        }

        // 2. Collect one virtual-loss MCTS wave across ALL active games, grouped by GPU engine
        const wavesByEngine = new Map();
        const heurWaves = [];

        for (const st of states) {
            if (st.phase !== 'mcts' || !st.moveInProgress) continue;
            const ag = st.agents[st.board.toPlay];
            const mcts = ag.mcts;
            const curBatch = Math.min(mcts.batchLeaves, st.maxSims - st.simsDone);
            if (curBatch <= 0) {
                finishMoveFromRoot(st);
                continue;
            }
            const pendingLeaves = [];
            for (let b = 0; b < curBatch; b++) {
                const simBoard = st.board.clone();
                const path = [st.root];
                let node = st.root;
                while (node.expanded && !node.terminal && node.children && node.children.length > 0) {
                    const edge = mcts._selectChild(node);
                    const undo = simBoard.playMove(edge.move);
                    if (!undo) { edge.prior = 0; break; }
                    node = edge.node;
                    path.push(node);
                    if (simBoard.consecutivePasses >= 2 || simBoard.plies >= simBoard.numCells + 40) {
                        node.terminal = true;
                        const tt = simBoard.scoreTrompTaylorHalfPts();
                        const pov = simBoard.toPlay === BLACK ? tt : -tt;
                        node.terminalVal = pov > 0 ? 512 : -512;
                        break;
                    }
                }
                st.root.visits += 1;
                for (let p = 1; p < path.length; p++) {
                    path[p].visits += 1;
                    path[p].valueSum += 256;
                }
                pendingLeaves.push({ simBoard, path, leaf: node });
            }

            const waveObj = { st, mcts, curBatch, pendingLeaves };
            if (ag.cfg.engine) {
                let bucket = wavesByEngine.get(ag.cfg.engine);
                if (!bucket) { bucket = []; wavesByEngine.set(ag.cfg.engine, bucket); }
                bucket.push(waveObj);
            } else {
                heurWaves.push(waveObj);
            }
        }

        // 3. Evaluate ALL pending leaves for each engine in ONE SINGLE GPU batch
        const applyWaveResults = (waveObj, leafToEvalIdx, batchEv, gpuTacList = null, gpuBouzyScores = null) => {
            const { st, mcts, curBatch, pendingLeaves } = waveObj;
            const cachedLeafVals = new Map();
            for (let i = 0; i < pendingLeaves.length; i++) {
                const { simBoard, path, leaf } = pendingLeaves[i];
                let leafVal = 0;
                if (leaf.terminal) {
                    leafVal = leaf.terminalVal;
                } else if (cachedLeafVals.has(leaf)) {
                    leafVal = cachedLeafVals.get(leaf);
                } else if (!leaf.expanded) {
                    const eIdx = leafToEvalIdx ? leafToEvalIdx.get(leaf) : undefined;
                    if (batchEv && eIdx !== undefined) {
                        const logits = batchEv.polLogitsFlat.subarray(eIdx * numA, (eIdx + 1) * numA);
                        const bScore = gpuBouzyScores ? gpuBouzyScores[eIdx] : null;
                        const tacScores = gpuTacList ? gpuTacList[eIdx] : null;
                        leafVal = mcts._combineLeafValue(simBoard, batchEv.valPreds[eIdx], bScore);
                        const priors = mcts._buildPriors(simBoard, logits, null, null, tacScores);
                        leaf.children = priors.map((p) => ({
                            move: p.move,
                            prior: p.prior,
                            node: mcts._makeNode(simBoard.toPlay === BLACK ? WHITE : BLACK)
                        }));
                    } else {
                        leafVal = mcts._heuristicLeafValue(simBoard);
                        const priors = mcts._buildPriors(simBoard, null);
                        leaf.children = priors.map((p) => ({
                            move: p.move,
                            prior: p.prior,
                            node: mcts._makeNode(simBoard.toPlay === BLACK ? WHITE : BLACK)
                        }));
                    }
                    leaf.expanded = true;
                    cachedLeafVals.set(leaf, leafVal);
                } else {
                    leafVal = mcts._heuristicLeafValue(simBoard);
                }

                let v = leafVal;
                for (let p = path.length - 1; p >= 0; p--) {
                    path[p].valueSum += (p > 0 ? (v - 256) : v);
                    v = -v;
                }
            }

            st.simsDone += curBatch;
            let doneMove = st.simsDone >= st.maxSims;
            if (!doneMove && adaptiveHalt && st.simsDone >= st.minSimsBeforeHalt) {
                let top1 = 0;
                let top2 = 0;
                for (const ch of st.root.children) {
                    const v = ch.node.visits;
                    if (v > top1) { top2 = top1; top1 = v; }
                    else if (v > top2) { top2 = v; }
                }
                if (top1 > top2 + (st.maxSims - st.simsDone)) {
                    doneMove = true;
                }
            }
            if (doneMove) finishMoveFromRoot(st);
        };

        for (const [engine, waves] of wavesByEngine.entries()) {
            const toEvalBoards = [];
            const leafToEvalIdx = new Map();
            for (const w of waves) {
                for (const item of w.pendingLeaves) {
                    const lf = item.leaf;
                    if (!lf.terminal && !lf.expanded && !leafToEvalIdx.has(lf)) {
                        leafToEvalIdx.set(lf, toEvalBoards.length);
                        toEvalBoards.push(item.simBoard);
                    }
                }
            }
            let batchEv = null;
            let gpuTacList = null;
            let gpuBouzyScores = null;
            if (toEvalBoards.length > 0) {
                let toEvalSamples;
                if (engine.device && toEvalBoards.length >= 2) {
                    const gpuFeat = GoBoardFeaturesWebGPU.getForDevice(engine.device);
                    const extracted = await gpuFeat.extractAndScoreBatch(toEvalBoards);
                    toEvalSamples = extracted.samples;
                    gpuTacList = extracted.tacScoresList;
                    gpuBouzyScores = extracted.bouzyScores;
                } else {
                    toEvalSamples = toEvalBoards.map((bd) => extractGoNxNGraphSample(bd));
                }
                batchEv = await evalEngineBatch(engine, toEvalSamples);
            }
            for (const w of waves) {
                applyWaveResults(w, leafToEvalIdx, batchEv, gpuTacList, gpuBouzyScores);
            }
        }
        for (const w of heurWaves) {
            applyWaveResults(w, null, null);
        }
    }

    // 4. Clean tight tactical completion for any games that reached activePliesCap before double-pass
    //    When a WebGPU device is available, advance all finishing boards in lockstep on GPU.
    let sharedGpuDevice = null;
    for (const st of states) {
        const bDev = st.agents[BLACK]?.cfg?.engine?.device;
        const wDev = st.agents[WHITE]?.cfg?.engine?.device;
        if (bDev) { sharedGpuDevice = bDev; break; }
        if (wDev) { sharedGpuDevice = wDev; break; }
    }
    const finishing = states.filter((st) => st.phase === 'finish');
    if (sharedGpuDevice && finishing.length >= 4) {
        const gpuFeat = GoBoardFeaturesWebGPU.getForDevice(sharedGpuDevice);
        const finPlies = new Int32Array(finishing.length);
        while (true) {
            const batchIdx = [];
            const batchBoards = [];
            for (let i = 0; i < finishing.length; i++) {
                const st = finishing[i];
                if (st.phase === 'finish' && st.board.consecutivePasses < 2 && finPlies[i] < st.maxFinishPlies) {
                    batchIdx.push(i);
                    batchBoards.push(st.board);
                } else {
                    st.phase = 'done';
                }
            }
            if (batchBoards.length === 0) break;

            if (batchBoards.length >= 4) {
                const { tacScoresList } = await gpuFeat.extractAndScoreBatch(batchBoards, {
                    refineLadders: true,
                    enforceSuperko: false
                });
                for (let k = 0; k < batchIdx.length; k++) {
                    const st = finishing[batchIdx[k]];
                    const scores = tacScoresList[k];
                    // Pick highest-scoring Superko-legal move (exact match to selectTightHeuristicMove)
                    let played = -1;
                    for (let attempt = 0; attempt < 4; attempt++) {
                        let bestM = st.board.passMove;
                        let bestS = -2000000;
                        for (let m = 0; m < numA; m++) {
                            if (scores[m] > bestS) { bestS = scores[m]; bestM = m; }
                        }
                        const undo = st.board.playMove(bestM, st.history);
                        if (undo) { played = bestM; break; }
                        scores[bestM] = -2000000;
                    }
                    if (played < 0) {
                        played = st.board.passMove;
                        st.board.playMove(played, st.history);
                    }
                    st.moves.push(played);
                    finPlies[batchIdx[k]]++;
                }
            } else {
                for (let k = 0; k < batchIdx.length; k++) {
                    const st = finishing[batchIdx[k]];
                    let mv = st.board.selectTightHeuristicMove(null, st.history, 1);
                    let undo = st.board.playMove(mv, st.history);
                    if (!undo) {
                        mv = st.board.passMove;
                        st.board.playMove(mv, st.history);
                    }
                    st.moves.push(mv);
                    finPlies[batchIdx[k]]++;
                }
            }
        }
    } else {
        for (const st of finishing) {
            let fin = 0;
            while (st.board.consecutivePasses < 2 && fin < st.maxFinishPlies) {
                let mv = st.board.selectTightHeuristicMove(null, st.history, 1);
                let undo = st.board.playMove(mv, st.history);
                if (!undo) {
                    mv = st.board.passMove;
                    st.board.playMove(mv, st.history);
                }
                st.moves.push(mv);
                fin++;
            }
            st.phase = 'done';
        }
    }

    const games = states.map((st) => {
        const finalScoreHalfPts = st.board.scoreTrompTaylorHalfPts();
        return {
            N,
            komiHalfPts: st.board.komiHalfPts,
            scoreHalfPts: finalScoreHalfPts,
            finalScoreHalfPts,
            blackWins: finalScoreHalfPts > 0,
            plies: st.board.plies,
            activePlies: st.activePlies || st.moves.length,
            blackCaptures: st.board.blackCaptures,
            whiteCaptures: st.board.whiteCaptures,
            moves: st.moves,
            policyTargets: st.policyTargets,
            finalOwnershipBlack: st.board.getOwnershipMap(),
            finalBoard: st.board,
            meta: st.spec.meta || {}
        };
    });

    return {
        games,
        stats: {
            numGames: games.length,
            totalGpuBatches,
            totalLeavesEvaluated,
            avgLeavesPerGpuBatch: +(totalLeavesEvaluated / Math.max(1, totalGpuBatches)).toFixed(1)
        }
    };
}

