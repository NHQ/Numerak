/**
 * GoTiledQCSPWebGPU: Pure-Integer GPU-Accelerated Tiled 5x5 Adversarial Golden QCSP Go Engine
 * with Synthetic Golden-Angle 50/50 Endgame Imprinting.
 *
 * Architecture (zero neural network required, zero f32, zero hardware '/', bit-exact JS mirror):
 *   1. Synthetic Golden-Angle 50/50 Endgame Imprinter:
 *      - Generates balanced close-game boards partitioned along golden-angle normals
 *        (theta_k = k * 2*pi / phi^2 ~ 137.508 deg), perturbed by organic multi-frequency
 *        integer barrier waves, random interior eye/cutting holes, and viable capture counts.
 *      - Imprints a D4-symmetrized 4-state 3x3 Golden Shape & Exclusion table (`Int32Array(65536)`,
 *        2 bits/neighbor across {EMPTY, OWN, OPP, WALL}) via zero-backprop relational frequency
 *        induction (GoldenCSP exclusion of dead/self-filling shapes vs living/frontier shapes).
 *   2. 3-Pass Pure-Integer WebGPU Pipeline:
 *      - Pass 1 (`qcsp_board_prep`, 1 workgroup/board): exact global chain flood-fill, global
 *        liberties & chain sizes, 2-hop Bouzy influence, and 3x3 Golden-Angle shape lookup.
 *      - Pass 2 (`qcsp_tiled_5x5_search`, 1 thread per (board, intersection)):
 *        Extracts a boundary-clamped 5x5 register bitboard (`u32` masks for stones, walls,
 *        external-liberty anchors, and multi-stone chain weights) centered on each legal move `m`,
 *        then executes iterative 3-ply + capture-quiescence adversarial minimax with alpha-beta
 *        pruning and Golden State-Word (F_2) ray move ordering to compute the exact Conway/Berlekamp
 *        local temperature `swing(m) = V_play(m) - V_opp(m)` + sente urgency + local ownership.
 *      - Pass 3 (`qcsp_global_aggregate`, 1 workgroup/board): combines local QCSP temperature,
 *        imprinted Golden-Angle 3x3 shape rays, global Bouzy frontier/fuseki geometry, and clean
 *        pass gating into `{ polLogitsFlat, valPreds, auxPredsFlat }` — drop-in compatible with
 *        `GoldenGoMCTS`, `runConcurrentBatchedGoGames`, and `scripts/train_golden_go_loop.js`.
 */

import { GoldenIntRNG } from './GoldenCSP.js';
import { EMPTY, BLACK, WHITE, defaultKomiHalfPts, GoBoardNxN } from './GoEngineNxN.js';

export const QCSP_MAX_BOARD_N = 19;
export const QCSP_MAX_CELLS = QCSP_MAX_BOARD_N * QCSP_MAX_BOARD_N; // 361
export const QCSP_BOARD_HEADER = 4;
export const QCSP_BOARD_STRIDE = QCSP_BOARD_HEADER + QCSP_MAX_CELLS; // 365 u32 words per board
export const QCSP_SHAPE_TABLE_SIZE = 65536; // 4^8 4-state 3x3 neighborhood table (base)
export const QCSP_PHASE_COUNT = 3; // 0=opening (>66% empty), 1=midgame, 2=endgame (<33% empty)
export const QCSP_PHASE_TABLE_OFFSET = QCSP_SHAPE_TABLE_SIZE; // 65536
export const QCSP_DIAMOND_OFFSET = QCSP_SHAPE_TABLE_SIZE * (1 + QCSP_PHASE_COUNT); // 262144
export const QCSP_DIAMOND_TABLE_SIZE = 524288; // 2^19 exact-key [canon24 << 8 | (bias + 128)] slots (2.0 MB)
export const QCSP_DIAMOND_MASK = QCSP_DIAMOND_TABLE_SIZE - 1; // 524287
export const QCSP_UNIFIED_TABLE_WORDS = QCSP_DIAMOND_OFFSET + QCSP_DIAMOND_TABLE_SIZE; // 786432 words (3.0 MB)

// Pure-integer Q10 golden-angle unit normal table: theta_k = k * 137.507764 deg (cos*1024, sin*1024)
const GOLDEN_ANGLE_RAD = Math.PI * (3 - Math.sqrt(5));
const GOLDEN_NORMALS_Q10 = (() => {
    const out = new Int32Array(128 * 2);
    for (let k = 0; k < 128; k++) {
        const ang = k * GOLDEN_ANGLE_RAD;
        out[k * 2 + 0] = Math.round(Math.cos(ang) * 1024) | 0;
        out[k * 2 + 1] = Math.round(Math.sin(ang) * 1024) | 0;
    }
    return out;
})();

// 8 neighbors around center (dr, dc) in fixed order 0..7: N, E, S, W, NE, SE, SW, NW
const NB8_DR = [-1, 0, 1, 0, -1, 1, 1, -1];
const NB8_DC = [0, 1, 0, -1, 1, 1, -1, -1];

// D4 symmetry permutations of the 8 neighbor slots [0..7] = [N, E, S, W, NE, SE, SW, NW]
const D4_NB8_PERMS = [
    [0, 1, 2, 3, 4, 5, 6, 7], // id
    [3, 0, 1, 2, 7, 4, 5, 6], // rot90 CW
    [2, 3, 0, 1, 6, 7, 4, 5], // rot180
    [1, 2, 3, 0, 5, 6, 7, 4], // rot270 CW
    [0, 3, 2, 1, 7, 6, 5, 4], // flip H
    [1, 0, 3, 2, 4, 7, 6, 5], // flip diag
    [2, 1, 0, 3, 5, 4, 7, 6], // flip V
    [3, 2, 1, 0, 6, 5, 4, 7]  // flip anti-diag
];

// 5x5 Bitboard constants (bit = r * 5 + c, bits 0..24)
const MASK25 = 0x1FFFFFF;
const NOT_COL0 = 0x1EF7BDE; // clears bits 0,5,10,15,20
const NOT_COL4 = 0x0F7BDEF; // clears bits 4,9,14,19,24
const CORE_3X3 = 0x00739C0; // r in 1..3, c in 1..3
const RING_OUTER = 0x1F8C63F; // r in {0,4} or c in {0,4}
const CENTER_BIT = 1 << 12; // (2, 2)

// ---------------------------------------------------------------------------
// 1. Synthetic Golden-Angle 50/50 Endgame Generator & Zero-Backprop Imprinter
// ---------------------------------------------------------------------------

function inspectChainFlat(cells, N, startIdx) {
    const color = cells[startIdx];
    const stack = [startIdx];
    const seen = new Uint8Array(N * N);
    const libSeen = new Uint8Array(N * N);
    seen[startIdx] = 1;
    let libs = 0;
    let head = 0;
    while (head < stack.length) {
        const cur = stack[head++];
        const r = (cur / N) | 0;
        const c = cur % N;
        if (r > 0) {
            const nb = cur - N;
            if (cells[nb] === EMPTY) { if (!libSeen[nb]) { libSeen[nb] = 1; libs++; } }
            else if (cells[nb] === color && !seen[nb]) { seen[nb] = 1; stack.push(nb); }
        }
        if (r + 1 < N) {
            const nb = cur + N;
            if (cells[nb] === EMPTY) { if (!libSeen[nb]) { libSeen[nb] = 1; libs++; } }
            else if (cells[nb] === color && !seen[nb]) { seen[nb] = 1; stack.push(nb); }
        }
        if (c > 0) {
            const nb = cur - 1;
            if (cells[nb] === EMPTY) { if (!libSeen[nb]) { libSeen[nb] = 1; libs++; } }
            else if (cells[nb] === color && !seen[nb]) { seen[nb] = 1; stack.push(nb); }
        }
        if (c + 1 < N) {
            const nb = cur + 1;
            if (cells[nb] === EMPTY) { if (!libSeen[nb]) { libSeen[nb] = 1; libs++; } }
            else if (cells[nb] === color && !seen[nb]) { seen[nb] = 1; stack.push(nb); }
        }
    }
    return { stones: stack, libs };
}

function scoreTrompTaylorFlat(cells, N, komiHalfPts) {
    const n2 = N * N;
    const seen = new Uint8Array(n2);
    const q = new Int32Array(n2);
    let bArea = 0;
    let wArea = 0;
    for (let i = 0; i < n2; i++) {
        const v = cells[i];
        if (v === BLACK) { bArea++; continue; }
        if (v === WHITE) { wArea++; continue; }
        if (seen[i]) continue;
        let head = 0;
        let tail = 0;
        q[tail++] = i;
        seen[i] = 1;
        let tb = false;
        let tw = false;
        while (head < tail) {
            const cur = q[head++];
            const r = (cur / N) | 0;
            const c = cur % N;
            const check = (nb) => {
                const nv = cells[nb];
                if (nv === EMPTY) {
                    if (!seen[nb]) { seen[nb] = 1; q[tail++] = nb; }
                } else if (nv === BLACK) tb = true;
                else tw = true;
            };
            if (r > 0) check(cur - N);
            if (r + 1 < N) check(cur + N);
            if (c > 0) check(cur - 1);
            if (c + 1 < N) check(cur + 1);
        }
        if (tb && !tw) bArea += tail;
        else if (tw && !tb) wArea += tail;
    }
    return {
        scoreHalfPts: 2 * (bArea - wArea) - komiHalfPts,
        blackArea: bArea,
        whiteArea: wArea
    };
}

/**
 * Generates synthetic balanced (~50/50) Go endgame states rotated by golden angles with
 * organic noisy frontiers, random eye/cutting holes, and viable capture motifs.
 * Pure integer, deterministic, zero rollout cost.
 */
export function generateGoldenAngleEndgames({
    count = 600,
    boardSize = 9,
    maxMarginHalfPts = 22,
    seed = 1597
} = {}) {
    const N = boardSize | 0;
    const n2 = N * N;
    const komiHalfPts = defaultKomiHalfPts(N);
    const rng = new GoldenIntRNG(seed >>> 0);
    const mid2 = N - 1; // 2 * center coordinate (exact integer for odd and even N)
    const endgames = [];
    let attempts = 0;
    const maxAttempts = count * 8;

    while (endgames.length < count && attempts < maxAttempts) {
        const idx = attempts++;
        const angSlot = (idx + rng.nextMod(128)) & 127;
        const nx = GOLDEN_NORMALS_Q10[angSlot * 2 + 0];
        const ny = GOLDEN_NORMALS_Q10[angSlot * 2 + 1];
        // Slight offset around 50/50 split (shifted slightly for komi compensation)
        const offset = ((rng.nextMod(9) - 4) * 160) + (komiHalfPts * 24);
        const waveAmp1 = 180 + rng.nextMod(420);
        const waveAmp2 = 90 + rng.nextMod(220);
        const phase1 = rng.nextMod(128);
        const phase2 = rng.nextMod(128);
        const wallBand = 1150 + rng.nextMod(750); // frontier wall thickness in Q10
        const holeRate = 18 + rng.nextMod(22);    // % random interior holes/eyes
        const dameRate = 12 + rng.nextMod(16);    // % contested frontier dame/cuts

        const cells = new Uint8Array(n2);
        const sideSign = new Int8Array(n2);

        for (let r = 0; r < N; r++) {
            const ry2 = (2 * r - mid2);
            for (let c = 0; c < N; c++) {
                const cx2 = (2 * c - mid2);
                // Signed distance along golden-angle normal (scaled by 2) + organic noisy wave
                const dLin = ((nx * cx2 + ny * ry2) >> 1) + offset;
                const tang = ((-ny * cx2 + nx * ry2) >> 1);
                const w1Idx = (((tang >> 7) + phase1) & 127);
                const w2Idx = (((tang >> 6) + phase2) & 127);
                const wave = ((GOLDEN_NORMALS_Q10[w1Idx * 2] * waveAmp1) >> 10) +
                             ((GOLDEN_NORMALS_Q10[w2Idx * 2 + 1] * waveAmp2) >> 10);
                const jitter = ((rng.nextMod(5) - 2) * 140);
                const d = dLin + wave + jitter;
                const pos = r * N + c;

                if (d >= 0) {
                    sideSign[pos] = 1;
                    if (d <= wallBand) {
                        // Frontier wall stone with occasional contested cutting/dame hole
                        cells[pos] = (rng.nextMod(100) < dameRate) ? EMPTY : BLACK;
                    } else {
                        // Interior territory: mix of empty eyes/territory and living supporting stones
                        cells[pos] = (rng.nextMod(100) < (38 + (holeRate >> 1))) ? EMPTY : BLACK;
                    }
                } else {
                    sideSign[pos] = -1;
                    const ad = -d;
                    if (ad <= wallBand) {
                        cells[pos] = (rng.nextMod(100) < dameRate) ? EMPTY : WHITE;
                    } else {
                        cells[pos] = (rng.nextMod(100) < (38 + (holeRate >> 1))) ? EMPTY : WHITE;
                    }
                }
            }
        }

        // Inject 1..3 realistic tactical capture / eye-hole motifs along the frontier
        let blackCaptures = 0;
        let whiteCaptures = 0;
        const motifBudget = 1 + rng.nextMod(3);
        for (let m = 0; m < motifBudget; m++) {
            const p = rng.nextMod(n2);
            if (cells[p] !== EMPTY) {
                const grp = inspectChainFlat(cells, N, p);
                if (grp.stones.length <= 2 && grp.libs <= 2) {
                    const col = cells[p];
                    for (let k = 0; k < grp.stones.length; k++) cells[grp.stones[k]] = EMPTY;
                    if (col === WHITE) blackCaptures += grp.stones.length;
                    else whiteCaptures += grp.stones.length;
                }
            }
        }

        // Enforce Go legality: remove any 0-liberty dead stones (counting them as viable captures)
        // and punch an eye liberty into any giant solid block with < 2 liberties
        for (let pass = 0; pass < 2; pass++) {
            for (let i = 0; i < n2; i++) {
                if (cells[i] === EMPTY) continue;
                const grp = inspectChainFlat(cells, N, i);
                if (grp.libs === 0) {
                    if (grp.stones.length <= 4) {
                        const col = cells[i];
                        for (let k = 0; k < grp.stones.length; k++) cells[grp.stones[k]] = EMPTY;
                        if (col === WHITE) blackCaptures += grp.stones.length;
                        else whiteCaptures += grp.stones.length;
                    } else {
                        // Punch 2 non-adjacent eyes inside large enclosed group so it forms a living shape
                        const e1 = grp.stones[0];
                        const e2 = grp.stones[grp.stones.length >> 1];
                        cells[e1] = EMPTY;
                        if (e2 !== e1) cells[e2] = EMPTY;
                    }
                }
            }
        }

        // Verify zero illegal 0-liberty chains remain and check 50/50 Tromp-Taylor balance
        let allLegal = true;
        let bStones = 0;
        let wStones = 0;
        for (let i = 0; i < n2; i++) {
            if (cells[i] === BLACK) bStones++;
            else if (cells[i] === WHITE) wStones++;
        }
        if (bStones < N || wStones < N) continue;

        for (let i = 0; i < n2; i++) {
            if (cells[i] !== EMPTY) {
                if (inspectChainFlat(cells, N, i).libs === 0) {
                    allLegal = false;
                    break;
                }
            }
        }
        if (!allLegal) continue;

        const tt = scoreTrompTaylorFlat(cells, N, komiHalfPts);
        if (Math.abs(tt.scoreHalfPts) > maxMarginHalfPts) continue;
        const viableCaps = blackCaptures + whiteCaptures;
        if (viableCaps > Math.max(12, n2 >> 2)) continue;

        endgames.push({
            N,
            cells,
            scoreHalfPts: tt.scoreHalfPts,
            blackArea: tt.blackArea,
            whiteArea: tt.whiteArea,
            blackCaptures,
            whiteCaptures,
            angleSlot: angSlot
        });
    }

    return endgames;
}

/**
 * Extracts 16-bit 4-state 3x3 neighborhood code around (r, c) from POV of `ownColor`:
 * 2 bits per neighbor in order [N, E, S, W, NE, SE, SW, NW]:
 *   0 = EMPTY, 1 = OWN, 2 = OPP, 3 = WALL (off-board)
 */
export function encode3x3Pattern16(cells, N, r, c, ownColor) {
    const oppColor = ownColor === BLACK ? WHITE : BLACK;
    let pat = 0;
    for (let k = 0; k < 8; k++) {
        const nr = r + NB8_DR[k];
        const nc = c + NB8_DC[k];
        let st = 3; // WALL
        if (nr >= 0 && nr < N && nc >= 0 && nc < N) {
            const v = cells[nr * N + nc];
            if (v === EMPTY) st = 0;
            else if (v === ownColor) st = 1;
            else if (v === oppColor) st = 2;
        }
        pat |= (st << (k * 2));
    }
    return pat & 0xFFFF;
}

/**
 * Packs a 12-point Manhattan-radius-2 diamond neighborhood into an unsigned 24-bit integer:
 *   bits  0..7 : [N, E, S, W]
 *   bits  8..15: [NE, SE, SW, NW]
 *   bits 16..23: [N2, E2, S2, W2]
 * Each slot uses 2 bits: 0 = EMPTY, 1 = OWN, 2 = OPP, 3 = WALL (off-board).
 */
export function packDiamond24JS(a0, a1, a2, a3, b0, b1, b2, b3, c0, c1, c2, c3) {
    return (
        a0 | (a1 << 2) | (a2 << 4) | (a3 << 6) |
        (b0 << 8) | (b1 << 10) | (b2 << 12) | (b3 << 14) |
        (c0 << 16) | (c1 << 18) | (c2 << 20) | (c3 << 22)
    ) >>> 0;
}

/**
 * Computes the exact D4-canonical 24-bit key (minimum across all 8 dihedral symmetries)
 * for a 12-point Manhattan-radius-2 diamond neighborhood. Bit-exact mirror of WGSL `canonical_diamond24`.
 */
export function canonicalDiamond24FromStates(n, e, s, w, ne, se, sw, nw, n2, e2, s2, w2) {
    let best = packDiamond24JS(n, e, s, w, ne, se, sw, nw, n2, e2, s2, w2);
    let v = packDiamond24JS(w, n, e, s, nw, ne, se, sw, w2, n2, e2, s2);
    if (v < best) best = v;
    v = packDiamond24JS(s, w, n, e, sw, nw, ne, se, s2, w2, n2, e2);
    if (v < best) best = v;
    v = packDiamond24JS(e, s, w, n, se, sw, nw, ne, e2, s2, w2, n2);
    if (v < best) best = v;
    v = packDiamond24JS(n, w, s, e, nw, sw, se, ne, n2, w2, s2, e2);
    if (v < best) best = v;
    v = packDiamond24JS(e, n, w, s, ne, nw, sw, se, e2, n2, w2, s2);
    if (v < best) best = v;
    v = packDiamond24JS(s, e, n, w, se, ne, nw, sw, s2, e2, n2, w2);
    if (v < best) best = v;
    v = packDiamond24JS(w, s, e, n, sw, se, ne, nw, w2, s2, e2, n2);
    if (v < best) best = v;
    return best >>> 0;
}

/**
 * Extracts the exact D4-canonical 24-bit 12-point diamond code around (r, c) from POV of `ownColor`.
 */
export function encodeCanonicalDiamond24(cells, N, r, c, ownColor) {
    const oppColor = ownColor === BLACK ? WHITE : BLACK;
    const at = (rr, cc) => {
        if (rr < 0 || rr >= N || cc < 0 || cc >= N) return 3;
        const v = cells[rr * N + cc];
        if (v === EMPTY) return 0;
        if (v === ownColor) return 1;
        if (v === oppColor) return 2;
        return 0;
    };
    const n = at(r - 1, c);
    const e = at(r, c + 1);
    const s = at(r + 1, c);
    const w = at(r, c - 1);
    const ne = at(r - 1, c + 1);
    const se = at(r + 1, c + 1);
    const sw = at(r + 1, c - 1);
    const nw = at(r - 1, c - 1);
    const n2 = at(r - 2, c);
    const e2 = at(r, c + 2);
    const s2 = at(r + 2, c);
    const w2 = at(r, c - 2);
    if ((n | e | s | w | ne | se | sw | nw | n2 | e2 | s2 | w2) === 0) return 0;
    return canonicalDiamond24FromStates(n, e, s, w, ne, se, sw, nw, n2, e2, s2, w2);
}

/**
 * Pure-integer collision-free 4-probe lookup in the 524,288-slot 12-point diamond hash table.
 * Bit-exact mirror of WGSL `lookup_diamond_bias`.
 */
export function lookupDiamondBiasJS(unifiedTable, canon24) {
    if (canon24 === 0 || !unifiedTable || unifiedTable.length < QCSP_UNIFIED_TABLE_WORDS) return 0;
    const h0 = (Math.imul(canon24, 2654435761) >>> 13) & QCSP_DIAMOND_MASK;
    for (let pr = 0; pr < 4; pr++) {
        const ent = unifiedTable[QCSP_DIAMOND_OFFSET + ((h0 + pr) & QCSP_DIAMOND_MASK)] >>> 0;
        if (ent === 0) break;
        if ((ent >>> 8) === canon24) {
            return (ent & 255) - 128;
        }
    }
    return 0;
}

/**
 * Ensures any QCSP shape table (legacy 65,536-word v1 or 786,432-word v2) is normalized
 * into a unified `Int32Array(QCSP_UNIFIED_TABLE_WORDS)` layout without losing data.
 */
export function ensureUnifiedQcspTable(table) {
    const out = new Int32Array(QCSP_UNIFIED_TABLE_WORDS);
    if (table && table.length > 0) {
        const n = Math.min(table.length, QCSP_UNIFIED_TABLE_WORDS);
        out.set(table.subarray(0, n), 0);
    }
    return out;
}

function isInnerTrueEyePattern16(pat16) {
    let orthOwnWall = 0;
    let diagOwnWall = 0;
    for (let k = 0; k < 4; k++) {
        const st = (pat16 >>> (k * 2)) & 3;
        if (st === 1 || st === 3) orthOwnWall++;
    }
    for (let k = 4; k < 8; k++) {
        const st = (pat16 >>> (k * 2)) & 3;
        if (st === 1 || st === 3) diagOwnWall++;
    }
    return orthOwnWall === 4 && diagOwnWall >= 3;
}

/**
 * Populates region 4 of a unified table with prioritized, collision-free `[canon24 << 8 | (bias + 128)]`
 * 12-point diamond entries (4-slot golden-hash linear probing).
 */
export function insertDiamondEntries(unifiedTable, entries, { preserveOrder = false } = {}) {
    unifiedTable.fill(0, QCSP_DIAMOND_OFFSET, QCSP_UNIFIED_TABLE_WORDS);
    const list = preserveOrder
        ? (Array.isArray(entries) ? entries : [...entries])
        : [...entries].sort((a, b) =>
            ((b.support ?? 0) - (a.support ?? 0)) ||
            (Math.abs(b.bias) - Math.abs(a.bias)) ||
            (a.key - b.key)
        );
    let inserted = 0;
    let dropped = 0;
    for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const key = item.key >>> 0;
        const bias = Math.max(-64, Math.min(64, item.bias | 0));
        if (key === 0 || bias === 0) continue;
        const packed = (((key & 0xFFFFFF) << 8) | ((bias + 128) & 255)) | 0;
        const h0 = (Math.imul(key, 2654435761) >>> 13) & QCSP_DIAMOND_MASK;
        let placed = false;
        for (let pr = 0; pr < 4; pr++) {
            const idx = QCSP_DIAMOND_OFFSET + ((h0 + pr) & QCSP_DIAMOND_MASK);
            const cur = unifiedTable[idx] >>> 0;
            if (cur === 0 || (cur >>> 8) === key) {
                if (cur === 0) inserted++;
                unifiedTable[idx] = packed;
                placed = true;
                break;
            }
        }
        if (!placed) dropped++;
    }
    return { inserted, dropped };
}

export function summarizeQcspTableStats(unifiedTable) {
    const t = unifiedTable || new Int32Array(0);
    let base3x3Active = 0;
    const baseLim = Math.min(t.length, QCSP_SHAPE_TABLE_SIZE);
    for (let i = 0; i < baseLim; i++) {
        if (t[i] !== 0) base3x3Active++;
    }
    let phase3x3Active = 0;
    if (t.length >= QCSP_DIAMOND_OFFSET) {
        for (let i = QCSP_PHASE_TABLE_OFFSET; i < QCSP_DIAMOND_OFFSET; i++) {
            if (t[i] !== 0) phase3x3Active++;
        }
    }
    let diamond12Active = 0;
    if (t.length >= QCSP_UNIFIED_TABLE_WORDS) {
        for (let i = QCSP_DIAMOND_OFFSET; i < QCSP_UNIFIED_TABLE_WORDS; i++) {
            if (t[i] !== 0) diamond12Active++;
        }
    }
    const isHighCapacity = phase3x3Active > 0 || diamond12Active > 0;
    const totalWeights = isHighCapacity ? QCSP_UNIFIED_TABLE_WORDS : QCSP_SHAPE_TABLE_SIZE;
    const nonZeroWeights = base3x3Active + phase3x3Active + diamond12Active;
    const sparsityPct = +(((totalWeights - nonZeroWeights) * 100) / Math.max(1, totalWeights)).toFixed(1);
    return {
        isHighCapacity,
        totalWeights,
        nonZeroWeights,
        sparsityPct,
        base3x3Active,
        phase3x3Active,
        diamond12Active,
        diamondCapacity: QCSP_DIAMOND_TABLE_SIZE
    };
}

/**
 * Compiles a high-capacity D4-invariant pure-integer unified QCSP Shape & Exclusion Table
 * (`Int32Array(786432)` = 65,536 base 3x3 + 3x65,536 phase 3x3 + 524,288 exact-key 12-point diamond slots)
 * directly from synthetic Golden-Angle 50/50 endgames via zero-backprop relational frequency induction.
 */
export function imprintGoldenAngleShapeTable(endgames, {
    priorStrength = 6,
    imprintDiamonds = false,
    diamondPriorStrength = 10,
    minDiamondObs = 4
} = {}) {
    const ownHits = new Int32Array(QCSP_SHAPE_TABLE_SIZE);
    const emptyHits = new Int32Array(QCSP_SHAPE_TABLE_SIZE);
    const diaOwn = imprintDiamonds ? new Map() : null;
    const diaEmp = imprintDiamonds ? new Map() : null;

    for (let g = 0; g < endgames.length; g++) {
        const eg = endgames[g];
        const N = eg.N;
        const cells = eg.cells;
        for (let r = 0; r < N; r++) {
            for (let c = 0; c < N; c++) {
                const v = cells[r * N + c];
                if (v === BLACK) {
                    const pB = encode3x3Pattern16(cells, N, r, c, BLACK);
                    ownHits[pB]++;
                    if (diaOwn) {
                        const dB = encodeCanonicalDiamond24(cells, N, r, c, BLACK);
                        if (dB !== 0) diaOwn.set(dB, (diaOwn.get(dB) || 0) + 1);
                    }
                } else if (v === WHITE) {
                    const pW = encode3x3Pattern16(cells, N, r, c, WHITE);
                    ownHits[pW]++;
                    if (diaOwn) {
                        const dW = encodeCanonicalDiamond24(cells, N, r, c, WHITE);
                        if (dW !== 0) diaOwn.set(dW, (diaOwn.get(dW) || 0) + 1);
                    }
                } else {
                    const pB = encode3x3Pattern16(cells, N, r, c, BLACK);
                    const pW = encode3x3Pattern16(cells, N, r, c, WHITE);
                    emptyHits[pB]++;
                    emptyHits[pW]++;
                    if (diaEmp) {
                        const dB = encodeCanonicalDiamond24(cells, N, r, c, BLACK);
                        if (dB !== 0) diaEmp.set(dB, (diaEmp.get(dB) || 0) + 1);
                        const dW = encodeCanonicalDiamond24(cells, N, r, c, WHITE);
                        if (dW !== 0) diaEmp.set(dW, (diaEmp.get(dW) || 0) + 1);
                    }
                }
            }
        }
    }

    // Symmetrize base 3x3 across all 8 D4 dihedral symmetries and compute pure-integer Golden ray bias
    const table = new Int32Array(QCSP_UNIFIED_TABLE_WORDS);
    const slots = new Uint8Array(8);
    for (let pat = 0; pat < QCSP_SHAPE_TABLE_SIZE; pat++) {
        for (let k = 0; k < 8; k++) slots[k] = (pat >> (k * 2)) & 3;
        let sumOwn = 0;
        let sumEmp = 0;
        for (let sym = 0; sym < 8; sym++) {
            const perm = D4_NB8_PERMS[sym];
            let p2 = 0;
            for (let k = 0; k < 8; k++) p2 |= (slots[perm[k]] << (k * 2));
            sumOwn += ownHits[p2];
            sumEmp += emptyHits[p2];
        }
        const total = sumOwn + sumEmp;
        if (total === 0) {
            table[pat] = 0;
            continue;
        }
        const diff = sumOwn - sumEmp;
        const denom = total + priorStrength * 8;
        let bias = Math.trunc((diff * 64) / denom);
        let orthOwnWall = 0;
        let diagOwnWall = 0;
        let orthOpp = 0;
        for (let k = 0; k < 4; k++) {
            if (slots[k] === 1 || slots[k] === 3) orthOwnWall++;
            else if (slots[k] === 2) orthOpp++;
        }
        for (let k = 4; k < 8; k++) {
            if (slots[k] === 1 || slots[k] === 3) diagOwnWall++;
        }
        if (orthOwnWall === 4 && diagOwnWall >= 3) {
            bias = Math.min(bias, -48);
        } else if (orthOpp > 0 && orthOwnWall > 0 && bias < 0) {
            bias = Math.trunc(bias / 2);
        }
        table[pat] = Math.max(-64, Math.min(64, bias)) | 0;
    }

    // Imprint collision-free D4-canonical 12-point diamond table (already canonicalized across all 8 symmetries)
    if (diaOwn && diaEmp) {
        const allKeys = new Set(diaOwn.keys());
        for (const k of diaEmp.keys()) allKeys.add(k);
        const diaEntries = [];
        const dDenomPrior = Math.max(4, diamondPriorStrength | 0) * 4;
        const minObs = Math.max(2, minDiamondObs | 0);
        for (const key of allKeys) {
            const sOwn = diaOwn.get(key) || 0;
            const sEmp = diaEmp.get(key) || 0;
            const total = sOwn + sEmp;
            if (total < minObs) continue;
            let bias = Math.trunc(((sOwn - sEmp) * 64) / (total + dDenomPrior));
            const inner16 = key & 0xFFFF;
            if (isInnerTrueEyePattern16(inner16)) {
                bias = Math.min(bias, -48);
            } else {
                // Keep active contact frontiers positive-friendly
                let orthOwnWall = 0;
                let orthOpp = 0;
                for (let k = 0; k < 4; k++) {
                    const st = (inner16 >>> (k * 2)) & 3;
                    if (st === 1 || st === 3) orthOwnWall++;
                    else if (st === 2) orthOpp++;
                }
                if (orthOpp > 0 && orthOwnWall > 0 && bias < 0) {
                    bias = Math.trunc(bias / 2);
                }
            }
            bias = Math.max(-64, Math.min(64, bias)) | 0;
            if (bias !== 0) {
                diaEntries.push({ key, bias, support: total });
            }
        }
        insertDiamondEntries(table, diaEntries);
    }

    return table;
}

/**
 * Pure-Integer High-Capacity D4-Symmetrized Self-Play Contrastive Imprinter for QCSP:
 * Jointly refines all three learned memory tiers from live QCSP MCTS self-play records:
 *   1. Base 3x3 D4 shape table (`65,536` slots) via winner-vs-loser, MCTS Top-K, and endgame survival.
 *   2. Phase-conditioned 3x3 residual tables (Opening / Midgame / Endgame: `3 x 65,536 = 196,608` slots)
 *      measuring genuine phase-specific shifts relative to the base 3x3 table.
 *   3. Exact-key D4-canonical 12-point diamond (`5x5` radius-2) hash table (`524,288` slots, `2.0 MB`),
 *      monotonically preserving previously learned patterns across sliding replay windows.
 */
export function trainQcspShapeTableFromGames(baseShapeTable, records, {
    winWeight = 3,
    lossWeight = 2,
    mctsContrastWeight = 2,
    endgameWeight = 2,
    priorStrength = 16,
    blendNum = 4,
    newPatternNum = 8,
    maxDelta = 24,
    sampleStride = 1,
    trainPhaseTables = true,
    trainDiamondTable = true,
    minDiamondObs = 24
} = {}) {
    const t0 = performance.now();
    const baseUnified = ensureUnifiedQcspTable(baseShapeTable);
    const posAcc = new Int32Array(QCSP_SHAPE_TABLE_SIZE);
    const negAcc = new Int32Array(QCSP_SHAPE_TABLE_SIZE);
    const posPhase = trainPhaseTables
        ? [new Int32Array(QCSP_SHAPE_TABLE_SIZE), new Int32Array(QCSP_SHAPE_TABLE_SIZE), new Int32Array(QCSP_SHAPE_TABLE_SIZE)]
        : null;
    const negPhase = trainPhaseTables
        ? [new Int32Array(QCSP_SHAPE_TABLE_SIZE), new Int32Array(QCSP_SHAPE_TABLE_SIZE), new Int32Array(QCSP_SHAPE_TABLE_SIZE)]
        : null;
    const diaPos = trainDiamondTable ? new Map() : null;
    const diaNeg = trainDiamondTable ? new Map() : null;

    let gamesUsed = 0;
    let pliesUsed = 0;
    const stride = Math.max(1, sampleStride | 0);
    const wWin = Math.max(1, winWeight | 0);
    const wLoss = Math.max(1, lossWeight | 0);
    const wMcts = Math.max(0, mctsContrastWeight | 0);
    const wEnd = Math.max(0, endgameWeight | 0);

    for (let gi = 0; gi < records.length; gi++) {
        const rec = records[gi];
        if (!rec || !Array.isArray(rec.moves) || rec.moves.length === 0) continue;
        const N = rec.N | 0;
        const n2 = N * N;
        const komi = rec.komiHalfPts ?? defaultKomiHalfPts(N);
        const board = new GoBoardNxN(N, komi);
        const history = new Set([board.hash]);
        const limit = Math.min(rec.activePlies ?? rec.moves.length, rec.moves.length);
        gamesUsed++;

        for (let ply = 0; ply < limit; ply++) {
            const mv = rec.moves[ply];
            if ((ply % stride) === 0 && mv >= 0 && mv < n2 && board.cells[mv] === EMPTY) {
                const toPlay = board.toPlay;
                const sideWon = (toPlay === BLACK) ? Boolean(rec.blackWins) : !Boolean(rec.blackWins);
                const pt = rec.policyTargets?.[ply] || rec.policyTargets?.[String(ply)] || null;

                // Exact board phase matching WGSL qcsp_board_prep
                let emptyCnt = 0;
                for (let ci = 0; ci < n2; ci++) if (board.cells[ci] === EMPTY) emptyCnt++;
                const phaseIdx = (emptyCnt * 3 > n2 * 2) ? 0 : ((emptyCnt * 3 < n2) ? 2 : 1);

                let topMove = mv;
                let topW = 16;
                const runners = [];
                if (pt && Array.isArray(pt.m) && Array.isArray(pt.w) && pt.m.length > 0) {
                    const m0 = pt.m[0] | 0;
                    if (m0 >= 0 && m0 < n2 && board.cells[m0] === EMPTY) {
                        topMove = m0;
                        topW = Math.max(1, pt.w[0] | 0);
                    }
                    for (let k = 1; k < pt.m.length; k++) {
                        const mk = pt.m[k] | 0;
                        const wk = Math.max(1, pt.w[k] | 0);
                        if (mk >= 0 && mk < n2 && mk !== topMove && board.cells[mk] === EMPTY) {
                            runners.push({ m: mk, w: wk });
                        }
                    }
                }

                const topR = (topMove / N) | 0;
                const topC = topMove % N;
                const topPat = encode3x3Pattern16(board.cells, N, topR, topC, toPlay);
                if (topPat !== 0) {
                    const deltaW = sideWon ? (topW * wWin) : (topW * wLoss);
                    if (sideWon) {
                        posAcc[topPat] += deltaW;
                        if (posPhase) posPhase[phaseIdx][topPat] += deltaW;
                    } else {
                        negAcc[topPat] += deltaW;
                        if (negPhase) negPhase[phaseIdx][topPat] += deltaW;
                    }

                    if (wMcts > 0 && runners.length > 0) {
                        for (let k = 0; k < runners.length; k++) {
                            const rObj = runners[k];
                            const rPat = encode3x3Pattern16(board.cells, N, (rObj.m / N) | 0, rObj.m % N, toPlay);
                            if (rPat !== 0 && rPat !== topPat && topW > rObj.w) {
                                const gap = (topW - rObj.w) * wMcts;
                                posAcc[topPat] += gap;
                                negAcc[rPat] += gap;
                                if (posPhase) {
                                    posPhase[phaseIdx][topPat] += gap;
                                    negPhase[phaseIdx][rPat] += gap;
                                }
                            }
                        }
                    }
                    pliesUsed++;
                }

                // D4-canonical 12-point diamond contrast (also captures 3rd/4th-line and knight-move shapes)
                if (diaPos && diaNeg) {
                    const topDia = encodeCanonicalDiamond24(board.cells, N, topR, topC, toPlay);
                    if (topDia !== 0) {
                        if (sideWon) {
                            diaPos.set(topDia, (diaPos.get(topDia) || 0) + topW * wWin);
                        } else {
                            diaNeg.set(topDia, (diaNeg.get(topDia) || 0) + topW * wLoss);
                        }
                        if (wMcts > 0 && runners.length > 0) {
                            for (let k = 0; k < runners.length; k++) {
                                const rObj = runners[k];
                                const rDia = encodeCanonicalDiamond24(board.cells, N, (rObj.m / N) | 0, rObj.m % N, toPlay);
                                if (rDia !== 0 && rDia !== topDia && topW > rObj.w) {
                                    const gap = (topW - rObj.w) * wMcts;
                                    diaPos.set(topDia, (diaPos.get(topDia) || 0) + gap);
                                    diaNeg.set(rDia, (diaNeg.get(rDia) || 0) + gap);
                                }
                            }
                        }
                    }
                }
            }

            const undo = board.playMove(mv, history);
            if (!undo) break;
        }

        // Play out remaining finish moves to capture real finished-game living shapes
        for (let ply = limit; ply < rec.moves.length; ply++) {
            const undo = board.playMove(rec.moves[ply], history);
            if (!undo) break;
        }

        if (wEnd > 0) {
            const winCol = rec.blackWins ? BLACK : WHITE;
            for (let r = 0; r < N; r++) {
                for (let c = 0; c < N; c++) {
                    const v = board.cells[r * N + c];
                    if (v === winCol) {
                        const p = encode3x3Pattern16(board.cells, N, r, c, winCol);
                        if (p !== 0) {
                            posAcc[p] += 8 * wEnd;
                            if (posPhase) posPhase[2][p] += 8 * wEnd;
                        }
                        if (diaPos) {
                            const d = encodeCanonicalDiamond24(board.cells, N, r, c, winCol);
                            if (d !== 0) diaPos.set(d, (diaPos.get(d) || 0) + 8 * wEnd);
                        }
                    } else if (v === EMPTY) {
                        const p = encode3x3Pattern16(board.cells, N, r, c, winCol);
                        if (p !== 0) {
                            negAcc[p] += 4 * wEnd;
                            if (negPhase) negPhase[2][p] += 4 * wEnd;
                        }
                        if (diaNeg) {
                            const d = encodeCanonicalDiamond24(board.cells, N, r, c, winCol);
                            if (d !== 0) diaNeg.set(d, (diaNeg.get(d) || 0) + 4 * wEnd);
                        }
                    }
                }
            }
        }
    }

    // 1. Symmetrize & blend Base 3x3 + Phase-Conditioned 3x3 Residual Tables
    const out = new Int32Array(QCSP_UNIFIED_TABLE_WORDS);
    const slots = new Uint8Array(8);
    const bNum = Math.max(1, Math.min(12, blendNum | 0));
    const nNum = Math.max(1, Math.min(12, newPatternNum | 0));
    const priorDen = Math.max(4, priorStrength | 0) * 64;
    const phasePriorDen = priorDen * 2;
    const capDelta = Math.max(4, Math.min(48, maxDelta | 0));

    let observedPatterns = 0;
    let updatedPatterns = 0;
    let newPatterns = 0;
    let base3x3Active = 0;
    let phase3x3Active = 0;

    for (let pat = 0; pat < QCSP_SHAPE_TABLE_SIZE; pat++) {
        const baseVal = baseUnified[pat] | 0;
        for (let k = 0; k < 8; k++) slots[k] = (pat >> (k * 2)) & 3;

        let sumPos = 0;
        let sumNeg = 0;
        let phPos0 = 0, phNeg0 = 0;
        let phPos1 = 0, phNeg1 = 0;
        let phPos2 = 0, phNeg2 = 0;

        for (let sym = 0; sym < 8; sym++) {
            const perm = D4_NB8_PERMS[sym];
            let p2 = 0;
            for (let k = 0; k < 8; k++) p2 |= (slots[perm[k]] << (k * 2));
            sumPos += posAcc[p2];
            sumNeg += negAcc[p2];
            if (posPhase && negPhase) {
                phPos0 += posPhase[0][p2]; phNeg0 += negPhase[0][p2];
                phPos1 += posPhase[1][p2]; phNeg1 += negPhase[1][p2];
                phPos2 += posPhase[2][p2]; phNeg2 += negPhase[2][p2];
            }
        }

        const totalObs = sumPos + sumNeg;
        let bias = baseVal;
        let empBase = baseVal;
        if (totalObs > 0) {
            observedPatterns++;
            empBase = Math.trunc(((sumPos - sumNeg) * 64) / (totalObs + priorDen));
            if (baseVal === 0) {
                bias = Math.trunc((empBase * nNum) / 16);
                if (bias !== 0) newPatterns++;
            } else {
                const blended = Math.trunc((baseVal * (16 - bNum) + empBase * bNum) / 16);
                const delta = Math.max(-capDelta, Math.min(capDelta, blended - baseVal));
                bias = baseVal + delta;
            }
            if (bias !== baseVal) updatedPatterns++;
        }

        const isTrueEye = isInnerTrueEyePattern16(pat);
        if (isTrueEye) {
            bias = Math.min(bias, -48);
        }

        const clamped = Math.max(-64, Math.min(64, bias)) | 0;
        out[pat] = clamped;
        if (clamped !== 0) base3x3Active++;

        // Phase-conditioned 3x3 residual updates (Opening / Midgame / Endgame)
        if (posPhase && negPhase) {
            const phPairs = [[phPos0, phNeg0], [phPos1, phNeg1], [phPos2, phNeg2]];
            for (let ph = 0; ph < QCSP_PHASE_COUNT; ph++) {
                const idx = QCSP_PHASE_TABLE_OFFSET + ph * QCSP_SHAPE_TABLE_SIZE + pat;
                const prevRes = baseUnified[idx] | 0;
                const pSum = phPairs[ph][0];
                const nSum = phPairs[ph][1];
                const phObs = pSum + nSum;
                let res = prevRes;
                if (phObs > 0 && !isTrueEye) {
                    const phEmp = Math.trunc(((pSum - nSum) * 64) / (phObs + phasePriorDen));
                    const targetRes = Math.max(-48, Math.min(48, phEmp - clamped));
                    if (prevRes === 0) {
                        res = Math.trunc((targetRes * nNum) / 16);
                    } else {
                        const blendedR = Math.trunc((prevRes * (16 - bNum) + targetRes * bNum) / 16);
                        const dR = Math.max(-capDelta, Math.min(capDelta, blendedR - prevRes));
                        res = prevRes + dR;
                    }
                } else if (isTrueEye) {
                    res = 0;
                }
                const cRes = Math.max(-48, Math.min(48, res)) | 0;
                out[idx] = cRes;
                if (cRes !== 0) phase3x3Active++;
            }
        } else {
            for (let ph = 0; ph < QCSP_PHASE_COUNT; ph++) {
                const idx = QCSP_PHASE_TABLE_OFFSET + ph * QCSP_SHAPE_TABLE_SIZE + pat;
                const v = baseUnified[idx] | 0;
                out[idx] = v;
                if (v !== 0) phase3x3Active++;
            }
        }
    }

    // 2. Monotonic D4-Canonical 12-Point Diamond Table Update (preserves unvisited historical shapes)
    let diamondObserved = 0;
    let diamondNew = 0;
    let diamond12Active = 0;
    if (diaPos && diaNeg) {
        const mergedDiamonds = new Map();
        // Carry forward all previously learned 12-point diamond shapes from baseUnified
        for (let s = 0; s < QCSP_DIAMOND_TABLE_SIZE; s++) {
            const ent = baseUnified[QCSP_DIAMOND_OFFSET + s] >>> 0;
            if (ent !== 0) {
                const key = ent >>> 8;
                const prevBias = (ent & 255) - 128;
                if (key !== 0 && prevBias !== 0) {
                    mergedDiamonds.set(key, { key, bias: prevBias, support: Math.abs(prevBias) * 4 });
                }
            }
        }

        const obsKeys = new Set(diaPos.keys());
        for (const k of diaNeg.keys()) obsKeys.add(k);
        const diaPriorDen = Math.max(4, priorStrength | 0) * 12;
        const minObs = Math.max(8, minDiamondObs | 0);

        for (const key of obsKeys) {
            const pSum = diaPos.get(key) || 0;
            const nSum = diaNeg.get(key) || 0;
            const totalObs = pSum + nSum;
            if (totalObs < minObs) continue;
            diamondObserved++;

            const existing = mergedDiamonds.get(key);
            const inner16 = key & 0xFFFF;
            if (isInnerTrueEyePattern16(inner16)) {
                if (existing) mergedDiamonds.delete(key);
                continue;
            }
            const innerBase = out[inner16] | 0;
            const prevBias = existing ? existing.bias : 0;
            const empBias = Math.trunc(((pSum - nSum) * 64) / (totalObs + diaPriorDen));
            const targetRes = Math.max(-48, Math.min(48, empBias - innerBase));
            let bias;
            if (prevBias === 0) {
                bias = Math.trunc((targetRes * nNum) / 16);
                if (bias !== 0) diamondNew++;
            } else {
                const blended = Math.trunc((prevBias * (16 - bNum) + targetRes * bNum) / 16);
                const d = Math.max(-capDelta, Math.min(capDelta, blended - prevBias));
                bias = prevBias + d;
            }
            bias = Math.max(-48, Math.min(48, bias)) | 0;
            if (bias !== 0) {
                mergedDiamonds.set(key, { key, bias, support: totalObs + (existing ? existing.support : 0) });
            } else if (existing) {
                mergedDiamonds.delete(key);
            }
        }

        const ins = insertDiamondEntries(out, mergedDiamonds.values());
        diamond12Active = ins.inserted;
    } else {
        out.set(baseUnified.subarray(QCSP_DIAMOND_OFFSET, QCSP_UNIFIED_TABLE_WORDS), QCSP_DIAMOND_OFFSET);
        for (let i = QCSP_DIAMOND_OFFSET; i < QCSP_UNIFIED_TABLE_WORDS; i++) {
            if (out[i] !== 0) diamond12Active++;
        }
    }

    const totalActivePatterns = base3x3Active + phase3x3Active + diamond12Active;
    return {
        shapeTable: out,
        stats: {
            gamesUsed,
            pliesUsed,
            observedPatterns,
            updatedPatterns,
            newPatterns,
            diamondObserved,
            diamondNew,
            base3x3Active,
            phase3x3Active,
            diamond12Active,
            totalActivePatterns,
            trainMs: +(performance.now() - t0).toFixed(1)
        }
    };
}

// ---------------------------------------------------------------------------
// 2. Shared Pure-Integer 5x5 Bitboard QCSP Physics (WGSL + Bit-Exact JS Mirror)
// ---------------------------------------------------------------------------

const WGSL_TILED_QCSP = /* wgsl */ `
struct QcspParams {
    batch_size: u32,
    board_n: u32,
    num_cells: u32,
    komi_hp: i32,
    swing_weight: i32,
    shape_weight: i32,
    pos_weight: i32,
    chain_weight: i32,
    corner_weight: i32,
    overplay_weight: i32,
    val_knee_scale: i32,
    diamond_weight: i32,
    phase_weight: i32,
    _pad0: u32,
    _pad1: u32,
    _pad2: u32,
};

@group(0) @binding(0) var<uniform> P: QcspParams;
@group(0) @binding(1) var<storage, read> board_buf: array<u32>;
@group(0) @binding(2) var<storage, read> shape_tbl: array<i32>;
@group(0) @binding(3) var<storage, read_write> prep_buf: array<i32>;
@group(0) @binding(4) var<storage, read_write> tile_buf: array<i32>;
@group(0) @binding(5) var<storage, read_write> out_buf: array<i32>;

const BOARD_HEADER: u32 = 4u;
const BOARD_STRIDE: u32 = 365u;
const PREP_CELL_WORDS: u32 = 4u; // [meta_packed, libs_size_packed, inf2, packed_shapes(base|phase|diamond)]
const PREP_HEADER: u32 = 4u;     // [bouzy_hp, empty_cnt, stone_cnt, prev_move]
const PREP_STRIDE: u32 = 1448u;  // 4 + 361 * 4
const TILE_CELL_WORDS: u32 = 4u; // [swing_hp, v_play, v_opp, center_own]
const TILE_STRIDE: u32 = 1444u;  // 361 * 4

const QCSP_SHAPE_SIZE: u32 = 65536u;
const QCSP_DIAMOND_OFF: u32 = 262144u; // 4 * 65536 (base + 3 phase 3x3 tables)
const QCSP_DIAMOND_MASK: u32 = 524287u; // 2^19 - 1 (524,288 collision-free slots)

const MASK25: u32     = 0x1FFFFFFu;
const NOT_COL0: u32   = 0x1EF7BDEu;
const NOT_COL4: u32   = 0x0F7BDEFu;
const CORE_3X3: u32   = 0x00739C0u;
const RING_OUTER: u32 = 0x1F8C63Fu;
const CENTER_BIT: u32 = 4096u; // 1u << 12u

fn pack_diamond24(
    a0: u32, a1: u32, a2: u32, a3: u32,
    b0: u32, b1: u32, b2: u32, b3: u32,
    c0: u32, c1: u32, c2: u32, c3: u32
) -> u32 {
    return a0 | (a1 << 2u) | (a2 << 4u) | (a3 << 6u)
         | (b0 << 8u) | (b1 << 10u) | (b2 << 12u) | (b3 << 14u)
         | (c0 << 16u) | (c1 << 18u) | (c2 << 20u) | (c3 << 22u);
}

fn canonical_diamond24(
    n: u32, e: u32, s: u32, w: u32,
    ne: u32, se: u32, sw: u32, nw: u32,
    n2: u32, e2: u32, s2: u32, w2: u32
) -> u32 {
    var best = pack_diamond24(n, e, s, w, ne, se, sw, nw, n2, e2, s2, w2);
    best = min(best, pack_diamond24(w, n, e, s, nw, ne, se, sw, w2, n2, e2, s2));
    best = min(best, pack_diamond24(s, w, n, e, sw, nw, ne, se, s2, w2, n2, e2));
    best = min(best, pack_diamond24(e, s, w, n, se, sw, nw, ne, e2, s2, w2, n2));
    best = min(best, pack_diamond24(n, w, s, e, nw, sw, se, ne, n2, w2, s2, e2));
    best = min(best, pack_diamond24(e, n, w, s, ne, nw, sw, se, e2, n2, w2, s2));
    best = min(best, pack_diamond24(s, e, n, w, se, ne, nw, sw, s2, e2, n2, w2));
    best = min(best, pack_diamond24(w, s, e, n, sw, se, ne, nw, w2, s2, e2, n2));
    return best;
}

fn lookup_diamond_bias(canon24: u32) -> i32 {
    if (canon24 == 0u) { return 0; }
    let h0: u32 = ((canon24 * 2654435761u) >> 13u) & QCSP_DIAMOND_MASK;
    for (var pr: u32 = 0u; pr < 4u; pr++) {
        let ent = bitcast<u32>(shape_tbl[QCSP_DIAMOND_OFF + ((h0 + pr) & QCSP_DIAMOND_MASK)]);
        if (ent == 0u) { break; }
        if ((ent >> 8u) == canon24) {
            return i32(ent & 255u) - 128;
        }
    }
    return 0;
}

struct MoveRes5 {
    own: u32,
    opp: u32,
    cap: i32,
    ko_bit: u32,
    legal: u32,
};

fn dilate5(m: u32) -> u32 {
    return (((m & NOT_COL4) << 1u) | ((m & NOT_COL0) >> 1u) | (m << 5u) | (m >> 5u)) & MASK25;
}

fn diag5(m: u32) -> u32 {
    return (((m & NOT_COL0) >> 6u) | ((m & NOT_COL4) >> 4u) | ((m & NOT_COL0) << 4u) | ((m & NOT_COL4) << 6u)) & MASK25;
}

fn flood5(seed: u32, color_bb: u32) -> u32 {
    var g = seed & color_bb;
    if (g == 0u) { return 0u; }
    for (var it: u32 = 0u; it < 12u; it++) {
        let nxt = g | (dilate5(g) & color_bb);
        if (nxt == g) { break; }
        g = nxt;
    }
    return g;
}

fn chain_eff_libs5(g: u32, empty_bb: u32, anchor_bb: u32, ext1_bb: u32) -> u32 {
    let internal = countOneBits(dilate5(g) & empty_bb);
    if ((g & anchor_bb) != 0u) { return internal + 2u; }
    if ((g & ext1_bb) != 0u) { return internal + 1u; }
    return internal;
}

fn play5(
    pos: u32,
    own_in: u32,
    opp_in: u32,
    wall: u32,
    a_own: u32,
    a_opp: u32,
    e1_own: u32,
    e1_opp: u32,
    big_opp: u32,
    ko_bit: u32
) -> MoveRes5 {
    var res: MoveRes5;
    res.own = own_in;
    res.opp = opp_in;
    res.cap = 0;
    res.ko_bit = 0u;
    res.legal = 0u;

    if (pos >= 25u) {
        res.legal = 1u;
        return res;
    }
    let bit = 1u << pos;
    if (((own_in | opp_in | wall) & bit) != 0u) { return res; }
    if ((ko_bit & bit) != 0u) { return res; }

    let own1 = own_in | bit;
    var opp1 = opp_in;
    let empty_pre = MASK25 & ~(own1 | opp1 | wall);
    var cap_stones: i32 = 0;
    var cap_mask: u32 = 0u;

    // Check orthogonal enemy neighbors for capture
    var adj_opp = dilate5(bit) & opp1;
    while (adj_opp != 0u) {
        let nb_idx = countTrailingZeros(adj_opp);
        let g = flood5(1u << nb_idx, opp1);
        adj_opp &= ~g;
        let elibs = chain_eff_libs5(g, empty_pre, a_opp, e1_opp);
        if (elibs == 0u) {
            opp1 &= ~g;
            cap_mask |= g;
            let cnt = i32(countOneBits(g));
            let ext_bonus = select(0, 3, (g & big_opp) != 0u);
            cap_stones += cnt + ext_bonus;
        }
    }

    let empty_post = MASK25 & ~(own1 | opp1 | wall);
    let self_g = flood5(bit, own1);
    let self_libs = chain_eff_libs5(self_g, empty_post, a_own, e1_own);
    if (self_libs == 0u) {
        return res; // Illegal suicide
    }

    // Simple Ko detection: single captured stone + single placed stone in 1-lib atari
    var next_ko: u32 = 0u;
    if (countOneBits(cap_mask) == 1u && countOneBits(self_g) == 1u && self_libs == 1u) {
        next_ko = cap_mask;
    }

    res.own = own1;
    res.opp = opp1;
    res.cap = cap_stones;
    res.ko_bit = next_ko;
    res.legal = 1u;
    return res;
}

// Fast exact 5x5 bitboard evaluation from Root-OWN perspective (in local half-points).
// Empty regions touching open_mask (non-wall outer rim of the 5x5 tile) are open board and
// score strictly local 1-hop control (+1/-1), while truly enclosed eyes/corners score exact area (+2/-2).
fn eval5(
    own: u32,
    opp: u32,
    wall: u32,
    open_mask: u32,
    a_own: u32,
    a_opp: u32,
    e1_own: u32,
    e1_opp: u32,
    big_own: u32,
    big_opp: u32,
    cap_diff: i32
) -> i32 {
    let empty = MASK25 & ~(own | opp | wall);
    var leak = empty & open_mask;
    if (leak != 0u) {
        for (var it: u32 = 0u; it < 6u; it++) {
            let nl = leak | (dilate5(leak) & empty);
            if (nl == leak) { break; }
            leak = nl;
        }
    }
    let enclosed = empty & ~leak;

    // Exact Tromp-Taylor area flood-fill strictly on enclosed regions (eyes, corner pockets, full 5x5 boards)
    var r_own = own;
    var r_opp = opp;
    if (enclosed != 0u) {
        for (var it: u32 = 0u; it < 6u; it++) {
            let no = r_own | (dilate5(r_own) & enclosed);
            let np = r_opp | (dilate5(r_opp) & enclosed);
            if (no == r_own && np == r_opp) { break; }
            r_own = no;
            r_opp = np;
        }
    }
    let own_terr = (r_own & enclosed) & ~r_opp;
    let opp_terr = (r_opp & enclosed) & ~r_own;

    // Strictly local 1-hop control on open un-enclosed intersections (+1 / -1 half-point)
    let open_emp = empty & leak;
    let own_adj = dilate5(own) & open_emp;
    let opp_adj = dilate5(opp) & open_emp;
    let own_ctrl = i32(countOneBits(own_adj & ~opp_adj));
    let opp_ctrl = i32(countOneBits(opp_adj & ~own_adj));

    let own_area = i32(countOneBits(own | own_terr));
    let opp_area = i32(countOneBits(opp | opp_terr));
    let ctrl_diff = own_ctrl - opp_ctrl;
    let ctrl_half = select(ctrl_diff >> 1u, -((-ctrl_diff) >> 1u), ctrl_diff < 0);
    var score: i32 = 2 * (own_area - opp_area) + ctrl_half + 4 * cap_diff;

    // Liberty pressure / hanging atari awareness on un-anchored chains
    var rem_o = own & ~a_own;
    while (rem_o != 0u) {
        let idx = countTrailingZeros(rem_o);
        let g = flood5(1u << idx, own);
        rem_o &= ~g;
        if ((g & a_own) != 0u) { continue; }
        let el = chain_eff_libs5(g, empty, a_own, e1_own);
        let sz = i32(countOneBits(g)) + select(0, 2, (g & big_own) != 0u);
        if (el == 1u) { score -= select(sz * 2, 1, (g & e1_own) != 0u); }
        else if (el >= 3u) { score += 1; }
    }
    var rem_p = opp & ~a_opp;
    while (rem_p != 0u) {
        let idx = countTrailingZeros(rem_p);
        let g = flood5(1u << idx, opp);
        rem_p &= ~g;
        if ((g & a_opp) != 0u) { continue; }
        let el = chain_eff_libs5(g, empty, a_opp, e1_opp);
        let sz = i32(countOneBits(g)) + select(0, 2, (g & big_opp) != 0u);
        if (el == 1u) { score += select(sz * 2, 1, (g & e1_opp) != 0u); }
        else if (el >= 3u) { score -= 1; }
    }

    // Center control tie-breaker (weights the 3x3 focal core around move m)
    let core_o = i32(countOneBits((own | own_terr) & CORE_3X3));
    let core_p = i32(countOneBits((opp | opp_terr) & CORE_3X3));
    score += (core_o - core_p);
    return score;
}

// Golden State-Word (F_2 ray) Top-4 Move Selector inside a 5x5 bitboard (packed 5 bits/move in u32)
// Returns packed u32: bits [0..4]=m0, [5..9]=m1, [10..14]=m2, [15..19]=m3, [20..23]=count (0..4)
fn pick_top4_moves5(
    mover: u32,
    enemy: u32,
    wall: u32,
    a_m: u32,
    a_e: u32,
    e1_m: u32,
    e1_e: u32,
    ko_bit: u32,
    focus_mask: u32
) -> u32 {
    let empty = MASK25 & ~(mover | enemy | wall | ko_bit);
    // Restrict search candidates to empty cells adjacent to stones or inside focus mask
    var cand_mask = empty & (dilate5(mover | enemy) | diag5(mover | enemy) | focus_mask);
    if (cand_mask == 0u) { return 0u; }

    // Precompute enemy atari/2-lib liberties and mover atari liberties via fast chain scans
    var cap_pts: u32 = 0u;
    var atari_pts: u32 = 0u;
    var rem_e = enemy & ~a_e;
    while (rem_e != 0u) {
        let idx = countTrailingZeros(rem_e);
        let g = flood5(1u << idx, enemy);
        rem_e &= ~g;
        if ((g & a_e) != 0u) { continue; }
        let lm = dilate5(g) & empty;
        let el = countOneBits(lm) + select(0u, 1u, (g & e1_e) != 0u);
        if (el == 1u) { cap_pts |= lm; }
        else if (el == 2u) { atari_pts |= lm; }
    }
    var save_pts: u32 = 0u;
    var rem_m = mover & ~a_m;
    while (rem_m != 0u) {
        let idx = countTrailingZeros(rem_m);
        let g = flood5(1u << idx, mover);
        rem_m &= ~g;
        if ((g & a_m) != 0u) { continue; }
        let lm = dilate5(g) & empty;
        let el = countOneBits(lm) + select(0u, 1u, (g & e1_m) != 0u);
        if (el == 1u) { save_pts |= lm; }
    }

    var m0: u32 = 25u; var r0: i32 = 999;
    var m1: u32 = 25u; var r1: i32 = 999;
    var m2: u32 = 25u; var r2: i32 = 999;
    var m3: u32 = 25u; var r3: i32 = 999;
    var cnt: u32 = 0u;

    let adj_all = dilate5(mover | enemy);
    let adj_enemy = dilate5(enemy);
    let adj_mover = dilate5(mover);

    while (cand_mask != 0u) {
        let p = countTrailingZeros(cand_mask);
        let bit = 1u << p;
        cand_mask &= ~bit;

        // GoldenCSP F_2 inhibitory ray (lower = cooler / higher priority)
        var ray: i32 = 16;
        if ((cap_pts & bit) != 0u) { ray = 0; }
        else if ((save_pts & bit) != 0u) { ray = 2; }
        else if ((atari_pts & bit) != 0u) { ray = 4; }
        else if (((adj_enemy & bit) != 0u) && ((adj_mover & bit) != 0u)) { ray = 6; }
        else if ((adj_all & bit) != 0u) { ray = 9; }
        else { ray = 13; }

        if ((focus_mask & bit) != 0u) { ray -= 1; }
        // Penalize filling obvious own eye (all orth neighbors are mover or wall, 0 empty/enemy)
        let nb = dilate5(bit);
        if ((nb & (empty | enemy)) == 0u && ((cap_pts & bit) == 0u)) {
            ray += 14;
        }

        if (ray < r0) {
            m3 = m2; r3 = r2; m2 = m1; r2 = r1; m1 = m0; r1 = r0; m0 = p; r0 = ray;
            cnt = min(4u, cnt + 1u);
        } else if (ray < r1) {
            m3 = m2; r3 = r2; m2 = m1; r2 = r1; m1 = p; r1 = ray;
            cnt = min(4u, cnt + 1u);
        } else if (ray < r2) {
            m3 = m2; r3 = r2; m2 = p; r2 = ray;
            cnt = min(4u, cnt + 1u);
        } else if (ray < r3) {
            m3 = p; r3 = ray;
            cnt = min(4u, cnt + 1u);
        }
    }
    return m0 | (m1 << 5u) | (m2 << 10u) | (m3 << 15u) | (cnt << 20u);
}

// 1-2 ply Capture/Atari Quiescence so horizon never hides immediate hanging captures or snapbacks
// to_move_is_own: true -> OWN moves next (maximizing), false -> OPP moves next (minimizing)
fn quiesce5(
    own_in: u32,
    opp_in: u32,
    wall: u32,
    open_mask: u32,
    a_own: u32,
    a_opp: u32,
    e1_own: u32,
    e1_opp: u32,
    big_own: u32,
    big_opp: u32,
    ko_in: u32,
    cap_diff_in: i32,
    to_move_is_own: bool
) -> i32 {
    var own = own_in;
    var opp = opp_in;
    var ko = ko_in;
    var cap_diff = cap_diff_in;
    var best = eval5(own, opp, wall, open_mask, a_own, a_opp, e1_own, e1_opp, big_own, big_opp, cap_diff);

    // Up to 2 greedy capture-resolution plies (resolves capture -> snapback recapture)
    var turn_own = to_move_is_own;
    for (var qply: u32 = 0u; qply < 2u; qply++) {
        let empty = MASK25 & ~(own | opp | wall | ko);
        var cap_pos: u32 = 25u;
        var best_cap_sz: u32 = 0u;

        if (turn_own) {
            var rem = opp & ~a_opp;
            while (rem != 0u) {
                let idx = countTrailingZeros(rem);
                let g = flood5(1u << idx, opp);
                rem &= ~g;
                if ((g & a_opp) != 0u) { continue; }
                let lm = dilate5(g) & empty;
                let el = countOneBits(lm) + select(0u, 1u, (g & e1_opp) != 0u);
                if (el == 1u && lm != 0u) {
                    let sz = countOneBits(g) + select(0u, 3u, (g & big_opp) != 0u);
                    if (sz > best_cap_sz) { best_cap_sz = sz; cap_pos = countTrailingZeros(lm); }
                }
            }
            if (cap_pos >= 25u) { break; }
            let mr = play5(cap_pos, own, opp, wall, a_own, a_opp, e1_own, e1_opp, big_opp, ko);
            if (mr.legal == 0u) { break; }
            own = mr.own; opp = mr.opp; ko = mr.ko_bit; cap_diff += mr.cap;
            let sc = eval5(own, opp, wall, open_mask, a_own, a_opp, e1_own, e1_opp, big_own, big_opp, cap_diff);
            if (sc > best) { best = sc; }
        } else {
            var rem = own & ~a_own;
            while (rem != 0u) {
                let idx = countTrailingZeros(rem);
                let g = flood5(1u << idx, own);
                rem &= ~g;
                if ((g & a_own) != 0u) { continue; }
                let lm = dilate5(g) & empty;
                let el = countOneBits(lm) + select(0u, 1u, (g & e1_own) != 0u);
                if (el == 1u && lm != 0u) {
                    let sz = countOneBits(g) + select(0u, 3u, (g & big_own) != 0u);
                    if (sz > best_cap_sz) { best_cap_sz = sz; cap_pos = countTrailingZeros(lm); }
                }
            }
            if (cap_pos >= 25u) { break; }
            let mr = play5(cap_pos, opp, own, wall, a_opp, a_own, e1_opp, e1_own, big_own, ko);
            if (mr.legal == 0u) { break; }
            opp = mr.own; own = mr.opp; ko = mr.ko_bit; cap_diff -= mr.cap;
            let sc = eval5(own, opp, wall, open_mask, a_own, a_opp, e1_own, e1_opp, big_own, big_opp, cap_diff);
            if (sc < best) { best = sc; }
        }
        turn_own = !turn_own;
    }
    return best;
}

// ---------------------------------------------------------------------------
// Pass 1: Global Chain Stats + 2-Hop Bouzy Influence + 3x3 Golden Shape Table
// Dispatch: (B, 1, 1) with @workgroup_size(64)
// ---------------------------------------------------------------------------
var<workgroup> wg_cell: array<u32, 361>;
var<workgroup> wg_root: array<u32, 361>;
var<workgroup> wg_libs: array<u32, 361>;
var<workgroup> wg_size: array<u32, 361>;
var<workgroup> wg_queue: array<u32, 361>;
var<workgroup> wg_seen: array<u32, 361>;
var<workgroup> wg_inf1: array<i32, 361>;
var<workgroup> wg_red0: array<i32, 64>;
var<workgroup> wg_red1: array<i32, 64>;
var<workgroup> wg_red2: array<i32, 64>;

@compute @workgroup_size(64)
fn qcsp_board_prep(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let s = wid.x;
    let tid = lid.x;
    if (s >= P.batch_size) { return; }
    let N = P.board_n;
    let n2 = P.num_cells;
    let b_base = s * BOARD_STRIDE;
    let p_base = s * PREP_STRIDE;

    for (var i: u32 = tid; i < n2; i += 64u) {
        wg_cell[i] = board_buf[b_base + BOARD_HEADER + i];
        wg_root[i] = i;
        wg_libs[i] = 0u;
        wg_size[i] = 0u;
        wg_seen[i] = 0u;
        wg_inf1[i] = 0;
    }
    workgroupBarrier();

    // Thread 0 computes exact connected chains, sizes, and exact liberty counts in O(N^2)
    if (tid == 0u) {
        var stamp: u32 = 1u;
        for (var i: u32 = 0u; i < n2; i++) {
            let col = wg_cell[i] & 3u;
            if (col == 0u || wg_size[i] != 0u) { continue; }
            stamp += 1u;
            var head: u32 = 0u;
            var tail: u32 = 0u;
            wg_queue[tail] = i;
            tail += 1u;
            wg_root[i] = i;
            wg_size[i] = 1u; // mark visited
            var libs: u32 = 0u;
            while (head < tail) {
                let cur = wg_queue[head];
                head += 1u;
                let r = cur / N;
                let c = cur % N;
                if (r > 0u) {
                    let nb = cur - N;
                    let nc = wg_cell[nb] & 3u;
                    if (nc == 0u) {
                        if (wg_seen[nb] != stamp) { wg_seen[nb] = stamp; libs += 1u; }
                    } else if (nc == col && wg_size[nb] == 0u) {
                        wg_size[nb] = 1u; wg_root[nb] = i; wg_queue[tail] = nb; tail += 1u;
                    }
                }
                if (r + 1u < N) {
                    let nb = cur + N;
                    let nc = wg_cell[nb] & 3u;
                    if (nc == 0u) {
                        if (wg_seen[nb] != stamp) { wg_seen[nb] = stamp; libs += 1u; }
                    } else if (nc == col && wg_size[nb] == 0u) {
                        wg_size[nb] = 1u; wg_root[nb] = i; wg_queue[tail] = nb; tail += 1u;
                    }
                }
                if (c > 0u) {
                    let nb = cur - 1u;
                    let nc = wg_cell[nb] & 3u;
                    if (nc == 0u) {
                        if (wg_seen[nb] != stamp) { wg_seen[nb] = stamp; libs += 1u; }
                    } else if (nc == col && wg_size[nb] == 0u) {
                        wg_size[nb] = 1u; wg_root[nb] = i; wg_queue[tail] = nb; tail += 1u;
                    }
                }
                if (c + 1u < N) {
                    let nb = cur + 1u;
                    let nc = wg_cell[nb] & 3u;
                    if (nc == 0u) {
                        if (wg_seen[nb] != stamp) { wg_seen[nb] = stamp; libs += 1u; }
                    } else if (nc == col && wg_size[nb] == 0u) {
                        wg_size[nb] = 1u; wg_root[nb] = i; wg_queue[tail] = nb; tail += 1u;
                    }
                }
            }
            for (var k: u32 = 0u; k < tail; k++) {
                let st_i = wg_queue[k];
                wg_size[st_i] = tail;
                wg_libs[st_i] = libs;
            }
        }
    }
    workgroupBarrier();

    // Parallel 1st-hop Bouzy influence (OWN = positive, OPP = negative)
    var loc_pts: i32 = 0;
    var loc_emp: i32 = 0;
    var loc_st: i32 = 0;
    for (var i: u32 = tid; i < n2; i += 64u) {
        let col = wg_cell[i] & 3u;
        let r = i / N;
        let c = i % N;
        var inf: i32 = 0;
        if (col == 0u) {
            loc_emp += 1;
        } else {
            loc_st += 1;
            let l = wg_libs[i];
            let sgn = select(-1, 1, col == 1u);
            if (l == 1u) {
                if (col == 2u) { loc_pts += 2; inf += 8; } // opp in atari on our turn -> dead
            } else {
                let spts = select(2, 1, l == 2u && col == 2u);
                loc_pts += sgn * spts;
                inf += sgn * select(7, 12, l >= 3u);
            }
        }
        // Pull 1-hop radiation from orth + diag neighbors (race-free pull pattern)
        for (var dr: i32 = -1; dr <= 1; dr++) {
            let nr = i32(r) + dr;
            if (nr < 0 || nr >= i32(N)) { continue; }
            for (var dc: i32 = -1; dc <= 1; dc++) {
                if (dr == 0 && dc == 0) { continue; }
                let nc = i32(c) + dc;
                if (nc < 0 || nc >= i32(N)) { continue; }
                let nb = u32(nr) * N + u32(nc);
                let ncol = wg_cell[nb] & 3u;
                if (ncol == 0u) { continue; }
                let nl = wg_libs[nb];
                if (nl <= 1u) { continue; }
                let nsgn = select(-1, 1, ncol == 1u);
                let is_orth = (dr == 0 || dc == 0);
                let rad = select(select(1, 2, nl >= 3u), select(3, 5, nl >= 3u), is_orth);
                inf += nsgn * rad;
            }
        }
        wg_inf1[i] = inf;
    }
    wg_red1[tid] = loc_emp;
    wg_red2[tid] = loc_st;
    workgroupBarrier();
    for (var st: u32 = 32u; st > 0u; st >>= 1u) {
        if (tid < st) {
            wg_red1[tid] += wg_red1[tid + st];
            wg_red2[tid] += wg_red2[tid + st];
        }
        workgroupBarrier();
    }
    let total_emp: i32 = wg_red1[0];
    let total_st: i32 = wg_red2[0];
    let phase_idx: u32 = select(select(1u, 2u, total_emp * 3 < i32(n2)), 0u, total_emp * 3 > i32(n2) * 2);
    let phase_base: u32 = (1u + phase_idx) * QCSP_SHAPE_SIZE;

    // Parallel 2nd-hop Bouzy diffusion + High-Capacity 3x3 (Base + Phase) & 12-Point Diamond Lookup
    var loc_terr_pts: i32 = 0;
    for (var i: u32 = tid; i < n2; i += 64u) {
        let r = i / N;
        let c = i % N;
        let cmeta = wg_cell[i];
        let col = cmeta & 3u;
        var f: i32 = wg_inf1[i] * 2;
        if (r > 0u) { f += clamp(wg_inf1[i - N], -14, 14) >> 1u; }
        if (r + 1u < N) { f += clamp(wg_inf1[i + N], -14, 14) >> 1u; }
        if (c > 0u) { f += clamp(wg_inf1[i - 1u], -14, 14) >> 1u; }
        if (c + 1u < N) { f += clamp(wg_inf1[i + 1u], -14, 14) >> 1u; }

        let ed = min(min(r, N - 1u - r), min(c, N - 1u - c));
        if (col == 0u) {
            if (ed == 0u) {
                if (f >= 8) { f += 4; }
                else if (f <= -8) { f -= 4; }
            }
            if (f >= 20) { loc_terr_pts += 2; }
            else if (f >= 10) { loc_terr_pts += 1; }
            else if (f <= -20) { loc_terr_pts -= 2; }
            else if (f <= -10) { loc_terr_pts -= 1; }
        }

        // Encode 16-bit 4-state 3x3 pattern [N, E, S, W, NE, SE, SW, NW]
        let n_st  = select(3u, wg_cell[select(0u, i - N, r > 0u)] & 3u, r > 0u);
        let e_st  = select(3u, wg_cell[select(0u, i + 1u, c + 1u < N)] & 3u, c + 1u < N);
        let s_st  = select(3u, wg_cell[select(0u, i + N, r + 1u < N)] & 3u, r + 1u < N);
        let w_st  = select(3u, wg_cell[select(0u, i - 1u, c > 0u)] & 3u, c > 0u);
        let ne_st = select(3u, wg_cell[select(0u, i - N + 1u, r > 0u && c + 1u < N)] & 3u, r > 0u && c + 1u < N);
        let se_st = select(3u, wg_cell[select(0u, i + N + 1u, r + 1u < N && c + 1u < N)] & 3u, r + 1u < N && c + 1u < N);
        let sw_st = select(3u, wg_cell[select(0u, i + N - 1u, r + 1u < N && c > 0u)] & 3u, r + 1u < N && c > 0u);
        let nw_st = select(3u, wg_cell[select(0u, i - N - 1u, r > 0u && c > 0u)] & 3u, r > 0u && c > 0u);
        let pat: u32 = n_st | (e_st << 2u) | (s_st << 4u) | (w_st << 6u) |
                       (ne_st << 8u) | (se_st << 10u) | (sw_st << 12u) | (nw_st << 14u);

        let base_sb = shape_tbl[pat];
        let phase_sb = shape_tbl[phase_base + pat];
        var diamond_sb: i32 = 0;
        if (col == 0u) {
            let n2_st = select(3u, wg_cell[select(0u, i - 2u * N, r >= 2u)] & 3u, r >= 2u);
            let e2_st = select(3u, wg_cell[select(0u, i + 2u, c + 2u < N)] & 3u, c + 2u < N);
            let s2_st = select(3u, wg_cell[select(0u, i + 2u * N, r + 2u < N)] & 3u, r + 2u < N);
            let w2_st = select(3u, wg_cell[select(0u, i - 2u, c >= 2u)] & 3u, c >= 2u);
            if ((n_st | e_st | s_st | w_st | ne_st | se_st | sw_st | nw_st | n2_st | e2_st | s2_st | w2_st) != 0u) {
                let canon24 = canonical_diamond24(n_st, e_st, s_st, w_st, ne_st, se_st, sw_st, nw_st, n2_st, e2_st, s2_st, w2_st);
                diamond_sb = lookup_diamond_bias(canon24);
            }
        }
        let sb_packed = (u32(clamp(base_sb, -64, 64) + 128) & 255u)
                      | ((u32(clamp(phase_sb, -64, 64) + 128) & 255u) << 8u)
                      | ((u32(clamp(diamond_sb, -64, 64) + 128) & 255u) << 16u);
        let ls_packed = (min(255u, wg_libs[i]) | (min(255u, wg_size[i]) << 8u));
        let co = p_base + PREP_HEADER + i * PREP_CELL_WORDS;
        prep_buf[co + 0u] = i32(cmeta);
        prep_buf[co + 1u] = i32(ls_packed);
        prep_buf[co + 2u] = f;
        prep_buf[co + 3u] = i32(sb_packed);
    }

    wg_red0[tid] = loc_pts + loc_terr_pts;
    workgroupBarrier();
    for (var st: u32 = 32u; st > 0u; st >>= 1u) {
        if (tid < st) {
            wg_red0[tid] += wg_red0[tid + st];
        }
        workgroupBarrier();
    }
    if (tid == 0u) {
        let komi_pov = i32(board_buf[b_base + 1u]);
        prep_buf[p_base + 0u] = wg_red0[0] - komi_pov;
        prep_buf[p_base + 1u] = total_emp;
        prep_buf[p_base + 2u] = total_st;
        prep_buf[p_base + 3u] = i32(board_buf[b_base + 2u]); // prev_move
    }
}

// ---------------------------------------------------------------------------
// Pass 2: Massively Parallel Tiled 5x5 Adversarial Bitboard QCSP Search
// 1 thread per (board, intersection m)
// Dispatch: (ceil(N*N / 64), B, 1) with @workgroup_size(64)
// ---------------------------------------------------------------------------
@compute @workgroup_size(64)
fn qcsp_tiled_5x5_search(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let m = wid.x * 64u + lid.x;
    let s = wid.y;
    let N = P.board_n;
    let n2 = P.num_cells;
    if (m >= n2 || s >= P.batch_size) { return; }

    let p_base = s * PREP_STRIDE;
    let t_base = s * TILE_STRIDE + m * TILE_CELL_WORDS;
    let meta_m = u32(prep_buf[p_base + PREP_HEADER + m * PREP_CELL_WORDS]);
    let col_m = meta_m & 3u;
    let is_legal = (meta_m & 4u) != 0u;

    if (col_m != 0u || !is_legal) {
        tile_buf[t_base + 0u] = -1000000;
        tile_buf[t_base + 1u] = 0;
        tile_buf[t_base + 2u] = 0;
        tile_buf[t_base + 3u] = select(0, select(-128, 128, col_m == 1u), col_m != 0u);
        return;
    }

    let r0 = i32(m / N);
    let c0 = i32(m % N);

    // Extract centered 5x5 bitboards + exact boundary-liberty anchor clamping
    var bb_own: u32 = 0u;
    var bb_opp: u32 = 0u;
    var bb_wall: u32 = 0u;
    var bb_big_own: u32 = 0u;
    var bb_big_opp: u32 = 0u;

    for (var dr: i32 = 0; dr < 5; dr++) {
        let rr = r0 + dr - 2;
        for (var dc: i32 = 0; dc < 5; dc++) {
            let cc = c0 + dc - 2;
            let bit = 1u << u32(dr * 5 + dc);
            if (rr < 0 || rr >= i32(N) || cc < 0 || cc >= i32(N)) {
                bb_wall |= bit;
                continue;
            }
            let gi = u32(rr) * N + u32(cc);
            let co = p_base + PREP_HEADER + gi * PREP_CELL_WORDS;
            let gmeta = u32(prep_buf[co + 0u]);
            let gcol = gmeta & 3u;
            let ls = u32(prep_buf[co + 1u]);
            let gsz = (ls >> 8u) & 255u;
            if (gcol == 1u) {
                bb_own |= bit;
                if (gsz >= 3u) { bb_big_own |= bit; }
            } else if (gcol == 2u) {
                bb_opp |= bit;
                if (gsz >= 3u) { bb_big_opp |= bit; }
            }
        }
    }

    // Early out on completely empty 5x5 sector (no local tactical interaction)
    if ((bb_own | bb_opp) == 0u) {
        tile_buf[t_base + 0u] = 0;
        tile_buf[t_base + 1u] = 0;
        tile_buf[t_base + 2u] = 0;
        tile_buf[t_base + 3u] = 0;
        return;
    }

    // Compute exact external-liberty masks (a_own/a_opp: >=2 ext libs, e1_own/e1_opp: 1 ext lib)
    // by comparing each outer-ring stone's global liberty count against its internal box liberties
    let empty0 = MASK25 & ~(bb_own | bb_opp | bb_wall);
    var a_own: u32 = 0u;
    var a_opp: u32 = 0u;
    var e1_own: u32 = 0u;
    var e1_opp: u32 = 0u;

    var ring_stones = (bb_own | bb_opp) & RING_OUTER;
    while (ring_stones != 0u) {
        let p = countTrailingZeros(ring_stones);
        let bit = 1u << p;
        ring_stones &= ~bit;
        let dr = i32(p / 5u);
        let dc = i32(p % 5u);
        let gi = u32(r0 + dr - 2) * N + u32(c0 + dc - 2);
        let ls = u32(prep_buf[p_base + PREP_HEADER + gi * PREP_CELL_WORDS + 1u]);
        let glibs = ls & 255u;
        let is_o = (bb_own & bit) != 0u;
        let g = flood5(bit, select(bb_opp, bb_own, is_o));
        let int_libs = countOneBits(dilate5(g) & empty0);
        let ext_libs = select(0u, glibs - int_libs, glibs > int_libs);
        if (ext_libs >= 2u) {
            if (is_o) { a_own |= bit; } else { a_opp |= bit; }
        } else if (ext_libs == 1u) {
            if (is_o) { e1_own |= bit; } else { e1_opp |= bit; }
        }
    }

    var open_mask: u32 = 0u;
    if (r0 > 2) { open_mask |= 0x000001Fu; }
    if (r0 + 2 < i32(N) - 1) { open_mask |= 0x1F00000u; }
    if (c0 > 2) { open_mask |= 0x0108421u; }
    if (c0 + 2 < i32(N) - 1) { open_mask |= 0x1084210u; }
    open_mask &= ~bb_wall;

    let v_static = eval5(bb_own, bb_opp, bb_wall, open_mask, a_own, a_opp, e1_own, e1_opp, bb_big_own, bb_big_opp, 0);

    // -----------------------------------------------------------------------
    // Search A: OWN plays center (bit 12 = move m) -> OPP replies -> OWN counter -> Quiescence
    // -----------------------------------------------------------------------
    let root_r = play5(12u, bb_own, bb_opp, bb_wall, a_own, a_opp, e1_own, e1_opp, bb_big_opp, 0u);
    if (root_r.legal == 0u) {
        tile_buf[t_base + 0u] = -1000000;
        tile_buf[t_base + 1u] = 0;
        tile_buf[t_base + 2u] = 0;
        tile_buf[t_base + 3u] = 0;
        return;
    }

    // Baseline if OPP passes (tenuki) after our move m -> OWN to move next (true)
    var v_play = quiesce5(
        root_r.own, root_r.opp, bb_wall, open_mask, a_own, a_opp, e1_own, e1_opp,
        bb_big_own, bb_big_opp, root_r.ko_bit, root_r.cap, true
    );
    var opp_answered: i32 = 0;

    let opp_pack = pick_top4_moves5(
        root_r.opp, root_r.own, bb_wall, a_opp, a_own, e1_opp, e1_own,
        root_r.ko_bit, CORE_3X3
    );
    let opp_cnt = (opp_pack >> 20u) & 7u;

    for (var i1: u32 = 0u; i1 < opp_cnt; i1++) {
        let p1 = (opp_pack >> (i1 * 5u)) & 31u;
        let mr1 = play5(p1, root_r.opp, root_r.own, bb_wall, a_opp, a_own, e1_opp, e1_own, bb_big_own, root_r.ko_bit);
        if (mr1.legal == 0u) { continue; }
        let o1 = mr1.opp; // OWN after opp move
        let e1 = mr1.own; // OPP after opp move
        let cd1 = root_r.cap - mr1.cap;

        // OWN can pass (OPP moves next -> false) or play top-3 responses (alpha-beta cutoff at v_play)
        var best_own2 = quiesce5(
            o1, e1, bb_wall, open_mask, a_own, a_opp, e1_own, e1_opp,
            bb_big_own, bb_big_opp, mr1.ko_bit, cd1, false
        );
        if (best_own2 < v_play) {
            let own2_pack = pick_top4_moves5(
                o1, e1, bb_wall, a_own, a_opp, e1_own, e1_opp,
                mr1.ko_bit, CORE_3X3
            );
            let own2_cnt = min(3u, (own2_pack >> 20u) & 7u);
            for (var i2: u32 = 0u; i2 < own2_cnt; i2++) {
                let p2 = (own2_pack >> (i2 * 5u)) & 31u;
                let mr2 = play5(p2, o1, e1, bb_wall, a_own, a_opp, e1_own, e1_opp, bb_big_opp, mr1.ko_bit);
                if (mr2.legal == 0u) { continue; }
                let sc2 = quiesce5(
                    mr2.own, mr2.opp, bb_wall, open_mask, a_own, a_opp, e1_own, e1_opp,
                    bb_big_own, bb_big_opp, mr2.ko_bit, cd1 + mr2.cap, false
                );
                if (sc2 > best_own2) { best_own2 = sc2; }
                if (best_own2 >= v_play) { break; } // Alpha-beta cutoff
            }
        }
        if (best_own2 < v_play) {
            v_play = best_own2;
            opp_answered = 1;
        }
    }

    // -----------------------------------------------------------------------
    // Search B: What if OPP gets to play FIRST in this 5x5 tile (Conway temperature baseline)
    // -----------------------------------------------------------------------
    var v_opp = v_static;
    // Focus opponent's hypothetical first move strictly on center 12 and its 4 orthogonal neighbors
    let cross_mask = CENTER_BIT | dilate5(CENTER_BIT);
    let opp0_pack = pick_top4_moves5(
        bb_opp, bb_own, bb_wall, a_opp, a_own, e1_opp, e1_own,
        0u, cross_mask
    );
    let opp0_cnt = (opp0_pack >> 20u) & 7u;

    for (var j1: u32 = 0u; j1 <= opp0_cnt; j1++) {
        let q1 = select((opp0_pack >> ((j1 - 1u) * 5u)) & 31u, 12u, j1 == 0u);
        if (j1 > 0u && q1 == 12u) { continue; }
        if (((1u << q1) & cross_mask) == 0u) { continue; }
        let mr1 = play5(q1, bb_opp, bb_own, bb_wall, a_opp, a_own, e1_opp, e1_own, bb_big_own, 0u);
        if (mr1.legal == 0u) { continue; }
        let o1 = mr1.opp;
        let e1 = mr1.own;
        let cd1 = -mr1.cap;

        // If OWN passes after q1 -> OPP moves next (false)
        var best_own2 = quiesce5(
            o1, e1, bb_wall, open_mask, a_own, a_opp, e1_own, e1_opp,
            bb_big_own, bb_big_opp, mr1.ko_bit, cd1, false
        );
        if (best_own2 < v_opp) {
            let own2_pack = pick_top4_moves5(
                o1, e1, bb_wall, a_own, a_opp, e1_own, e1_opp,
                mr1.ko_bit, CORE_3X3
            );
            let own2_cnt = min(3u, (own2_pack >> 20u) & 7u);
            for (var j2: u32 = 0u; j2 < own2_cnt; j2++) {
                let q2 = (own2_pack >> (j2 * 5u)) & 31u;
                let mr2 = play5(q2, o1, e1, bb_wall, a_own, a_opp, e1_own, e1_opp, bb_big_opp, mr1.ko_bit);
                if (mr2.legal == 0u) { continue; }
                let sc2 = quiesce5(
                    mr2.own, mr2.opp, bb_wall, open_mask, a_own, a_opp, e1_own, e1_opp,
                    bb_big_own, bb_big_opp, mr2.ko_bit, cd1 + mr2.cap, false
                );
                if (sc2 > best_own2) { best_own2 = sc2; }
                if (best_own2 >= v_opp) { break; }
            }
        }
        if (best_own2 < v_opp) { v_opp = best_own2; }
    }

    // Local Conway temperature (weighted blend of pure gain V_play - V_static and full swing V_play - V_opp)
    let gain_play = v_play - v_static;
    let urgency = v_static - v_opp;
    let sente_b = select(0, 3, opp_answered != 0 && gain_play > 0);
    let swing_score = gain_play * 2 + urgency * 2 + sente_b;

    // Equilibrium center ownership estimate in [-128, +128]
    let eq_mid = (v_play + v_opp) >> 1u;
    let center_own = clamp(eq_mid * 8, -128, 128);

    tile_buf[t_base + 0u] = swing_score;
    tile_buf[t_base + 1u] = v_play;
    tile_buf[t_base + 2u] = v_opp;
    tile_buf[t_base + 3u] = center_own;
}

// ---------------------------------------------------------------------------
// Pass 3: Global Policy, Dead-Stone-Aware Value & Ownership Aggregation
// Dispatch: (B, 1, 1) with @workgroup_size(64)
// ---------------------------------------------------------------------------
@compute @workgroup_size(64)
fn qcsp_global_aggregate(
    @builtin(workgroup_id) wid: vec3<u32>,
    @builtin(local_invocation_id) lid: vec3<u32>
) {
    let s = wid.x;
    let tid = lid.x;
    if (s >= P.batch_size) { return; }
    let N = P.board_n;
    let n2 = P.num_cells;
    let A = n2 + 1u;
    let p_base = s * PREP_STRIDE;
    let t_base = s * TILE_STRIDE;

    let out_pol_base = 0u;
    let out_val_base = P.batch_size * A;
    let out_aux_base = out_val_base + P.batch_size;

    let bouzy_hp = prep_buf[p_base + 0u];
    let empty_cnt = prep_buf[p_base + 1u];
    let stone_cnt = prep_buf[p_base + 2u];
    let prev_mv = prep_buf[p_base + 3u];
    let is_opening = stone_cnt < i32(N * 2u);

    var loc_max_logit: i32 = -1000000;
    var loc_max_swing: i32 = -1000000;
    var loc_tac_corr: i32 = 0;

    for (var m: u32 = tid; m < n2; m += 64u) {
        let co = p_base + PREP_HEADER + m * PREP_CELL_WORDS;
        let cmeta = u32(prep_buf[co + 0u]);
        let col = cmeta & 3u;
        let is_legal = (cmeta & 4u) != 0u;
        let is_true_eye = (cmeta & 8u) != 0u;
        let is_open_corner = (cmeta & 16u) != 0u;
        let inf2 = prep_buf[co + 2u];
        let sb_packed = u32(prep_buf[co + 3u]);
        let base_sb = i32(sb_packed & 255u) - 128;
        let phase_sb = i32((sb_packed >> 8u) & 255u) - 128;
        let diamond_sb = i32((sb_packed >> 16u) & 255u) - 128;

        let to = t_base + m * TILE_CELL_WORDS;
        let swing = tile_buf[to + 0u];
        let v_play = tile_buf[to + 1u];
        let v_opp = tile_buf[to + 2u];
        let tile_own = tile_buf[to + 3u];

        // Per-cell ownership output ([-128, +128], OWN positive)
        var aux_v: i32 = 0;
        if (col == 1u) {
            aux_v = select(112, 128, inf2 >= 8);
        } else if (col == 2u) {
            aux_v = select(-112, -128, inf2 <= -8);
        } else {
            let b_own = clamp((inf2 * 128) >> 5u, -128, 128);
            aux_v = clamp((b_own * 3 + tile_own) >> 2u, -128, 128);
        }
        out_buf[out_aux_base + s * n2 + m] = aux_v;

        if (col != 0u || !is_legal) {
            out_buf[out_pol_base + s * A + m] = -1000000;
            continue;
        }

        // Global positional + fuseki + Bouzy frontier gravity
        let r = m / N;
        let c = m % N;
        let ed = min(min(r, N - 1u - r), min(c, N - 1u - c));
        var pos_b: i32 = 0;
        if (N >= 9u) {
            if (ed == 2u) { pos_b += 14; }
            else if (ed == 3u) { pos_b += 16; }
            else if (ed == 1u) { pos_b -= 4; }
            else if (ed == 0u) { pos_b -= 14; }
        } else {
            if (ed == 1u) { pos_b += 12; }
            else if (ed == 2u) { pos_b += 18; }
        }
        if (is_open_corner) {
            pos_b += (select(18, 42, is_opening) * P.corner_weight) >> 4u;
        }
        // Contested frontier vs settled interior suppression
        if (abs(inf2) < 12 && (abs(inf2) > 0 || is_opening)) {
            pos_b += 10;
        } else if (inf2 >= 20 && swing <= 4) {
            pos_b -= (60 * P.overplay_weight) >> 4u; // Already securely owned friendly territory
        } else if (inf2 <= -26 && swing <= 4) {
            pos_b -= (45 * P.overplay_weight) >> 4u; // Hopeless single-stone dive deep inside opponent fortress
        }
        // Local tenuki continuity near opponent's last move when urgent
        if (prev_mv >= 0 && prev_mv < i32(n2)) {
            let pr = u32(prev_mv) / N;
            let pc = u32(prev_mv) % N;
            let md = abs(i32(r) - i32(pr)) + abs(i32(c) - i32(pc));
            if (md <= 2 && swing > 4) { pos_b += 12; }
        }

        // Global large-chain urgency bridge (scales captures & semeai rescues beyond the 5x5 window)
        var chain_b: i32 = 0;
        var cap_sz: u32 = 0u;
        var save_sz: u32 = 0u;
        var own2_sz: u32 = 0u;
        var opp2_sz: u32 = 0u;
        if (r > 0u) {
            let nbo = p_base + PREP_HEADER + (m - N) * PREP_CELL_WORDS;
            let nc = u32(prep_buf[nbo + 0u]) & 3u;
            let ls = u32(prep_buf[nbo + 1u]);
            let nl = ls & 255u; let ns = (ls >> 8u) & 255u;
            if (nc == 2u && nl == 1u) { cap_sz = max(cap_sz, ns); }
            else if (nc == 1u && nl == 1u) { save_sz = max(save_sz, ns); }
            else if (nc == 1u && nl == 2u && ns >= 3u) { own2_sz = max(own2_sz, ns); }
            else if (nc == 2u && nl == 2u && ns >= 3u) { opp2_sz = max(opp2_sz, ns); }
        }
        if (r + 1u < N) {
            let nbo = p_base + PREP_HEADER + (m + N) * PREP_CELL_WORDS;
            let nc = u32(prep_buf[nbo + 0u]) & 3u;
            let ls = u32(prep_buf[nbo + 1u]);
            let nl = ls & 255u; let ns = (ls >> 8u) & 255u;
            if (nc == 2u && nl == 1u) { cap_sz = max(cap_sz, ns); }
            else if (nc == 1u && nl == 1u) { save_sz = max(save_sz, ns); }
            else if (nc == 1u && nl == 2u && ns >= 3u) { own2_sz = max(own2_sz, ns); }
            else if (nc == 2u && nl == 2u && ns >= 3u) { opp2_sz = max(opp2_sz, ns); }
        }
        if (c > 0u) {
            let nbo = p_base + PREP_HEADER + (m - 1u) * PREP_CELL_WORDS;
            let nc = u32(prep_buf[nbo + 0u]) & 3u;
            let ls = u32(prep_buf[nbo + 1u]);
            let nl = ls & 255u; let ns = (ls >> 8u) & 255u;
            if (nc == 2u && nl == 1u) { cap_sz = max(cap_sz, ns); }
            else if (nc == 1u && nl == 1u) { save_sz = max(save_sz, ns); }
            else if (nc == 1u && nl == 2u && ns >= 3u) { own2_sz = max(own2_sz, ns); }
            else if (nc == 2u && nl == 2u && ns >= 3u) { opp2_sz = max(opp2_sz, ns); }
        }
        if (c + 1u < N) {
            let nbo = p_base + PREP_HEADER + (m + 1u) * PREP_CELL_WORDS;
            let nc = u32(prep_buf[nbo + 0u]) & 3u;
            let ls = u32(prep_buf[nbo + 1u]);
            let nl = ls & 255u; let ns = (ls >> 8u) & 255u;
            if (nc == 2u && nl == 1u) { cap_sz = max(cap_sz, ns); }
            else if (nc == 1u && nl == 1u) { save_sz = max(save_sz, ns); }
            else if (nc == 1u && nl == 2u && ns >= 3u) { own2_sz = max(own2_sz, ns); }
            else if (nc == 2u && nl == 2u && ns >= 3u) { opp2_sz = max(opp2_sz, ns); }
        }
        if (cap_sz > 0u) { chain_b += i32(min(16u, cap_sz)) * 14; }
        if (save_sz > 0u && swing > 0) { chain_b += i32(min(16u, save_sz)) * 12; }
        if (own2_sz > 0u && swing >= 0) { chain_b += i32(min(12u, own2_sz)) * 5; }
        if (opp2_sz > 0u && swing >= 0) { chain_b += i32(min(12u, opp2_sz)) * 5; }
        let chain_scaled = (chain_b * P.chain_weight) >> 4u;

        let shape_total = base_sb * P.shape_weight
                        + ((phase_sb * P.phase_weight) >> 2u)
                        + ((diamond_sb * P.diamond_weight) >> 2u);
        var logit = swing * P.swing_weight + shape_total + pos_b * P.pos_weight + chain_scaled;
        if (is_true_eye && swing <= 8) {
            logit -= 600;
        }
        out_buf[out_pol_base + s * A + m] = logit;

        if (logit > loc_max_logit) { loc_max_logit = logit; }
        if (swing > loc_max_swing) { loc_max_swing = swing; }
        // Accumulate bounded tactical balance correction for global value head
        if (v_play - v_opp >= 8) {
            loc_tac_corr += clamp((v_play + v_opp) >> 2u, -6, 6);
        }
    }

    wg_red0[tid] = loc_max_logit;
    wg_red1[tid] = loc_max_swing;
    wg_red2[tid] = loc_tac_corr;
    workgroupBarrier();
    for (var st: u32 = 32u; st > 0u; st >>= 1u) {
        if (tid < st) {
            wg_red0[tid] = max(wg_red0[tid], wg_red0[tid + st]);
            wg_red1[tid] = max(wg_red1[tid], wg_red1[tid + st]);
            wg_red2[tid] += wg_red2[tid + st];
        }
        workgroupBarrier();
    }

    if (tid == 0u) {
        let best_logit = wg_red0[0];
        let best_swing = wg_red1[0];
        // Clean pass gating: only pass once board is late-endgame and all legal moves are negative
        let pass_logit = select(-260, best_logit + 40, best_swing <= 0 && best_logit < -40 && empty_cnt < i32((n2 * 3u) >> 3u));
        out_buf[out_pol_base + s * A + n2] = pass_logit;

        // Global dead-stone-aware value in (-512, +512) via pure-integer rational saturation
        let tac_adj = clamp(wg_red2[0] >> 2u, -24, 24);
        let eff_hp = bouzy_hp + tac_adj;
        let base_knee = select(select(16, 32, N >= 9u), 56, N >= 19u);
        let knee = max(8, (base_knee * P.val_knee_scale) >> 4u);
        let denom = abs(eff_hp) + knee;
        // Exact pure-integer division via binary shift-subtract (runs once per board)
        let num = abs(eff_hp) * 512;
        var q: i32 = 0;
        var rem: i32 = 0;
        for (var b: i32 = 24; b >= 0; b--) {
            rem = (rem << 1) | ((num >> u32(b)) & 1);
            if (rem >= denom) {
                rem -= denom;
                q |= (1 << u32(b));
            }
        }
        let val_pred = select(q, -q, eff_hp < 0);
        out_buf[out_val_base + s] = clamp(val_pred, -512, 512);
    }
}
`;

// ---------------------------------------------------------------------------
// 3. Bit-Exact JS CPU Mirror of 5x5 Bitboard QCSP Physics
// ---------------------------------------------------------------------------

function ctz32(x) {
    if (x === 0) return 32;
    return 31 - Math.clz32((x & -x) >>> 0);
}

function popcnt32(xIn) {
    let x = xIn >>> 0;
    x = x - ((x >>> 1) & 0x55555555);
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return (((x + (x >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24;
}

function dilate5JS(m) {
    return ((((m & NOT_COL4) << 1) | ((m & NOT_COL0) >>> 1) | (m << 5) | (m >>> 5)) & MASK25) >>> 0;
}

function diag5JS(m) {
    return ((((m & NOT_COL0) >>> 6) | ((m & NOT_COL4) >>> 4) | ((m & NOT_COL0) << 4) | ((m & NOT_COL4) << 6)) & MASK25) >>> 0;
}

function flood5JS(seed, colorBb) {
    let g = (seed & colorBb) >>> 0;
    if (g === 0) return 0;
    for (let it = 0; it < 12; it++) {
        const nxt = (g | (dilate5JS(g) & colorBb)) >>> 0;
        if (nxt === g) break;
        g = nxt;
    }
    return g;
}

function chainEffLibs5JS(g, emptyBb, anchorBb, ext1Bb) {
    const internal = popcnt32(dilate5JS(g) & emptyBb);
    if ((g & anchorBb) !== 0) return internal + 2;
    if ((g & ext1Bb) !== 0) return internal + 1;
    return internal;
}

function play5JS(pos, ownIn, oppIn, wall, aOwn, aOpp, e1Own, e1Opp, bigOpp, koBit) {
    if (pos >= 25) return { own: ownIn, opp: oppIn, cap: 0, koBit: 0, legal: 1 };
    const bit = (1 << pos) >>> 0;
    if (((ownIn | oppIn | wall) & bit) !== 0) return { own: ownIn, opp: oppIn, cap: 0, koBit: 0, legal: 0 };
    if ((koBit & bit) !== 0) return { own: ownIn, opp: oppIn, cap: 0, koBit: 0, legal: 0 };

    const own1 = (ownIn | bit) >>> 0;
    let opp1 = oppIn >>> 0;
    const emptyPre = (MASK25 & ~(own1 | opp1 | wall)) >>> 0;
    let capStones = 0;
    let capMask = 0;

    let adjOpp = (dilate5JS(bit) & opp1) >>> 0;
    while (adjOpp !== 0) {
        const nbIdx = ctz32(adjOpp);
        const g = flood5JS((1 << nbIdx) >>> 0, opp1);
        adjOpp = (adjOpp & ~g) >>> 0;
        if (chainEffLibs5JS(g, emptyPre, aOpp, e1Opp) === 0) {
            opp1 = (opp1 & ~g) >>> 0;
            capMask = (capMask | g) >>> 0;
            const cnt = popcnt32(g);
            const extB = (g & bigOpp) !== 0 ? 3 : 0;
            capStones += cnt + extB;
        }
    }

    const emptyPost = (MASK25 & ~(own1 | opp1 | wall)) >>> 0;
    const selfG = flood5JS(bit, own1);
    const selfLibs = chainEffLibs5JS(selfG, emptyPost, aOwn, e1Own);
    if (selfLibs === 0) return { own: ownIn, opp: oppIn, cap: 0, koBit: 0, legal: 0 };

    const nextKo = (popcnt32(capMask) === 1 && popcnt32(selfG) === 1 && selfLibs === 1) ? capMask : 0;
    return { own: own1, opp: opp1, cap: capStones, koBit: nextKo, legal: 1 };
}

function eval5JS(own, opp, wall, openMask, aOwn, aOpp, e1Own, e1Opp, bigOwn, bigOpp, capDiff) {
    const empty = (MASK25 & ~(own | opp | wall)) >>> 0;
    let leak = (empty & openMask) >>> 0;
    if (leak !== 0) {
        for (let it = 0; it < 6; it++) {
            const nl = (leak | (dilate5JS(leak) & empty)) >>> 0;
            if (nl === leak) break;
            leak = nl;
        }
    }
    const enclosed = (empty & ~leak) >>> 0;

    let rOwn = own >>> 0;
    let rOpp = opp >>> 0;
    if (enclosed !== 0) {
        for (let it = 0; it < 6; it++) {
            const no = (rOwn | (dilate5JS(rOwn) & enclosed)) >>> 0;
            const np = (rOpp | (dilate5JS(rOpp) & enclosed)) >>> 0;
            if (no === rOwn && np === rOpp) break;
            rOwn = no;
            rOpp = np;
        }
    }
    const ownTerr = ((rOwn & enclosed) & ~rOpp) >>> 0;
    const oppTerr = ((rOpp & enclosed) & ~rOwn) >>> 0;

    const openEmp = (empty & leak) >>> 0;
    const ownAdj = (dilate5JS(own) & openEmp) >>> 0;
    const oppAdj = (dilate5JS(opp) & openEmp) >>> 0;
    const ownCtrl = popcnt32(ownAdj & ~oppAdj);
    const oppCtrl = popcnt32(oppAdj & ~ownAdj);

    const ownArea = popcnt32(own | ownTerr);
    const oppArea = popcnt32(opp | oppTerr);
    const ctrlDiff = ownCtrl - oppCtrl;
    const ctrlHalf = ctrlDiff < 0 ? -((-ctrlDiff) >> 1) : (ctrlDiff >> 1);
    let score = (2 * (ownArea - oppArea) + ctrlHalf + 4 * capDiff) | 0;

    let remO = (own & ~aOwn) >>> 0;
    while (remO !== 0) {
        const idx = ctz32(remO);
        const g = flood5JS((1 << idx) >>> 0, own);
        remO = (remO & ~g) >>> 0;
        if ((g & aOwn) !== 0) continue;
        const el = chainEffLibs5JS(g, empty, aOwn, e1Own);
        const sz = popcnt32(g) + ((g & bigOwn) !== 0 ? 2 : 0);
        if (el === 1) score -= ((g & e1Own) !== 0 ? 1 : sz * 2);
        else if (el >= 3) score += 1;
    }
    let remP = (opp & ~aOpp) >>> 0;
    while (remP !== 0) {
        const idx = ctz32(remP);
        const g = flood5JS((1 << idx) >>> 0, opp);
        remP = (remP & ~g) >>> 0;
        if ((g & aOpp) !== 0) continue;
        const el = chainEffLibs5JS(g, empty, aOpp, e1Opp);
        const sz = popcnt32(g) + ((g & bigOpp) !== 0 ? 2 : 0);
        if (el === 1) score += ((g & e1Opp) !== 0 ? 1 : sz * 2);
        else if (el >= 3) score -= 1;
    }
    const coreO = popcnt32((own | ownTerr) & CORE_3X3);
    const coreP = popcnt32((opp | oppTerr) & CORE_3X3);
    score += (coreO - coreP);
    return score | 0;
}

function pickTop4Moves5JS(mover, enemy, wall, aM, aE, e1M, e1E, koBit, focusMask) {
    const empty = (MASK25 & ~(mover | enemy | wall | koBit)) >>> 0;
    let candMask = (empty & (dilate5JS(mover | enemy) | diag5JS(mover | enemy) | focusMask)) >>> 0;
    if (candMask === 0) return 0;

    let capPts = 0;
    let atariPts = 0;
    let remE = (enemy & ~aE) >>> 0;
    while (remE !== 0) {
        const idx = ctz32(remE);
        const g = flood5JS((1 << idx) >>> 0, enemy);
        remE = (remE & ~g) >>> 0;
        if ((g & aE) !== 0) continue;
        const lm = (dilate5JS(g) & empty) >>> 0;
        const el = popcnt32(lm) + ((g & e1E) !== 0 ? 1 : 0);
        if (el === 1) capPts = (capPts | lm) >>> 0;
        else if (el === 2) atariPts = (atariPts | lm) >>> 0;
    }
    let savePts = 0;
    let remM = (mover & ~aM) >>> 0;
    while (remM !== 0) {
        const idx = ctz32(remM);
        const g = flood5JS((1 << idx) >>> 0, mover);
        remM = (remM & ~g) >>> 0;
        if ((g & aM) !== 0) continue;
        const lm = (dilate5JS(g) & empty) >>> 0;
        const el = popcnt32(lm) + ((g & e1M) !== 0 ? 1 : 0);
        if (el === 1) savePts = (savePts | lm) >>> 0;
    }

    let m0 = 25, r0 = 999, m1 = 25, r1 = 999, m2 = 25, r2 = 999, m3 = 25, r3 = 999, cnt = 0;
    const adjAll = dilate5JS(mover | enemy);
    const adjEnemy = dilate5JS(enemy);
    const adjMover = dilate5JS(mover);

    while (candMask !== 0) {
        const p = ctz32(candMask);
        const bit = (1 << p) >>> 0;
        candMask = (candMask & ~bit) >>> 0;

        let ray = 16;
        if ((capPts & bit) !== 0) ray = 0;
        else if ((savePts & bit) !== 0) ray = 2;
        else if ((atariPts & bit) !== 0) ray = 4;
        else if (((adjEnemy & bit) !== 0) && ((adjMover & bit) !== 0)) ray = 6;
        else if ((adjAll & bit) !== 0) ray = 9;
        else ray = 13;

        if ((focusMask & bit) !== 0) ray -= 1;
        const nb = dilate5JS(bit);
        if ((nb & (empty | enemy)) === 0 && (capPts & bit) === 0) ray += 14;

        if (ray < r0) {
            m3 = m2; r3 = r2; m2 = m1; r2 = r1; m1 = m0; r1 = r0; m0 = p; r0 = ray;
            cnt = Math.min(4, cnt + 1);
        } else if (ray < r1) {
            m3 = m2; r3 = r2; m2 = m1; r2 = r1; m1 = p; r1 = ray;
            cnt = Math.min(4, cnt + 1);
        } else if (ray < r2) {
            m3 = m2; r3 = r2; m2 = p; r2 = ray;
            cnt = Math.min(4, cnt + 1);
        } else if (ray < r3) {
            m3 = p; r3 = ray;
            cnt = Math.min(4, cnt + 1);
        }
    }
    return (m0 | (m1 << 5) | (m2 << 10) | (m3 << 15) | (cnt << 20)) >>> 0;
}

function quiesce5JS(ownIn, oppIn, wall, openMask, aOwn, aOpp, e1Own, e1Opp, bigOwn, bigOpp, koIn, capDiffIn, toMoveIsOwn) {
    let own = ownIn >>> 0;
    let opp = oppIn >>> 0;
    let ko = koIn >>> 0;
    let capDiff = capDiffIn | 0;
    let best = eval5JS(own, opp, wall, openMask, aOwn, aOpp, e1Own, e1Opp, bigOwn, bigOpp, capDiff);
    let turnOwn = toMoveIsOwn;

    for (let qply = 0; qply < 2; qply++) {
        const empty = (MASK25 & ~(own | opp | wall | ko)) >>> 0;
        let capPos = 25;
        let bestCapSz = 0;
        if (turnOwn) {
            let rem = (opp & ~aOpp) >>> 0;
            while (rem !== 0) {
                const idx = ctz32(rem);
                const g = flood5JS((1 << idx) >>> 0, opp);
                rem = (rem & ~g) >>> 0;
                if ((g & aOpp) !== 0) continue;
                const lm = (dilate5JS(g) & empty) >>> 0;
                const el = popcnt32(lm) + ((g & e1Opp) !== 0 ? 1 : 0);
                if (el === 1 && lm !== 0) {
                    const sz = popcnt32(g) + ((g & bigOpp) !== 0 ? 3 : 0);
                    if (sz > bestCapSz) { bestCapSz = sz; capPos = ctz32(lm); }
                }
            }
            if (capPos >= 25) break;
            const mr = play5JS(capPos, own, opp, wall, aOwn, aOpp, e1Own, e1Opp, bigOpp, ko);
            if (!mr.legal) break;
            own = mr.own; opp = mr.opp; ko = mr.koBit; capDiff += mr.cap;
            const sc = eval5JS(own, opp, wall, openMask, aOwn, aOpp, e1Own, e1Opp, bigOwn, bigOpp, capDiff);
            if (sc > best) best = sc;
        } else {
            let rem = (own & ~aOwn) >>> 0;
            while (rem !== 0) {
                const idx = ctz32(rem);
                const g = flood5JS((1 << idx) >>> 0, own);
                rem = (rem & ~g) >>> 0;
                if ((g & aOwn) !== 0) continue;
                const lm = (dilate5JS(g) & empty) >>> 0;
                const el = popcnt32(lm) + ((g & e1Own) !== 0 ? 1 : 0);
                if (el === 1 && lm !== 0) {
                    const sz = popcnt32(g) + ((g & bigOwn) !== 0 ? 3 : 0);
                    if (sz > bestCapSz) { bestCapSz = sz; capPos = ctz32(lm); }
                }
            }
            if (capPos >= 25) break;
            const mr = play5JS(capPos, opp, own, wall, aOpp, aOwn, e1Opp, e1Own, bigOwn, ko);
            if (!mr.legal) break;
            opp = mr.own; own = mr.opp; ko = mr.koBit; capDiff -= mr.cap;
            const sc = eval5JS(own, opp, wall, openMask, aOwn, aOpp, e1Own, e1Opp, bigOwn, bigOpp, capDiff);
            if (sc < best) best = sc;
        }
        turnOwn = !turnOwn;
    }
    return best;
}

// ---------------------------------------------------------------------------
// 4. Shared Sample / Board Packer (Works directly with GoEngineNxN samples & GoBoardNxN)
// ---------------------------------------------------------------------------

function packQcspBatch(inputs, boardN) {
    const B = inputs.length;
    const N = boardN | 0;
    const n2 = N * N;
    const defaultKomi = defaultKomiHalfPts(N);
    const out = new Uint32Array(B * QCSP_BOARD_STRIDE);

    for (let s = 0; s < B; s++) {
        const item = inputs[s];
        const base = s * QCSP_BOARD_STRIDE;
        let komiPov = defaultKomi;
        let prevMv = -1;

        if (item && item.cells && typeof item.toPlay === 'number') {
            // Direct GoBoardNxN instance
            const ownColor = item.toPlay;
            const oppColor = ownColor === BLACK ? WHITE : BLACK;
            komiPov = ownColor === BLACK ? item.komiHalfPts : -item.komiHalfPts;
            prevMv = (item.prevMove >= 0 && item.prevMove < n2) ? item.prevMove : -1;
            const tac = item.scoreTacticalMoves ? item.scoreTacticalMoves(null) : null;
            for (let i = 0; i < n2; i++) {
                const v = item.cells[i];
                let col = 0;
                if (v === ownColor) col = 1;
                else if (v === oppColor) col = 2;
                let meta = col;
                if (col === 0) {
                    const legal = tac ? (tac[i] > -500000) : true;
                    if (legal) meta |= 4;
                    if (item.isOwnTrueEye && item.isOwnTrueEye(i, ownColor)) meta |= 8;
                }
                out[base + QCSP_BOARD_HEADER + i] = meta >>> 0;
            }
        } else {
            // Standard GoEngineNxN sample ({ nodeFeats / featMasks, legalWords?, komiHalfPts? })
            const feats = item.nodeFeats || item.featMasks;
            const legalWords = item.legalWords || null;
            komiPov = item.komiPovHalfPts !== undefined ? (item.komiPovHalfPts | 0) : defaultKomi;
            for (let i = 0; i < n2; i++) {
                const f = feats[i] >>> 0;
                let col = 0;
                if ((f & 1) !== 0) col = 1;       // bit 0 = own_stone
                else if ((f & 2) !== 0) col = 2;  // bit 1 = opp_stone
                if ((f & (1 << 19)) !== 0) prevMv = i; // bit 19 = prev_move
                let meta = col;
                if (col === 0) {
                    let isLegal = (f & (1 << 9)) !== 0; // bit 9 = legal_move
                    if (legalWords && legalWords.length > (i >>> 5)) {
                        isLegal = isLegal && (((legalWords[i >>> 5] >>> (i & 31)) & 1) !== 0);
                    }
                    if (isLegal) meta |= 4;
                    if ((f & (1 << 14)) !== 0) meta |= 8;  // bit 14 = own_true_eye
                    if ((f & (1 << 31)) !== 0) meta |= 16; // bit 31 = fuseki_open_corner
                }
                out[base + QCSP_BOARD_HEADER + i] = meta >>> 0;
            }
        }

        out[base + 0] = N >>> 0;
        out[base + 1] = komiPov >>> 0;
        out[base + 2] = prevMv >>> 0;
        out[base + 3] = 0;
    }
    return out;
}

// ---------------------------------------------------------------------------
// 5. Bit-Exact CPU Reference Mirror (`GoTiledQCSPCPUInference`)
// ---------------------------------------------------------------------------

export const GOLDEN_QCSP_CHECKPOINT_FORMAT = 'numerak-golden-go-qcsp-v1';

export const DEFAULT_TILED_QCSP_CONFIG = {
    boardSize: 9,
    swingWeight: 18,
    shapeWeight: 3,
    posWeight: 2,
    chainWeight: 16,
    cornerWeight: 16,
    overplayWeight: 16,
    valKneeScale: 16,
    diamondWeight: 12,
    phaseWeight: 8,
    imprintEndgames: 600,
    imprintBoardSize: 9,
    imprintSeed: 1597,
    maxEvalChunk: 256
};

export function computeQcspChecksum(shapeTable, config = DEFAULT_TILED_QCSP_CONFIG) {
    let h = 2166136261 >>> 0;
    const mix = (v) => {
        h ^= (v & 0xFF);
        h = Math.imul(h, 16777619) >>> 0;
        h ^= ((v >>> 8) & 0xFF);
        h = Math.imul(h, 16777619) >>> 0;
        h ^= ((v >>> 16) & 0xFF);
        h = Math.imul(h, 16777619) >>> 0;
        h ^= ((v >>> 24) & 0xFF);
        h = Math.imul(h, 16777619) >>> 0;
    };
    mix((config.swingWeight ?? DEFAULT_TILED_QCSP_CONFIG.swingWeight) | 0);
    mix((config.shapeWeight ?? DEFAULT_TILED_QCSP_CONFIG.shapeWeight) | 0);
    mix((config.posWeight ?? DEFAULT_TILED_QCSP_CONFIG.posWeight) | 0);
    const chW = (config.chainWeight ?? 16) | 0;
    const coW = (config.cornerWeight ?? 16) | 0;
    const ovW = (config.overplayWeight ?? 16) | 0;
    const vkS = (config.valKneeScale ?? 16) | 0;
    if (chW !== 16 || coW !== 16 || ovW !== 16 || vkS !== 16) {
        mix(chW);
        mix(coW);
        mix(ovW);
        mix(vkS);
    }
    const baseLim = Math.min(shapeTable.length, QCSP_SHAPE_TABLE_SIZE);
    for (let i = 0; i < baseLim; i++) {
        mix(shapeTable[i] | 0);
    }
    const diaW = (config.diamondWeight ?? 12) | 0;
    const phW = (config.phaseWeight ?? 8) | 0;
    let hasExtended = (diaW !== 12 || phW !== 8);
    if (!hasExtended && shapeTable.length > QCSP_SHAPE_TABLE_SIZE) {
        for (let i = QCSP_SHAPE_TABLE_SIZE; i < shapeTable.length; i++) {
            if (shapeTable[i] !== 0) { hasExtended = true; break; }
        }
    }
    if (hasExtended) {
        mix(0x51C50002);
        mix(diaW);
        mix(phW);
        const phaseEnd = Math.min(shapeTable.length, QCSP_DIAMOND_OFFSET);
        for (let i = QCSP_SHAPE_TABLE_SIZE; i < phaseEnd; i++) {
            const v = shapeTable[i] | 0;
            if (v !== 0) {
                mix(i);
                mix(v);
            }
        }
        if (shapeTable.length >= QCSP_UNIFIED_TABLE_WORDS) {
            const diaPairs = [];
            for (let i = QCSP_DIAMOND_OFFSET; i < QCSP_UNIFIED_TABLE_WORDS; i++) {
                const ent = shapeTable[i] >>> 0;
                if (ent !== 0) diaPairs.push(ent);
            }
            diaPairs.sort((a, b) => (a >>> 8) - (b >>> 8));
            for (let i = 0; i < diaPairs.length; i++) {
                mix(diaPairs[i]);
            }
        }
    }
    return (h >>> 0).toString(16).padStart(8, '0');
}

export function encodeQcspShapeTableSparse(shapeTable, start = 0, len = QCSP_SHAPE_TABLE_SIZE) {
    const entries = [];
    const end = Math.min(shapeTable.length, start + len);
    for (let i = start; i < end; i++) {
        const v = shapeTable[i] | 0;
        if (v !== 0) {
            entries.push(i - start, v);
        }
    }
    return entries;
}

export function encodeQcspDiamondTableSparse(unifiedTable) {
    const entries = [];
    if (!unifiedTable || unifiedTable.length < QCSP_UNIFIED_TABLE_WORDS) return entries;
    // Start scanning at an empty slot so no wrap-around linear-probe cluster is ever split
    let startSlot = 0;
    for (let s = 0; s < QCSP_DIAMOND_TABLE_SIZE; s++) {
        if ((unifiedTable[QCSP_DIAMOND_OFFSET + s] >>> 0) === 0) {
            startSlot = s;
            break;
        }
    }
    for (let step = 0; step < QCSP_DIAMOND_TABLE_SIZE; step++) {
        const s = (startSlot + step) & QCSP_DIAMOND_MASK;
        const ent = unifiedTable[QCSP_DIAMOND_OFFSET + s] >>> 0;
        if (ent !== 0) {
            const key = ent >>> 8;
            const bias = (ent & 255) - 128;
            if (key !== 0 && bias !== 0) {
                entries.push(key, bias);
            }
        }
    }
    return entries;
}

export function decodeQcspShapeTableFromCheckpoint(checkpoint) {
    if (!checkpoint || checkpoint.format !== GOLDEN_QCSP_CHECKPOINT_FORMAT) {
        throw new Error(`Invalid QCSP checkpoint format: ${checkpoint?.format}`);
    }
    const table = new Int32Array(QCSP_UNIFIED_TABLE_WORDS);
    const w = checkpoint.weights || {};
    if (Array.isArray(w.shapeEntries)) {
        const arr = w.shapeEntries;
        for (let i = 0; i + 1 < arr.length; i += 2) {
            const idx = arr[i] | 0;
            if (idx >= 0 && idx < QCSP_SHAPE_TABLE_SIZE) {
                table[idx] = arr[i + 1] | 0;
            }
        }
    } else if (Array.isArray(w.shapeTable) && w.shapeTable.length === QCSP_SHAPE_TABLE_SIZE) {
        for (let i = 0; i < QCSP_SHAPE_TABLE_SIZE; i++) {
            table[i] = w.shapeTable[i] | 0;
        }
    } else {
        throw new Error('QCSP checkpoint is missing weights.shapeEntries');
    }

    // Optional v2 high-capacity phase-conditioned 3x3 residual tables (Opening / Midgame / Endgame)
    if (Array.isArray(w.phaseShapeEntries)) {
        for (let ph = 0; ph < Math.min(QCSP_PHASE_COUNT, w.phaseShapeEntries.length); ph++) {
            const arr = w.phaseShapeEntries[ph];
            if (!Array.isArray(arr)) continue;
            const baseOff = QCSP_PHASE_TABLE_OFFSET + ph * QCSP_SHAPE_TABLE_SIZE;
            for (let i = 0; i + 1 < arr.length; i += 2) {
                const idx = arr[i] | 0;
                if (idx >= 0 && idx < QCSP_SHAPE_TABLE_SIZE) {
                    table[baseOff + idx] = arr[i + 1] | 0;
                }
            }
        }
    }

    // Optional v2 high-capacity exact-key D4-canonical 12-point diamond table
    if (Array.isArray(w.diamondEntries) && w.diamondEntries.length >= 2) {
        const arr = w.diamondEntries;
        const diaList = [];
        for (let i = 0; i + 1 < arr.length; i += 2) {
            const key = arr[i] >>> 0;
            const bias = arr[i + 1] | 0;
            if (key !== 0 && bias !== 0) {
                diaList.push({ key, bias, support: Math.abs(bias) });
            }
        }
        insertDiamondEntries(table, diaList, { preserveOrder: true });
    }

    const cfg = { ...DEFAULT_TILED_QCSP_CONFIG, ...(checkpoint.config || {}) };
    if (checkpoint.checksum) {
        const expected = computeQcspChecksum(table, cfg);
        if (expected !== checkpoint.checksum) {
            throw new Error(`QCSP checkpoint checksum mismatch: expected ${checkpoint.checksum}, got ${expected}`);
        }
    }
    return { shapeTable: table, config: cfg };
}

export function buildQcspCheckpoint(shapeTable, config = {}, meta = {}) {
    const unified = ensureUnifiedQcspTable(shapeTable);
    const cfg = { ...DEFAULT_TILED_QCSP_CONFIG, ...config };
    const shapeEntries = encodeQcspShapeTableSparse(unified, 0, QCSP_SHAPE_TABLE_SIZE);
    const phaseShapeEntries = [
        encodeQcspShapeTableSparse(unified, QCSP_PHASE_TABLE_OFFSET + 0 * QCSP_SHAPE_TABLE_SIZE, QCSP_SHAPE_TABLE_SIZE),
        encodeQcspShapeTableSparse(unified, QCSP_PHASE_TABLE_OFFSET + 1 * QCSP_SHAPE_TABLE_SIZE, QCSP_SHAPE_TABLE_SIZE),
        encodeQcspShapeTableSparse(unified, QCSP_PHASE_TABLE_OFFSET + 2 * QCSP_SHAPE_TABLE_SIZE, QCSP_SHAPE_TABLE_SIZE)
    ];
    const diamondEntries = encodeQcspDiamondTableSparse(unified);
    const tStats = summarizeQcspTableStats(unified);
    const checksum = computeQcspChecksum(unified, cfg);

    const weightsObj = {
        encoding: tStats.isHighCapacity ? 'sparse_v2_3x3_phase_diamond12' : 'sparse_pat16_i32_pairs',
        tableSize: tStats.totalWeights,
        shapeEntries
    };
    if (tStats.phase3x3Active > 0) {
        weightsObj.phaseShapeEntries = phaseShapeEntries;
    }
    if (tStats.diamond12Active > 0) {
        weightsObj.diamondCapacity = QCSP_DIAMOND_TABLE_SIZE;
        weightsObj.diamondEntries = diamondEntries;
    }

    const configObj = {
        swingWeight: cfg.swingWeight | 0,
        shapeWeight: cfg.shapeWeight | 0,
        posWeight: cfg.posWeight | 0,
        chainWeight: (cfg.chainWeight ?? 16) | 0,
        cornerWeight: (cfg.cornerWeight ?? 16) | 0,
        overplayWeight: (cfg.overplayWeight ?? 16) | 0,
        valKneeScale: (cfg.valKneeScale ?? 16) | 0,
        imprintEndgames: cfg.imprintEndgames | 0,
        imprintBoardSize: cfg.imprintBoardSize | 0,
        imprintSeed: cfg.imprintSeed >>> 0
    };
    if (tStats.isHighCapacity || (cfg.diamondWeight ?? 12) !== 12 || (cfg.phaseWeight ?? 8) !== 8) {
        configObj.diamondWeight = (cfg.diamondWeight ?? 12) | 0;
        configObj.phaseWeight = (cfg.phaseWeight ?? 8) | 0;
    }

    return {
        format: GOLDEN_QCSP_CHECKPOINT_FORMAT,
        version: tStats.isHighCapacity ? 2 : 1,
        createdAt: new Date().toISOString(),
        checksum,
        architecture: {
            kind: 'tiled_5x5_adversarial_qcsp',
            tileSize: 5,
            searchDepthPlies: 3,
            quiescencePlies: 2,
            shapeTableSize: QCSP_SHAPE_TABLE_SIZE,
            phaseTables: tStats.isHighCapacity ? QCSP_PHASE_COUNT : 0,
            diamondTableSize: tStats.isHighCapacity ? QCSP_DIAMOND_TABLE_SIZE : 0,
            numNodeFeatures: 32,
            totalWeights: tStats.totalWeights,
            weightTied: true,
            pureInteger: true
        },
        weightStats: {
            totalWeights: tStats.totalWeights,
            nonZeroWeights: tStats.nonZeroWeights,
            sparsityPct: tStats.sparsityPct,
            base3x3Active: tStats.base3x3Active,
            phase3x3Active: tStats.phase3x3Active,
            diamond12Active: tStats.diamond12Active,
            diamondCapacity: QCSP_DIAMOND_TABLE_SIZE
        },
        config: configObj,
        meta: {
            modelId: 'numerak-golden-go-qcsp-v1',
            displayName: tStats.isHighCapacity
                ? 'Numerak GPU Tiled 5x5 High-Capacity Golden QCSP v2'
                : 'Numerak GPU Tiled 5x5 Adversarial Golden QCSP v1',
            generation: 1,
            supportedBoardSizes: [5, 7, 9, 13, 19],
            mctsDefaults: {
                cPuct: 680,
                batchLeaves: 4,
                tacticalPriorBlend: 1,
                gnnPriorWeight: 4,
                gnnValueWeight: 2,
                adaptiveHalt: true,
                reuseTree: true,
                seed: 1597
            },
            ...meta
        },
        weights: weightsObj
    };
}

export class GoTiledQCSPCPUInference {
    constructor(config = {}, shapeTable = null) {
        this.config = { ...DEFAULT_TILED_QCSP_CONFIG, ...config };
        if (shapeTable) {
            this.shapeTable = ensureUnifiedQcspTable(shapeTable);
            const tStats = summarizeQcspTableStats(this.shapeTable);
            this.imprintStats = {
                endgamesGenerated: this.config.imprintEndgames | 0,
                boardSize: this.config.imprintBoardSize | 0,
                imprintedPatterns: tStats.nonZeroWeights,
                base3x3Active: tStats.base3x3Active,
                phase3x3Active: tStats.phase3x3Active,
                diamond12Active: tStats.diamond12Active,
                imprintMs: 0,
                fromCheckpoint: true
            };
        } else {
            const t0 = performance.now();
            const endgames = generateGoldenAngleEndgames({
                count: this.config.imprintEndgames,
                boardSize: this.config.imprintBoardSize,
                seed: this.config.imprintSeed
            });
            this.shapeTable = imprintGoldenAngleShapeTable(endgames);
            const tStats = summarizeQcspTableStats(this.shapeTable);
            this.imprintStats = {
                endgamesGenerated: endgames.length,
                boardSize: this.config.imprintBoardSize,
                imprintedPatterns: tStats.nonZeroWeights,
                base3x3Active: tStats.base3x3Active,
                phase3x3Active: tStats.phase3x3Active,
                diamond12Active: tStats.diamond12Active,
                imprintMs: +(performance.now() - t0).toFixed(1)
            };
        }
        this.N = this.config.boardSize | 0;
    }

    static fromCheckpoint(checkpoint, topology = null, configOverride = {}) {
        const { shapeTable, config } = decodeQcspShapeTableFromCheckpoint(checkpoint);
        const merged = { ...config, ...configOverride };
        if (topology && topology.gridSize) merged.boardSize = topology.gridSize | 0;
        else if (topology && topology.numNodes) merged.boardSize = Math.round(Math.sqrt(topology.numNodes)) | 0;
        return new GoTiledQCSPCPUInference(merged, shapeTable);
    }

    exportCheckpoint(meta = {}) {
        return buildQcspCheckpoint(this.shapeTable, this.config, {
            imprintStats: this.imprintStats,
            ...meta
        });
    }

    updateShapeTable(shapeTable, configOverride = {}) {
        if (shapeTable) {
            this.shapeTable = ensureUnifiedQcspTable(shapeTable);
            const tStats = summarizeQcspTableStats(this.shapeTable);
            if (this.imprintStats) {
                this.imprintStats.imprintedPatterns = tStats.nonZeroWeights;
                this.imprintStats.base3x3Active = tStats.base3x3Active;
                this.imprintStats.phase3x3Active = tStats.phase3x3Active;
                this.imprintStats.diamond12Active = tStats.diamond12Active;
            }
        }
        Object.assign(this.config, configOverride);
    }

    setBoardSize(boardSize) {
        this.N = boardSize | 0;
        this.config.boardSize = this.N;
    }

    swapTopology(topology, configOverride = {}) {
        Object.assign(this.config, configOverride);
        if (topology && topology.gridSize) this.N = topology.gridSize | 0;
        else if (topology && topology.numNodes) this.N = Math.round(Math.sqrt(topology.numNodes)) | 0;
        this.config.boardSize = this.N;
    }

    async swapTopologyInference(topology, configOverride = {}) {
        this.swapTopology(topology, configOverride);
    }

    async evaluateBatch(samples, { readAux = false, boardSize = null } = {}) {
        const t0 = performance.now();
        if (!samples || samples.length === 0) {
            return { polLogitsFlat: new Int32Array(0), valPreds: new Int32Array(0), auxPredsFlat: null, inferMs: 0 };
        }
        const firstFeats = samples[0].nodeFeats || samples[0].featMasks || samples[0].cells;
        const N = boardSize || (firstFeats ? Math.round(Math.sqrt(firstFeats.length)) : this.N);
        const n2 = N * N;
        const A = n2 + 1;
        const B = samples.length;
        const packed = packQcspBatch(samples, N);

        const polLogitsFlat = new Int32Array(B * A);
        const valPreds = new Int32Array(B);
        const auxPredsFlat = readAux ? new Int32Array(B * n2) : null;
        const shapeTbl = this.shapeTable;
        const swW = this.config.swingWeight | 0;
        const shW = this.config.shapeWeight | 0;
        const poW = this.config.posWeight | 0;
        const chW = (this.config.chainWeight ?? 16) | 0;
        const coW = (this.config.cornerWeight ?? 16) | 0;
        const ovW = (this.config.overplayWeight ?? 16) | 0;
        const vkS = (this.config.valKneeScale ?? 16) | 0;
        const diaW = (this.config.diamondWeight ?? 12) | 0;
        const phW = (this.config.phaseWeight ?? 8) | 0;

        for (let s = 0; s < B; s++) {
            const bBase = s * QCSP_BOARD_STRIDE;
            const komiPov = packed[bBase + 1] | 0;
            const prevMv = packed[bBase + 2] | 0;

            const cell = new Uint32Array(n2);
            const libs = new Uint32Array(n2);
            const size = new Uint32Array(n2);
            const seen = new Uint32Array(n2);
            const queue = new Uint32Array(n2);
            for (let i = 0; i < n2; i++) cell[i] = packed[bBase + QCSP_BOARD_HEADER + i];

            let stamp = 1;
            for (let i = 0; i < n2; i++) {
                const col = cell[i] & 3;
                if (col === 0 || size[i] !== 0) continue;
                stamp++;
                let head = 0, tail = 0, lb = 0;
                queue[tail++] = i;
                size[i] = 1;
                while (head < tail) {
                    const cur = queue[head++];
                    const r = (cur / N) | 0;
                    const c = cur % N;
                    const chk = (nb) => {
                        const nc = cell[nb] & 3;
                        if (nc === 0) { if (seen[nb] !== stamp) { seen[nb] = stamp; lb++; } }
                        else if (nc === col && size[nb] === 0) { size[nb] = 1; queue[tail++] = nb; }
                    };
                    if (r > 0) chk(cur - N);
                    if (r + 1 < N) chk(cur + N);
                    if (c > 0) chk(cur - 1);
                    if (c + 1 < N) chk(cur + 1);
                }
                for (let k = 0; k < tail; k++) {
                    size[queue[k]] = tail;
                    libs[queue[k]] = lb;
                }
            }

            const inf1 = new Int32Array(n2);
            let pts = 0, emptyCnt = 0, stoneCnt = 0;
            for (let i = 0; i < n2; i++) {
                const col = cell[i] & 3;
                const r = (i / N) | 0;
                const c = i % N;
                let inf = 0;
                if (col === 0) {
                    emptyCnt++;
                } else {
                    stoneCnt++;
                    const l = libs[i];
                    const sgn = col === 1 ? 1 : -1;
                    if (l === 1) {
                        if (col === 2) { pts += 2; inf += 8; }
                    } else {
                        const spts = (l === 2 && col === 2) ? 1 : 2;
                        pts += sgn * spts;
                        inf += sgn * (l >= 3 ? 12 : 7);
                    }
                }
                for (let dr = -1; dr <= 1; dr++) {
                    const nr = r + dr;
                    if (nr < 0 || nr >= N) continue;
                    for (let dc = -1; dc <= 1; dc++) {
                        if (dr === 0 && dc === 0) continue;
                        const nc = c + dc;
                        if (nc < 0 || nc >= N) continue;
                        const nb = nr * N + nc;
                        const ncol = cell[nb] & 3;
                        if (ncol === 0) continue;
                        const nl = libs[nb];
                        if (nl <= 1) continue;
                        const nsgn = ncol === 1 ? 1 : -1;
                        const isOrth = (dr === 0 || dc === 0);
                        const rad = isOrth ? (nl >= 3 ? 5 : 3) : (nl >= 3 ? 2 : 1);
                        inf += nsgn * rad;
                    }
                }
                inf1[i] = inf;
            }

            const inf2 = new Int32Array(n2);
            const shapeB = new Int32Array(n2);
            const phaseB = new Int32Array(n2);
            const diamondB = new Int32Array(n2);
            const phaseIdx = (emptyCnt * 3 > n2 * 2) ? 0 : ((emptyCnt * 3 < n2) ? 2 : 1);
            const phaseBase = QCSP_PHASE_TABLE_OFFSET + phaseIdx * QCSP_SHAPE_TABLE_SIZE;
            for (let i = 0; i < n2; i++) {
                const r = (i / N) | 0;
                const c = i % N;
                const col = cell[i] & 3;
                let f = inf1[i] * 2;
                if (r > 0) f += Math.max(-14, Math.min(14, inf1[i - N])) >> 1;
                if (r + 1 < N) f += Math.max(-14, Math.min(14, inf1[i + N])) >> 1;
                if (c > 0) f += Math.max(-14, Math.min(14, inf1[i - 1])) >> 1;
                if (c + 1 < N) f += Math.max(-14, Math.min(14, inf1[i + 1])) >> 1;
                const ed = Math.min(Math.min(r, N - 1 - r), Math.min(c, N - 1 - c));
                if (col === 0) {
                    if (ed === 0) {
                        if (f >= 8) f += 4;
                        else if (f <= -8) f -= 4;
                    }
                    if (f >= 20) pts += 2;
                    else if (f >= 10) pts += 1;
                    else if (f <= -20) pts -= 2;
                    else if (f <= -10) pts -= 1;
                }
                inf2[i] = f;
                const nSt = r > 0 ? (cell[i - N] & 3) : 3;
                const eSt = c + 1 < N ? (cell[i + 1] & 3) : 3;
                const sSt = r + 1 < N ? (cell[i + N] & 3) : 3;
                const wSt = c > 0 ? (cell[i - 1] & 3) : 3;
                const neSt = (r > 0 && c + 1 < N) ? (cell[i - N + 1] & 3) : 3;
                const seSt = (r + 1 < N && c + 1 < N) ? (cell[i + N + 1] & 3) : 3;
                const swSt = (r + 1 < N && c > 0) ? (cell[i + N - 1] & 3) : 3;
                const nwSt = (r > 0 && c > 0) ? (cell[i - N - 1] & 3) : 3;
                const pat = nSt | (eSt << 2) | (sSt << 4) | (wSt << 6) | (neSt << 8) | (seSt << 10) | (swSt << 12) | (nwSt << 14);
                shapeB[i] = Math.max(-64, Math.min(64, shapeTbl[pat] | 0));
                phaseB[i] = Math.max(-64, Math.min(64, shapeTbl[phaseBase + pat] | 0));
                if (col === 0) {
                    const n2St = r >= 2 ? (cell[i - 2 * N] & 3) : 3;
                    const e2St = c + 2 < N ? (cell[i + 2] & 3) : 3;
                    const s2St = r + 2 < N ? (cell[i + 2 * N] & 3) : 3;
                    const w2St = c >= 2 ? (cell[i - 2] & 3) : 3;
                    if ((nSt | eSt | sSt | wSt | neSt | seSt | swSt | nwSt | n2St | e2St | s2St | w2St) !== 0) {
                        const canon24 = canonicalDiamond24FromStates(nSt, eSt, sSt, wSt, neSt, seSt, swSt, nwSt, n2St, e2St, s2St, w2St);
                        diamondB[i] = Math.max(-64, Math.min(64, lookupDiamondBiasJS(shapeTbl, canon24)));
                    }
                }
            }

            const bouzyHp = (pts - komiPov) | 0;
            const isOpening = stoneCnt < N * 2;
            let bestLogit = -1000000;
            let bestSwing = -1000000;
            let tacCorr = 0;

            for (let m = 0; m < n2; m++) {
                const meta = cell[m];
                const col = meta & 3;
                const isLegal = (meta & 4) !== 0;
                const isTrueEye = (meta & 8) !== 0;
                const isOpenCorner = (meta & 16) !== 0;

                let swing = -1000000, vPlay = 0, vOpp = 0, tileOwn = col === 1 ? 128 : (col === 2 ? -128 : 0);

                if (col === 0 && isLegal) {
                    const r0 = (m / N) | 0;
                    const c0 = m % N;
                    let bbOwn = 0, bbOpp = 0, bbWall = 0, bbBigOwn = 0, bbBigOpp = 0;
                    for (let dr = 0; dr < 5; dr++) {
                        const rr = r0 + dr - 2;
                        for (let dc = 0; dc < 5; dc++) {
                            const cc = c0 + dc - 2;
                            const bit = (1 << (dr * 5 + dc)) >>> 0;
                            if (rr < 0 || rr >= N || cc < 0 || cc >= N) { bbWall = (bbWall | bit) >>> 0; continue; }
                            const gi = rr * N + cc;
                            const gc = cell[gi] & 3;
                            const gsz = Math.min(255, size[gi]);
                            if (gc === 1) {
                                bbOwn = (bbOwn | bit) >>> 0;
                                if (gsz >= 3) bbBigOwn = (bbBigOwn | bit) >>> 0;
                            } else if (gc === 2) {
                                bbOpp = (bbOpp | bit) >>> 0;
                                if (gsz >= 3) bbBigOpp = (bbBigOpp | bit) >>> 0;
                            }
                        }
                    }

                    if ((bbOwn | bbOpp) === 0) {
                        swing = 0; vPlay = 0; vOpp = 0; tileOwn = 0;
                    } else {
                        const empty0 = (MASK25 & ~(bbOwn | bbOpp | bbWall)) >>> 0;
                        let aOwn = 0, aOpp = 0, e1Own = 0, e1Opp = 0;
                        let ring = ((bbOwn | bbOpp) & RING_OUTER) >>> 0;
                        while (ring !== 0) {
                            const p = ctz32(ring);
                            const bit = (1 << p) >>> 0;
                            ring = (ring & ~bit) >>> 0;
                            const dr = (p / 5) | 0;
                            const dc = p % 5;
                            const gi = (r0 + dr - 2) * N + (c0 + dc - 2);
                            const glibs = Math.min(255, libs[gi]);
                            const isO = (bbOwn & bit) !== 0;
                            const g = flood5JS(bit, isO ? bbOwn : bbOpp);
                            const intLibs = popcnt32(dilate5JS(g) & empty0);
                            const extLibs = glibs > intLibs ? (glibs - intLibs) : 0;
                            if (extLibs >= 2) {
                                if (isO) aOwn = (aOwn | bit) >>> 0; else aOpp = (aOpp | bit) >>> 0;
                            } else if (extLibs === 1) {
                                if (isO) e1Own = (e1Own | bit) >>> 0; else e1Opp = (e1Opp | bit) >>> 0;
                            }
                        }

                        let openMask = 0;
                        if (r0 > 2) openMask |= 0x000001F;
                        if (r0 + 2 < N - 1) openMask |= 0x1F00000;
                        if (c0 > 2) openMask |= 0x0108421;
                        if (c0 + 2 < N - 1) openMask |= 0x1084210;
                        openMask = (openMask & ~bbWall) >>> 0;

                        const vStatic = eval5JS(bbOwn, bbOpp, bbWall, openMask, aOwn, aOpp, e1Own, e1Opp, bbBigOwn, bbBigOpp, 0);
                        const rootR = play5JS(12, bbOwn, bbOpp, bbWall, aOwn, aOpp, e1Own, e1Opp, bbBigOpp, 0);
                        if (!rootR.legal) {
                            swing = -1000000;
                        } else {
                            vPlay = quiesce5JS(rootR.own, rootR.opp, bbWall, openMask, aOwn, aOpp, e1Own, e1Opp, bbBigOwn, bbBigOpp, rootR.koBit, rootR.cap, true);
                            let oppAnswered = 0;
                            const oppPack = pickTop4Moves5JS(rootR.opp, rootR.own, bbWall, aOpp, aOwn, e1Opp, e1Own, rootR.koBit, CORE_3X3);
                            const oppCnt = (oppPack >>> 20) & 7;
                            for (let i1 = 0; i1 < oppCnt; i1++) {
                                const p1 = (oppPack >>> (i1 * 5)) & 31;
                                const mr1 = play5JS(p1, rootR.opp, rootR.own, bbWall, aOpp, aOwn, e1Opp, e1Own, bbBigOwn, rootR.koBit);
                                if (!mr1.legal) continue;
                                const o1 = mr1.opp, e1 = mr1.own, cd1 = rootR.cap - mr1.cap;
                                let bestOwn2 = quiesce5JS(o1, e1, bbWall, openMask, aOwn, aOpp, e1Own, e1Opp, bbBigOwn, bbBigOpp, mr1.koBit, cd1, false);
                                if (bestOwn2 < vPlay) {
                                    const own2Pack = pickTop4Moves5JS(o1, e1, bbWall, aOwn, aOpp, e1Own, e1Opp, mr1.koBit, CORE_3X3);
                                    const own2Cnt = Math.min(3, (own2Pack >>> 20) & 7);
                                    for (let i2 = 0; i2 < own2Cnt; i2++) {
                                        const p2 = (own2Pack >>> (i2 * 5)) & 31;
                                        const mr2 = play5JS(p2, o1, e1, bbWall, aOwn, aOpp, e1Own, e1Opp, bbBigOpp, mr1.koBit);
                                        if (!mr2.legal) continue;
                                        const sc2 = quiesce5JS(mr2.own, mr2.opp, bbWall, openMask, aOwn, aOpp, e1Own, e1Opp, bbBigOwn, bbBigOpp, mr2.koBit, cd1 + mr2.cap, false);
                                        if (sc2 > bestOwn2) bestOwn2 = sc2;
                                        if (bestOwn2 >= vPlay) break;
                                    }
                                }
                                if (bestOwn2 < vPlay) { vPlay = bestOwn2; oppAnswered = 1; }
                            }

                            vOpp = vStatic;
                            const crossMask = (CENTER_BIT | dilate5JS(CENTER_BIT)) >>> 0;
                            const opp0Pack = pickTop4Moves5JS(bbOpp, bbOwn, bbWall, aOpp, aOwn, e1Opp, e1Own, 0, crossMask);
                            const opp0Cnt = (opp0Pack >>> 20) & 7;
                            for (let j1 = 0; j1 <= opp0Cnt; j1++) {
                                const q1 = j1 === 0 ? 12 : ((opp0Pack >>> ((j1 - 1) * 5)) & 31);
                                if (j1 > 0 && q1 === 12) continue;
                                if ((((1 << q1) >>> 0) & crossMask) === 0) continue;
                                const mr1 = play5JS(q1, bbOpp, bbOwn, bbWall, aOpp, aOwn, e1Opp, e1Own, bbBigOwn, 0);
                                if (!mr1.legal) continue;
                                const o1 = mr1.opp, e1 = mr1.own, cd1 = -mr1.cap;
                                let bestOwn2 = quiesce5JS(o1, e1, bbWall, openMask, aOwn, aOpp, e1Own, e1Opp, bbBigOwn, bbBigOpp, mr1.koBit, cd1, false);
                                if (bestOwn2 < vOpp) {
                                    const own2Pack = pickTop4Moves5JS(o1, e1, bbWall, aOwn, aOpp, e1Own, e1Opp, mr1.koBit, CORE_3X3);
                                    const own2Cnt = Math.min(3, (own2Pack >>> 20) & 7);
                                    for (let j2 = 0; j2 < own2Cnt; j2++) {
                                        const q2 = (own2Pack >>> (j2 * 5)) & 31;
                                        const mr2 = play5JS(q2, o1, e1, bbWall, aOwn, aOpp, e1Own, e1Opp, bbBigOpp, mr1.koBit);
                                        if (!mr2.legal) continue;
                                        const sc2 = quiesce5JS(mr2.own, mr2.opp, bbWall, openMask, aOwn, aOpp, e1Own, e1Opp, bbBigOwn, bbBigOpp, mr2.koBit, cd1 + mr2.cap, false);
                                        if (sc2 > bestOwn2) bestOwn2 = sc2;
                                        if (bestOwn2 >= vOpp) break;
                                    }
                                }
                                if (bestOwn2 < vOpp) vOpp = bestOwn2;
                            }

                            const gainPlay = vPlay - vStatic;
                            const urgency = vStatic - vOpp;
                            const senteB = (oppAnswered !== 0 && gainPlay > 0) ? 3 : 0;
                            swing = gainPlay * 2 + urgency * 2 + senteB;
                            const eqMid = (vPlay + vOpp) >> 1;
                            tileOwn = Math.max(-128, Math.min(128, eqMid * 8));
                        }
                    }
                }

                if (readAux) {
                    let auxV = 0;
                    if (col === 1) auxV = inf2[m] >= 8 ? 128 : 112;
                    else if (col === 2) auxV = inf2[m] <= -8 ? -128 : -112;
                    else {
                        const bOwn = Math.max(-128, Math.min(128, (inf2[m] * 128) >> 5));
                        auxV = Math.max(-128, Math.min(128, (bOwn * 3 + tileOwn) >> 2));
                    }
                    auxPredsFlat[s * n2 + m] = auxV;
                }

                if (col !== 0 || !isLegal || swing <= -500000) {
                    polLogitsFlat[s * A + m] = -1000000;
                    continue;
                }

                const r = (m / N) | 0;
                const c = m % N;
                const ed = Math.min(Math.min(r, N - 1 - r), Math.min(c, N - 1 - c));
                let posB = 0;
                if (N >= 9) {
                    if (ed === 2) posB += 14;
                    else if (ed === 3) posB += 16;
                    else if (ed === 1) posB -= 4;
                    else if (ed === 0) posB -= 14;
                } else {
                    if (ed === 1) posB += 12;
                    else if (ed === 2) posB += 18;
                }
                if (isOpenCorner) posB += ((isOpening ? 42 : 18) * coW) >> 4;
                if (Math.abs(inf2[m]) < 12 && (Math.abs(inf2[m]) > 0 || isOpening)) posB += 10;
                else if (inf2[m] >= 20 && swing <= 4) posB -= (60 * ovW) >> 4;
                else if (inf2[m] <= -26 && swing <= 4) posB -= (45 * ovW) >> 4;
                if (prevMv >= 0 && prevMv < n2) {
                    const pr = (prevMv / N) | 0;
                    const pc = prevMv % N;
                    if (Math.abs(r - pr) + Math.abs(c - pc) <= 2 && swing > 4) posB += 12;
                }

                let chainB = 0;
                let capSz = 0, saveSz = 0, own2Sz = 0, opp2Sz = 0;
                const checkNb = (nb) => {
                    const nc = cell[nb] & 3;
                    const nl = Math.min(255, libs[nb]);
                    const ns = Math.min(255, size[nb]);
                    if (nc === 2 && nl === 1) { if (ns > capSz) capSz = ns; }
                    else if (nc === 1 && nl === 1) { if (ns > saveSz) saveSz = ns; }
                    else if (nc === 1 && nl === 2 && ns >= 3) { if (ns > own2Sz) own2Sz = ns; }
                    else if (nc === 2 && nl === 2 && ns >= 3) { if (ns > opp2Sz) opp2Sz = ns; }
                };
                if (r > 0) checkNb(m - N);
                if (r + 1 < N) checkNb(m + N);
                if (c > 0) checkNb(m - 1);
                if (c + 1 < N) checkNb(m + 1);
                if (capSz > 0) chainB += Math.min(16, capSz) * 14;
                if (saveSz > 0 && swing > 0) chainB += Math.min(16, saveSz) * 12;
                if (own2Sz > 0 && swing >= 0) chainB += Math.min(12, own2Sz) * 5;
                if (opp2Sz > 0 && swing >= 0) chainB += Math.min(12, opp2Sz) * 5;
                const chainScaled = (chainB * chW) >> 4;

                const shapeTotal = (shapeB[m] * shW + ((phaseB[m] * phW) >> 2) + ((diamondB[m] * diaW) >> 2)) | 0;
                let logit = (swing * swW + shapeTotal + posB * poW + chainScaled) | 0;
                if (isTrueEye && swing <= 8) logit -= 600;
                polLogitsFlat[s * A + m] = logit;
                if (logit > bestLogit) bestLogit = logit;
                if (swing > bestSwing) bestSwing = swing;
                if (vPlay - vOpp >= 8) {
                    tacCorr += Math.max(-6, Math.min(6, (vPlay + vOpp) >> 2));
                }
            }

            const passLogit = (bestSwing <= 0 && bestLogit < -40 && emptyCnt < ((n2 * 3) >> 3)) ? (bestLogit + 40) : -260;
            polLogitsFlat[s * A + n2] = passLogit;

            const tacAdj = Math.max(-24, Math.min(24, tacCorr >> 2));
            const effHp = (bouzyHp + tacAdj) | 0;
            const baseKnee = N >= 19 ? 56 : (N >= 9 ? 32 : 16);
            const knee = Math.max(8, (baseKnee * vkS) >> 4);
            const denom = Math.abs(effHp) + knee;
            const num = Math.abs(effHp) * 512;
            const q = Math.trunc(num / denom);
            valPreds[s] = Math.max(-512, Math.min(512, effHp < 0 ? -q : q));
        }

        return { polLogitsFlat, valPreds, auxPredsFlat, inferMs: performance.now() - t0 };
    }

    async inferBatch(samples, opts = {}) {
        return this.evaluateBatch(samples, opts);
    }

    /**
     * Direct 0-MCTS standalone move selection on a GoBoardNxN instance (pure QCSP play).
     */
    async selectBestMove(board, historySet = null) {
        const N = board.N;
        const n2 = N * N;
        const { polLogitsFlat, valPreds } = await this.evaluateBatch([board], { boardSize: N });
        const tac = board.scoreTacticalMoves(historySet);
        let bestM = board.passMove;
        let bestS = polLogitsFlat[n2];
        for (let m = 0; m < n2; m++) {
            if (tac[m] <= -500000) continue;
            if (polLogitsFlat[m] > bestS) {
                bestS = polLogitsFlat[m];
                bestM = m;
            }
        }
        return { move: bestM, score: bestS, valPred: valPreds[0] };
    }

    destroy() {}
}

// ---------------------------------------------------------------------------
// 6. WebGPU Engine (`GoTiledQCSPWebGPU`)
// ---------------------------------------------------------------------------

export class GoTiledQCSPWebGPU {
    constructor(device, config = {}, shapeTable = null) {
        this.device = device;
        this.config = { ...DEFAULT_TILED_QCSP_CONFIG, ...config };
        this.N = this.config.boardSize | 0;
        this._pipelines = null;
        this._buffers = null;
        this._capB = 0;

        if (shapeTable) {
            this.shapeTable = ensureUnifiedQcspTable(shapeTable);
            const tStats = summarizeQcspTableStats(this.shapeTable);
            this.imprintStats = {
                endgamesGenerated: this.config.imprintEndgames | 0,
                boardSize: this.config.imprintBoardSize | 0,
                imprintedPatterns: tStats.nonZeroWeights,
                base3x3Active: tStats.base3x3Active,
                phase3x3Active: tStats.phase3x3Active,
                diamond12Active: tStats.diamond12Active,
                imprintMs: 0,
                fromCheckpoint: true
            };
        } else {
            // Deterministic synthetic Golden-Angle 50/50 endgame imprinting
            const t0 = performance.now();
            const endgames = generateGoldenAngleEndgames({
                count: this.config.imprintEndgames,
                boardSize: this.config.imprintBoardSize,
                seed: this.config.imprintSeed
            });
            this.shapeTable = imprintGoldenAngleShapeTable(endgames);
            const tStats = summarizeQcspTableStats(this.shapeTable);
            this.imprintStats = {
                endgamesGenerated: endgames.length,
                boardSize: this.config.imprintBoardSize,
                imprintedPatterns: tStats.nonZeroWeights,
                base3x3Active: tStats.base3x3Active,
                phase3x3Active: tStats.phase3x3Active,
                diamond12Active: tStats.diamond12Active,
                imprintMs: +(performance.now() - t0).toFixed(1)
            };
        }
    }

    static async fromCheckpoint(device, checkpoint, topology = null, configOverride = {}) {
        const { shapeTable, config } = decodeQcspShapeTableFromCheckpoint(checkpoint);
        const merged = { ...config, ...configOverride };
        if (topology && topology.gridSize) merged.boardSize = topology.gridSize | 0;
        else if (topology && topology.numNodes) merged.boardSize = Math.round(Math.sqrt(topology.numNodes)) | 0;
        const engine = new GoTiledQCSPWebGPU(device, merged, shapeTable);
        await engine.initPipelines();
        return engine;
    }

    async exportCheckpoint(meta = {}) {
        return buildQcspCheckpoint(this.shapeTable, this.config, {
            imprintStats: this.imprintStats,
            ...meta
        });
    }

    updateShapeTable(shapeTable, configOverride = {}) {
        if (shapeTable) {
            this.shapeTable = ensureUnifiedQcspTable(shapeTable);
            const tStats = summarizeQcspTableStats(this.shapeTable);
            if (this.imprintStats) {
                this.imprintStats.imprintedPatterns = tStats.nonZeroWeights;
                this.imprintStats.base3x3Active = tStats.base3x3Active;
                this.imprintStats.phase3x3Active = tStats.phase3x3Active;
                this.imprintStats.diamond12Active = tStats.diamond12Active;
            }
            if (this._shapeBuf) {
                this.device.queue.writeBuffer(this._shapeBuf, 0, this.shapeTable);
            }
        }
        Object.assign(this.config, configOverride);
    }

    async initPipelines() {
        if (this._pipelines) return;
        const dev = this.device;
        const mod = dev.createShaderModule({ code: WGSL_TILED_QCSP });
        const bgl = dev.createBindGroupLayout({
            entries: [
                { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
                { binding: 1, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
                { binding: 2, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
                { binding: 3, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
                { binding: 4, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } },
                { binding: 5, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'storage' } }
            ]
        });
        const pl = dev.createPipelineLayout({ bindGroupLayouts: [bgl] });
        const mk = (entryPoint) => dev.createComputePipeline({
            layout: pl,
            compute: { module: mod, entryPoint }
        });
        this._pipelines = {
            bgl,
            prep: mk('qcsp_board_prep'),
            search: mk('qcsp_tiled_5x5_search'),
            agg: mk('qcsp_global_aggregate')
        };

        const shapeBuf = dev.createBuffer({
            size: this.shapeTable.byteLength,
            usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
        });
        dev.queue.writeBuffer(shapeBuf, 0, this.shapeTable);
        this._shapeBuf = shapeBuf;
        this._ensureCapacity(Math.min(256, Math.max(32, this.config.maxEvalChunk | 0)));
    }

    _ensureCapacity(reqB) {
        if (this._buffers && reqB <= this._capB) return;
        const dev = this.device;
        if (this._buffers) {
            this._buffers.paramsBuf.destroy();
            this._buffers.boardBuf.destroy();
            this._buffers.prepBuf.destroy();
            this._buffers.tileBuf.destroy();
            this._buffers.outBuf.destroy();
            this._buffers.readBuf.destroy();
        }
        const capB = Math.max(32, reqB | 0);
        const mk = (bytes, usage) => dev.createBuffer({ size: Math.max(16, (bytes + 15) & ~15), usage });
        const paramsBuf = mk(64, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST);
        const boardBuf = mk(capB * QCSP_BOARD_STRIDE * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        const prepBuf = mk(capB * 1448 * 4, GPUBufferUsage.STORAGE);
        const tileBuf = mk(capB * 1444 * 4, GPUBufferUsage.STORAGE);
        const maxOutWords = capB * (QCSP_MAX_CELLS + 1 + 1 + QCSP_MAX_CELLS);
        const outBuf = mk(maxOutWords * 4, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
        const readBuf = mk(maxOutWords * 4, GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ);

        const bg = dev.createBindGroup({
            layout: this._pipelines.bgl,
            entries: [
                { binding: 0, resource: { buffer: paramsBuf } },
                { binding: 1, resource: { buffer: boardBuf } },
                { binding: 2, resource: { buffer: this._shapeBuf } },
                { binding: 3, resource: { buffer: prepBuf } },
                { binding: 4, resource: { buffer: tileBuf } },
                { binding: 5, resource: { buffer: outBuf } }
            ]
        });

        this._buffers = { paramsBuf, boardBuf, prepBuf, tileBuf, outBuf, readBuf, bg };
        this._capB = capB;
    }

    setBoardSize(boardSize) {
        this.N = boardSize | 0;
        this.config.boardSize = this.N;
    }

    async swapTopologyInference(topology, configOverride = {}) {
        Object.assign(this.config, configOverride);
        if (topology && topology.gridSize) this.N = topology.gridSize | 0;
        else if (topology && topology.numNodes) this.N = Math.round(Math.sqrt(topology.numNodes)) | 0;
    }

    async evaluateBatch(samples, { readAux = false, boardSize = null } = {}) {
        if (!samples || samples.length === 0) {
            return { polLogitsFlat: new Int32Array(0), valPreds: new Int32Array(0), auxPredsFlat: null, inferMs: 0 };
        }
        if (!this._pipelines) await this.initPipelines();

        const t0 = performance.now();
        const firstFeats = samples[0].nodeFeats || samples[0].featMasks || samples[0].cells;
        const N = boardSize || (firstFeats ? Math.round(Math.sqrt(firstFeats.length)) : this.N);
        const n2 = N * N;
        const A = n2 + 1;
        const total = samples.length;
        const chunkMax = Math.max(16, this.config.maxEvalChunk | 0);
        this._ensureCapacity(Math.min(total, chunkMax));

        const polLogitsFlat = new Int32Array(total * A);
        const valPreds = new Int32Array(total);
        const auxPredsFlat = readAux ? new Int32Array(total * n2) : null;

        const dev = this.device;
        const p = this._pipelines;
        const b = this._buffers;
        const paramsHost = new Int32Array(16);
        const paramsU32 = new Uint32Array(paramsHost.buffer);

        for (let start = 0; start < total; start += chunkMax) {
            const curB = Math.min(chunkMax, total - start);
            const slice = (start === 0 && curB === total) ? samples : samples.slice(start, start + curB);
            const packed = packQcspBatch(slice, N);

            paramsU32[0] = curB >>> 0;
            paramsU32[1] = N >>> 0;
            paramsU32[2] = n2 >>> 0;
            paramsHost[3] = defaultKomiHalfPts(N) | 0;
            paramsHost[4] = this.config.swingWeight | 0;
            paramsHost[5] = this.config.shapeWeight | 0;
            paramsHost[6] = this.config.posWeight | 0;
            paramsHost[7] = (this.config.chainWeight ?? 16) | 0;
            paramsHost[8] = (this.config.cornerWeight ?? 16) | 0;
            paramsHost[9] = (this.config.overplayWeight ?? 16) | 0;
            paramsHost[10] = (this.config.valKneeScale ?? 16) | 0;
            paramsHost[11] = (this.config.diamondWeight ?? 12) | 0;
            paramsHost[12] = (this.config.phaseWeight ?? 8) | 0;
            paramsU32[13] = 0;
            paramsU32[14] = 0;
            paramsU32[15] = 0;

            dev.queue.writeBuffer(b.paramsBuf, 0, paramsU32);
            dev.queue.writeBuffer(b.boardBuf, 0, packed);

            const enc = dev.createCommandEncoder();
            const pass = enc.beginComputePass();
            pass.setBindGroup(0, b.bg);

            // Pass 1: Global chains + Bouzy + 3x3 Golden-Angle shape lookup
            pass.setPipeline(p.prep);
            pass.dispatchWorkgroups(curB, 1, 1);

            // Pass 2: Parallel 5x5 adversarial bitboard QCSP per (board, move)
            pass.setPipeline(p.search);
            pass.dispatchWorkgroups(Math.ceil(n2 / 64), curB, 1);

            // Pass 3: Global policy, value, ownership aggregation
            pass.setPipeline(p.agg);
            pass.dispatchWorkgroups(curB, 1, 1);
            pass.end();

            const outWords = curB * (A + 1 + (readAux ? n2 : 0));
            const outBytes = outWords * 4;
            enc.copyBufferToBuffer(b.outBuf, 0, b.readBuf, 0, outBytes);
            dev.queue.submit([enc.finish()]);

            await b.readBuf.mapAsync(GPUMapMode.READ, 0, outBytes);
            const mapped = new Int32Array(b.readBuf.getMappedRange(0, outBytes));
            const polLen = curB * A;
            polLogitsFlat.set(mapped.subarray(0, polLen), start * A);
            valPreds.set(mapped.subarray(polLen, polLen + curB), start);
            if (readAux) {
                auxPredsFlat.set(mapped.subarray(polLen + curB, polLen + curB + curB * n2), start * n2);
            }
            b.readBuf.unmap();
        }

        return { polLogitsFlat, valPreds, auxPredsFlat, inferMs: performance.now() - t0 };
    }

    async inferBatch(samples, opts = {}) {
        return this.evaluateBatch(samples, opts);
    }

    /**
     * Direct 0-MCTS standalone move selection on a GoBoardNxN instance (pure GPU QCSP play).
     */
    async selectBestMove(board, historySet = null) {
        const N = board.N;
        const n2 = N * N;
        const { polLogitsFlat, valPreds } = await this.evaluateBatch([board], { boardSize: N });
        const tac = board.scoreTacticalMoves(historySet);
        let bestM = board.passMove;
        let bestS = polLogitsFlat[n2];
        for (let m = 0; m < n2; m++) {
            if (tac[m] <= -500000) continue;
            if (polLogitsFlat[m] > bestS) {
                bestS = polLogitsFlat[m];
                bestM = m;
            }
        }
        return { move: bestM, score: bestS, valPred: valPreds[0] };
    }

    createCPUMirror() {
        return new GoTiledQCSPCPUInference({ ...this.config }, this.shapeTable);
    }

    destroy() {
        if (this._buffers) {
            this._buffers.paramsBuf.destroy();
            this._buffers.boardBuf.destroy();
            this._buffers.prepBuf.destroy();
            this._buffers.tileBuf.destroy();
            this._buffers.outBuf.destroy();
            this._buffers.readBuf.destroy();
            this._buffers = null;
        }
        if (this._shapeBuf) {
            this._shapeBuf.destroy();
            this._shapeBuf = null;
        }
    }
}
