/**
 * GoldenGoPlayer: Browser- & Node-Compatible UI Play Controller for Numerak's
 * Multi-Scale Pure-Integer Golden GNN Go Engine (5x5 / 9x9 / 13x13 / 19x19).
 *
 * Zero Node-only imports (`fs` / `path` free) so any future browser/React/WebGPU UI
 * can fetch `models/go/golden_go_gnn_v1.json`, instantiate `GoldenGoSession.fromCheckpoint(...)`,
 * and play immediately on WebGPU (or automatically fall back to bit-identical pure-integer CPU).
 */

import {
    GoldenGraphWebGPUEngine,
    GoldenGraphCPUInference,
    GOLDEN_GNN_CHECKPOINT_FORMAT
} from './GoldenGraphWebGPU.js';
import {
    GoldenBidirectionalTransformerWebGPU,
    GoldenBidirectionalTransformerCPUInference,
    GOLDEN_BIDIR_TF_CHECKPOINT_FORMAT
} from './GoldenBidirectionalTransformerWebGPU.js';
import {
    GoTiledQCSPWebGPU,
    GoTiledQCSPCPUInference,
    GOLDEN_QCSP_CHECKPOINT_FORMAT
} from './GoTiledQCSPWebGPU.js';
import {
    EMPTY,
    BLACK,
    WHITE,
    defaultKomiHalfPts,
    formatGoCoord,
    parseGoCoord,
    getGoGeometry,
    GoBoardNxN,
    extractGoNxNGraphSample,
    GoldenGoMCTS
} from './GoEngineNxN.js';

export const DEFAULT_HOPS_BY_BOARD = {
    5: 4,
    7: 4,
    9: 4,
    13: 5,
    19: 6
};

export const GO_DIFFICULTY_PRESETS = {
    instant_1ply: {
        id: 'instant_1ply',
        label: 'Instant (Direct / 0-MCTS)',
        mode: 'gnn_1ply',
        maxSims: 0,
        batchLeaves: 1,
        adaptiveHalt: true
    },
    fast: {
        id: 'fast',
        label: 'Fast (24-Sim Batched PUCT)',
        mode: 'mcts',
        maxSims: 24,
        batchLeaves: 4,
        adaptiveHalt: true
    },
    standard: {
        id: 'standard',
        label: 'Standard (48-Sim Batched PUCT)',
        mode: 'mcts',
        maxSims: 48,
        batchLeaves: 4,
        adaptiveHalt: true
    },
    strong: {
        id: 'strong',
        label: 'Strong (96-Sim Batched PUCT)',
        mode: 'mcts',
        maxSims: 96,
        batchLeaves: 4,
        adaptiveHalt: true
    },
    deep: {
        id: 'deep',
        label: 'Deep (192-Sim Batched PUCT)',
        mode: 'mcts',
        maxSims: 192,
        batchLeaves: 4,
        adaptiveHalt: true
    }
};

export function moveToSgfCoord(move, N) {
    if (move === N * N || move < 0 || move >= N * N) return '';
    const r = (move / N) | 0;
    const c = move % N;
    return String.fromCharCode(97 + c) + String.fromCharCode(97 + r);
}

export function sgfCoordToMove(sgfCoord, N) {
    if (!sgfCoord || sgfCoord.length < 2) return N * N;
    const c = sgfCoord.charCodeAt(0) - 97;
    const r = sgfCoord.charCodeAt(1) - 97;
    if (c < 0 || c >= N || r < 0 || r >= N) return N * N;
    return r * N + c;
}

function defaultHopsForSize(N, checkpoint) {
    const map = checkpoint?.meta?.defaultHopsByBoard || DEFAULT_HOPS_BY_BOARD;
    if (map[N] !== undefined) return map[N];
    if (map[String(N)] !== undefined) return map[String(N)];
    return N >= 19 ? 6 : (N >= 13 ? 5 : 4);
}

/**
 * Interactive Play & Analysis Controller for a single loaded Golden GNN checkpoint.
 * Supports instant board-size switching (5x5 / 9x9 / 13x13 / 19x19), Human vs AI or AI vs AI,
 * undo stack, subtree reuse across moves, live heatmaps / ownership maps, and SGF export/import.
 */
export class GoldenGoSession {
    constructor({ checkpoint, backend, engine, boardSize = 19, komiHalfPts = null, difficulty = 'standard', numHops = null }) {
        this.checkpoint = checkpoint;
        this.backend = backend; // 'webgpu' | 'cpu-i32'
        this.engine = engine;
        this.boardSize = boardSize;
        this.numHops = numHops ?? defaultHopsForSize(boardSize, checkpoint);
        this.difficulty = typeof difficulty === 'string'
            ? (GO_DIFFICULTY_PRESETS[difficulty] || GO_DIFFICULTY_PRESETS.standard)
            : { ...GO_DIFFICULTY_PRESETS.standard, ...difficulty };

        const mctsDefaults = checkpoint?.meta?.mctsDefaults || {};
        this.mcts = new GoldenGoMCTS(engine, {
            cPuct: mctsDefaults.cPuct ?? 680,
            batchLeaves: this.difficulty.batchLeaves ?? mctsDefaults.batchLeaves ?? 4,
            tacticalPriorBlend: mctsDefaults.tacticalPriorBlend ?? 1,
            gnnPriorWeight: mctsDefaults.gnnPriorWeight ?? 2,
            gnnValueWeight: mctsDefaults.gnnValueWeight ?? 1,
            seed: mctsDefaults.seed ?? 1597
        });

        this.newGame({ boardSize, komiHalfPts });
    }

    /**
     * Primary UI entrypoint: loads a saved `numerak-golden-go-qcsp-v1`, `numerak-golden-bidir-tf-v1`,
     * or `numerak-golden-go-gnn-v1` checkpoint JSON object onto WebGPU (if `device` is provided)
     * or bit-identical pure-integer CPU fallback.
     */
    static async fromCheckpoint(checkpoint, {
        device = null,
        boardSize = 19,
        komiHalfPts = null,
        difficulty = 'standard',
        numHops = null
    } = {}) {
        const fmt = checkpoint?.format;
        const isQcsp = fmt === GOLDEN_QCSP_CHECKPOINT_FORMAT;
        const isBidirTf = fmt === GOLDEN_BIDIR_TF_CHECKPOINT_FORMAT;
        const isGnn = fmt === GOLDEN_GNN_CHECKPOINT_FORMAT;
        if (!checkpoint || (!isQcsp && !isBidirTf && !isGnn)) {
            throw new Error(`GoldenGoSession.fromCheckpoint: invalid checkpoint format (${fmt})`);
        }
        const geom = getGoGeometry(boardSize);
        const targetHops = isQcsp
            ? ((checkpoint.architecture?.searchDepthPlies ?? 3) + (checkpoint.architecture?.quiescencePlies ?? 2))
            : isBidirTf
                ? (checkpoint.architecture?.numLayers ?? 3)
                : (numHops ?? defaultHopsForSize(boardSize, checkpoint));
        let engine;
        let backend;
        if (isQcsp) {
            if (device) {
                engine = await GoTiledQCSPWebGPU.fromCheckpoint(device, checkpoint, geom.topology);
                backend = 'webgpu';
            } else {
                engine = GoTiledQCSPCPUInference.fromCheckpoint(checkpoint, geom.topology);
                backend = 'cpu-i32';
            }
        } else if (isBidirTf) {
            if (device) {
                engine = await GoldenBidirectionalTransformerWebGPU.fromCheckpoint(device, checkpoint, geom.topology);
                backend = 'webgpu';
            } else {
                engine = new GoldenBidirectionalTransformerCPUInference(checkpoint, geom.topology);
                backend = 'cpu-i32';
            }
        } else if (device) {
            engine = await GoldenGraphWebGPUEngine.fromCheckpoint(device, checkpoint, geom.topology, {
                numHops: targetHops
            });
            backend = 'webgpu';
        } else {
            engine = GoldenGraphCPUInference.fromCheckpoint(checkpoint, geom.topology, {
                numHops: targetHops
            });
            backend = 'cpu-i32';
        }
        return new GoldenGoSession({
            checkpoint,
            backend,
            engine,
            boardSize,
            komiHalfPts,
            difficulty,
            numHops: targetHops
        });
    }

    /**
     * Convenience browser entrypoint: fetches a checkpoint JSON URL directly.
     */
    static async fromURL(url, options = {}) {
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`Failed to fetch Golden Go checkpoint from ${url}: HTTP ${resp.status}`);
        const ckpt = await resp.json();
        return GoldenGoSession.fromCheckpoint(ckpt, options);
    }

    async setBoardSize(N, { komiHalfPts = null, numHops = null } = {}) {
        const geom = getGoGeometry(N);
        const fmt = this.checkpoint?.format;
        const isQcsp = fmt === GOLDEN_QCSP_CHECKPOINT_FORMAT;
        const isBidirTf = fmt === GOLDEN_BIDIR_TF_CHECKPOINT_FORMAT;
        const targetHops = isQcsp
            ? ((this.checkpoint.architecture?.searchDepthPlies ?? 3) + (this.checkpoint.architecture?.quiescencePlies ?? 2))
            : isBidirTf
                ? (this.checkpoint.architecture?.numLayers ?? 3)
                : (numHops ?? defaultHopsForSize(N, this.checkpoint));
        if (typeof this.engine.swapTopologyInference === 'function') {
            await this.engine.swapTopologyInference(geom.topology, { numHops: targetHops });
        } else if (typeof this.engine.swapTopology === 'function') {
            this.engine.swapTopology(geom.topology, { numHops: targetHops });
        } else if (typeof this.engine.setBoardSize === 'function') {
            this.engine.setBoardSize(N);
        }
        this.boardSize = N;
        this.numHops = targetHops;
        return this.newGame({ boardSize: N, komiHalfPts });
    }

    setDifficulty(presetOrOptions) {
        if (typeof presetOrOptions === 'string') {
            this.difficulty = GO_DIFFICULTY_PRESETS[presetOrOptions] || GO_DIFFICULTY_PRESETS.standard;
        } else {
            this.difficulty = { ...this.difficulty, ...presetOrOptions };
        }
        this.mcts.batchLeaves = Math.max(1, this.difficulty.batchLeaves ?? 4);
        return this.difficulty;
    }

    newGame({ boardSize = this.boardSize, komiHalfPts = null } = {}) {
        const N = boardSize;
        const komi = komiHalfPts !== null ? komiHalfPts : defaultKomiHalfPts(N);
        this.board = new GoBoardNxN(N, komi);
        this.history = new Set([this.board.hash]);
        this.moveLog = []; // [{ move, coord, color, captured, undo }]
        this.lastAnalysis = null;
        this.mcts.resetTree();
        return this.getState();
    }

    isLegalMove(coordOrIdx) {
        const mv = parseGoCoord(coordOrIdx, this.board.N);
        if (mv < 0 || mv > this.board.passMove) return false;
        if (mv === this.board.passMove) return true;
        const undo = this.board.playMove(mv, this.history);
        if (!undo) return false;
        this.board.undoMove(undo, this.history);
        return true;
    }

    playMove(coordOrIdx) {
        const mv = parseGoCoord(coordOrIdx, this.board.N);
        if (mv < 0 || mv > this.board.passMove) {
            return { ok: false, reason: 'invalid_coordinate' };
        }
        const color = this.board.toPlay;
        const undo = this.board.playMove(mv, this.history);
        if (!undo) {
            return { ok: false, reason: 'illegal_move_or_ko_or_suicide' };
        }
        const entry = {
            move: mv,
            coord: formatGoCoord(mv, this.board.N),
            color,
            captured: undo.captured ? [...undo.captured] : [],
            undo
        };
        this.moveLog.push(entry);
        const reusedVisits = this.mcts.advanceRoot(mv, this.board.hash);
        return {
            ok: true,
            move: entry.move,
            coord: entry.coord,
            color: entry.color,
            captured: entry.captured,
            reusedVisits,
            state: this.getState()
        };
    }

    undoMove() {
        if (this.moveLog.length === 0) return { ok: false, reason: 'empty_history' };
        const last = this.moveLog.pop();
        this.board.undoMove(last.undo, this.history);
        this.mcts.resetTree();
        this.lastAnalysis = null;
        return { ok: true, undoneMove: last.coord, state: this.getState() };
    }

    async _runPure1PlyAnalysis() {
        const t0 = performance.now();
        const samp = extractGoNxNGraphSample(this.board, { historySet: this.history });
        const ev = await this.engine.inferBatch([samp]);
        const logits = ev.polLogitsFlat;
        const tac = this.board.scoreTacticalMoves(this.history);
        const numA = this.board.numCells + 1;
        const heatmap = new Int32Array(numA);

        const cands = [];
        let maxL = -2147483648;
        let minL = 2147483647;
        for (let m = 0; m < numA; m++) {
            if (tac[m] <= -500000) continue;
            const sc = logits[m];
            if (sc > maxL) maxL = sc;
            if (sc < minL) minL = sc;
            cands.push({ move: m, sc });
        }
        const span = Math.max(32, maxL - minL);
        for (const c of cands) {
            heatmap[c.move] = Math.trunc(((c.sc - minL) * 1000) / span);
        }
        cands.sort((a, b) => (b.sc - a.sc) || (a.move - b.move));

        let bestMove = cands.length > 0 ? cands[0].move : this.board.passMove;
        if (bestMove === this.board.passMove && cands.length > 1 && tac[this.board.passMove] <= 0) {
            bestMove = cands[1].move;
        }
        const rawVal = Math.max(-512, Math.min(512, ev.valPreds[0])) | 0;
        const bVal = this.board.toPlay === BLACK ? rawVal : -rawVal;
        const winrateBlackPermille = Math.max(1, Math.min(999, 500 + Math.trunc((bVal * 490) / 512)));
        return {
            bestMove,
            bestCoord: formatGoCoord(bestMove, this.board.N),
            rootVal: rawVal,
            winrateBlackPermille,
            scoreLeadHalfPts: this.board.evaluatePositionHalfPts(),
            topCandidates: cands.slice(0, 8).map((c) => ({
                move: c.move,
                coord: formatGoCoord(c.move, this.board.N),
                visits: 1,
                priorPermille: heatmap[c.move],
                qVal: rawVal,
                winratePermille: Math.max(1, Math.min(999, 500 + Math.trunc((rawVal * 490) / 512))),
                pvMoves: [c.move],
                pvCoords: [formatGoCoord(c.move, this.board.N)]
            })),
            policyHeatmap: heatmap,
            ownershipMap: this.board.getOwnershipMap(),
            stats: {
                mode: 'gnn_1ply',
                simsDone: 0,
                reusedVisits: 0,
                gpuBatches: 1,
                haltedEarly: true,
                elapsedMs: +(performance.now() - t0).toFixed(2),
                backend: this.backend,
                numHops: this.numHops
            }
        };
    }

    /**
     * Non-destructive UI analysis mode: evaluates the current board and returns top candidate moves,
     * Principal Variations, normalized policy heatmap (0..1000), ownership map (-100..+100), and winrate.
     */
    async analyzePosition(overrides = {}) {
        const cfg = { ...this.difficulty, ...overrides };
        if (cfg.mode === 'gnn_1ply' || (cfg.maxSims ?? 0) <= 0) {
            const res = await this._runPure1PlyAnalysis();
            this.lastAnalysis = res;
            return res;
        }

        const t0 = performance.now();
        const maxSims = cfg.maxSims ?? 48;
        const sr = await this.mcts.search(this.board, {
            maxSims,
            adaptiveHalt: cfg.adaptiveHalt ?? true,
            minSimsBeforeHalt: cfg.minSimsBeforeHalt ?? Math.max(12, maxSims >> 1),
            historySet: this.history,
            reuseTree: cfg.reuseTree ?? true,
            collectAnalysis: true
        });
        const analysis = {
            bestMove: sr.bestMove,
            bestCoord: formatGoCoord(sr.bestMove, this.board.N),
            rootVal: sr.rootVal,
            winrateBlackPermille: sr.winrateBlackPermille,
            scoreLeadHalfPts: this.board.evaluatePositionHalfPts(),
            topCandidates: sr.topCandidates || [],
            policyHeatmap: sr.policyHeatmap,
            ownershipMap: this.board.getOwnershipMap(),
            stats: {
                mode: 'mcts',
                simsDone: sr.simsDone,
                reusedVisits: sr.reusedVisits,
                gpuBatches: sr.gpuBatches,
                haltedEarly: sr.haltedEarly,
                elapsedMs: +(performance.now() - t0).toFixed(2),
                backend: this.backend,
                numHops: this.numHops
            }
        };
        this.lastAnalysis = analysis;
        return analysis;
    }

    /**
     * Fast single-pass (~3 ms WebGPU) live evaluation for the CURRENT board position & player to move.
     * Reuses any already-explored MCTS subtree children (for real multi-ply PV lines and visit counts)
     * while guaranteeing every returned candidate move is 100% legal and clickable right now.
     */
    async quickAnalyzeCurrentPosition() {
        const t0 = performance.now();
        const N = this.board.N;
        const numA = this.board.numCells + 1;
        const samp = extractGoNxNGraphSample(this.board, { historySet: this.history });
        const ev = await this.engine.inferBatch([samp]);
        const logits = ev.polLogitsFlat;
        const heatmap = new Int32Array(numA);
        const priors = this.mcts._buildPriors(this.board, logits, this.history, heatmap);

        const rootVal = this.mcts._combineLeafValue(this.board, ev.valPreds[0]);
        const bVal = this.board.toPlay === BLACK ? rootVal : -rootVal;
        let winrateBlackPermille = Math.max(1, Math.min(999, 500 + Math.trunc((bVal * 490) / 512)));

        const merged = [];
        const seen = new Set();

        // Pull already-explored legal children & PVs from reused MCTS subtree when available
        const root = this.mcts._root;
        if (root && this.mcts._rootHash === this.board.hash && root.expanded && root.children && root.toPlay === this.board.toPlay) {
            if (root.visits > 1) {
                const rQ = Math.trunc(root.valueSum / root.visits);
                const rB = this.board.toPlay === BLACK ? rQ : -rQ;
                winrateBlackPermille = Math.max(1, Math.min(999, 500 + Math.trunc((rB * 490) / 512)));
            }
            const sortedTree = [...root.children].sort((a, b) => (b.node.visits - a.node.visits) || (b.prior - a.prior));
            for (const ch of sortedTree) {
                if (ch.node.visits <= 0 || seen.has(ch.move)) continue;
                if (ch.move !== this.board.passMove && !this.isLegalMove(ch.move)) continue;
                seen.add(ch.move);
                const qVal = -Math.trunc(ch.node.valueSum / ch.node.visits);
                const pvMoves = this.mcts._extractPV(ch, 6);
                merged.push({
                    move: ch.move,
                    coord: formatGoCoord(ch.move, N),
                    visits: ch.node.visits,
                    priorPermille: Math.trunc((ch.prior * 1000) / 1024),
                    qVal,
                    winratePermille: Math.max(1, Math.min(999, 500 + Math.trunc((qVal * 490) / 512))),
                    pvMoves,
                    pvCoords: pvMoves.map((m) => formatGoCoord(m, N))
                });
                if (merged.length >= 8) break;
            }
        }

        // Fill remaining candidate slots from live GNN+tactical legal priors for the current turn
        for (const p of priors) {
            if (merged.length >= 8) break;
            if (seen.has(p.move)) continue;
            if (p.move !== this.board.passMove && !this.isLegalMove(p.move)) continue;
            seen.add(p.move);
            const priorPermille = Math.trunc((p.prior * 1000) / 1024);
            merged.push({
                move: p.move,
                coord: formatGoCoord(p.move, N),
                visits: 0,
                priorPermille,
                qVal: rootVal,
                winratePermille: Math.max(1, Math.min(999, 500 + Math.trunc((rootVal * 490) / 512))),
                pvMoves: [p.move],
                pvCoords: [formatGoCoord(p.move, N)]
            });
        }

        const bestMove = merged.length > 0 ? merged[0].move : this.board.passMove;
        const analysis = {
            bestMove,
            bestCoord: formatGoCoord(bestMove, N),
            rootVal,
            winrateBlackPermille,
            scoreLeadHalfPts: this.board.evaluatePositionHalfPts(),
            topCandidates: merged,
            policyHeatmap: heatmap,
            ownershipMap: this.board.getOwnershipMap(),
            stats: {
                mode: 'live_preview',
                simsDone: 0,
                reusedVisits: root && this.mcts._rootHash === this.board.hash ? Math.max(0, root.visits - 1) : 0,
                gpuBatches: 1,
                haltedEarly: true,
                elapsedMs: +(performance.now() - t0).toFixed(2),
                backend: this.backend,
                numHops: this.numHops
            }
        };
        this.lastAnalysis = analysis;
        return analysis;
    }

    /**
     * Computes the AI's move and applies it directly to the active game board.
     */
    async thinkAndPlay(overrides = {}) {
        const analysis = await this.analyzePosition(overrides);
        let playRes = this.playMove(analysis.bestMove);
        if (!playRes.ok) {
            playRes = this.playMove(this.board.passMove);
        }
        return {
            playedMove: playRes.move,
            coord: playRes.coord,
            color: playRes.color,
            captured: playRes.captured,
            analysis,
            state: playRes.state
        };
    }

    getLegalMoves() {
        const legal = [];
        for (let m = 0; m < this.board.numCells; m++) {
            if (this.board.cells[m] !== EMPTY || m === this.board.koPoint) continue;
            const u = this.board.playMove(m, this.history);
            if (u) {
                legal.push(m);
                this.board.undoMove(u, this.history);
            }
        }
        legal.push(this.board.passMove);
        return legal;
    }

    /**
     * Returns a clean JSON-serializable state snapshot ideal for React/Canvas UI state hydration.
     */
    getState() {
        const b = this.board;
        const tt = b.computeTrompTaylorMap();
        return {
            boardSize: b.N,
            komiHalfPts: b.komiHalfPts,
            komi: b.komiHalfPts / 2,
            toPlay: b.toPlay,
            toPlayName: b.toPlay === BLACK ? 'BLACK' : 'WHITE',
            plies: b.plies,
            koPoint: b.koPoint,
            koCoord: b.koPoint >= 0 ? formatGoCoord(b.koPoint, b.N) : null,
            prevMove: b.prevMove,
            prevMoveCoord: b.prevMove >= 0 ? formatGoCoord(b.prevMove, b.N) : null,
            blackCaptures: b.blackCaptures,
            whiteCaptures: b.whiteCaptures,
            consecutivePasses: b.consecutivePasses,
            isGameOver: b.consecutivePasses >= 2,
            cells: Array.from(b.cells),
            moves: this.moveLog.map((e) => e.move),
            moveCoords: this.moveLog.map((e) => e.coord),
            trompTaylorScoreHalfPts: tt.scoreHalfPts,
            positionalScoreHalfPts: b.evaluatePositionHalfPts(),
            ownershipMap: Array.from(b.getOwnershipMap()),
            trompTaylorTerritory: Array.from(tt.territory),
            backend: this.backend,
            numHops: this.numHops,
            difficulty: this.difficulty.id,
            modelFormat: this.checkpoint?.format || null,
            modelChecksum: this.checkpoint?.checksum || null
        };
    }

    exportSGF({
        blackName = 'Black',
        whiteName = null,
        event = 'Numerak Pure-Integer Go'
    } = {}) {
        const resolvedWhite = whiteName || this.checkpoint?.meta?.displayName || 'Numerak Golden Go';
        const b = this.board;
        const tt = b.scoreTrompTaylorHalfPts();
        const resStr = `${tt > 0 ? 'B' : 'W'}+${Math.abs(tt / 2).toFixed(1)}`;
        const header = `(;FF[4]GM[1]CA[UTF-8]AP[NumerakGoldenGo:1.0]` +
            `SZ[${b.N}]KM[${(b.komiHalfPts / 2).toFixed(1)}]` +
            `EV[${event}]PB[${blackName}]PW[${resolvedWhite}]RE[${resStr}]`;
        const body = this.moveLog.map((e) => {
            const tag = e.color === BLACK ? 'B' : 'W';
            return `;${tag}[${moveToSgfCoord(e.move, b.N)}]`;
        }).join('');
        return `${header}${body})`;
    }

    async loadSGF(sgfText) {
        const szMatch = sgfText.match(/SZ\[(\d+)\]/);
        const kmMatch = sgfText.match(/KM\[([+-]?\d+(?:\.\d+)?)\]/);
        const N = szMatch ? Number.parseInt(szMatch[1], 10) : this.boardSize;
        const komiHalfPts = kmMatch ? Math.round(Number.parseFloat(kmMatch[1]) * 2) : defaultKomiHalfPts(N);

        if (N !== this.boardSize) {
            await this.setBoardSize(N, { komiHalfPts });
        } else {
            this.newGame({ boardSize: N, komiHalfPts });
        }

        const moveRegex = /;([BW])\[([a-z]{0,2})\]/g;
        let match;
        let loaded = 0;
        while ((match = moveRegex.exec(sgfText)) !== null) {
            const mv = sgfCoordToMove(match[2], N);
            const res = this.playMove(mv);
            if (!res.ok) break;
            loaded++;
        }
        return { ok: true, boardSize: N, movesLoaded: loaded, state: this.getState() };
    }

    destroy() {
        if (this.engine?.destroy) this.engine.destroy();
    }
}

export {
    EMPTY,
    BLACK,
    WHITE,
    formatGoCoord,
    parseGoCoord,
    defaultKomiHalfPts,
    GOLDEN_QCSP_CHECKPOINT_FORMAT,
    GOLDEN_BIDIR_TF_CHECKPOINT_FORMAT,
    GOLDEN_GNN_CHECKPOINT_FORMAT
};
