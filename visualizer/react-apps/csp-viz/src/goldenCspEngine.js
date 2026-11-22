/**
 * Browser UI Adapter for the Unified Golden State-Space CSP Visualizer (`csp-viz`)
 *
 * Re-exports the canonical pure-integer engine from `deep_learning/GoldenCSP.js`
 * and provides UI-specific puzzle/board generators and presets.
 */

import {
  FIB_BIG,
  F_C,
  F_B,
  F_A,
  GoldenIntRNG,
  packStateWord,
  extractFixed,
  extractSampled,
  extractRay,
  cellCollisionEnergy,
  addFixedWord,
  removeFixedWord,
  evaluateBoardStateWords,
  induceBlindExclusionGraph,
  extractCliquesOfSize,
  boardRayKey,
  induceForbiddenRelations,
  compileProjectionOperator,
  solveGoldenStateWordCSP,
  solveMazeGoldenCooling,
  evalLogicTruthBit,
  evaluateLogicLoopTrace,
  getBadDemoPathway,
  synthesizeLogicLoopModel,
} from '../../../../deep_learning/GoldenCSP.js'

export {
  FIB_BIG,
  F_C,
  F_B,
  F_A,
  GoldenIntRNG,
  packStateWord,
  extractFixed,
  extractSampled,
  extractRay,
  cellCollisionEnergy,
  addFixedWord,
  removeFixedWord,
  evaluateBoardStateWords,
  induceBlindExclusionGraph,
  extractCliquesOfSize,
  boardRayKey,
  induceForbiddenRelations,
  compileProjectionOperator,
  solveGoldenStateWordCSP,
  solveMazeGoldenCooling,
  evalLogicTruthBit,
  evaluateLogicLoopTrace,
  getBadDemoPathway,
  synthesizeLogicLoopModel,
}

// ---------------------------------------------------------------------------
// UI-Specific Domain Generators & Presets (Sudoku, N-Queens, Graph, Maze)
// ---------------------------------------------------------------------------

export function sudokuGlyph(val0, N) {
  if (val0 < 0) return ''
  const v = val0 + 1
  if (N <= 9) return String(v)
  if (N <= 35) {
    return v <= 9 ? String(v) : String.fromCharCode(55 + v)
  }
  return String(v)
}

export function parseSudokuGlyph(str, N) {
  const s = str.trim().toUpperCase()
  if (!s || s === '.' || s === '0') return -1
  if (/^\d+$/.test(s)) {
    const v = Number(s)
    return v >= 1 && v <= N ? v - 1 : -1
  }
  if (s.length === 1 && s >= 'A' && s <= 'Z') {
    const v = s.charCodeAt(0) - 55
    return v >= 1 && v <= N ? v - 1 : -1
  }
  return -1
}

export function generateRandomValidSudoku(B, rng) {
  const N = B * B
  const digits = Array.from({ length: N }, (_, i) => i)
  for (let i = N - 1; i > 0; i--) {
    const j = rng.nextMod(i + 1)
    const t = digits[i]; digits[i] = digits[j]; digits[j] = t
  }
  const bands = Array.from({ length: B }, (_, i) => i)
  for (let i = B - 1; i > 0; i--) {
    const j = rng.nextMod(i + 1)
    const t = bands[i]; bands[i] = bands[j]; bands[j] = t
  }
  const rowOrder = []
  for (const band of bands) {
    const rows = Array.from({ length: B }, (_, i) => band * B + i)
    for (let i = B - 1; i > 0; i--) {
      const j = rng.nextMod(i + 1)
      const t = rows[i]; rows[i] = rows[j]; rows[j] = t
    }
    rowOrder.push(...rows)
  }
  const stacks = Array.from({ length: B }, (_, i) => i)
  for (let i = B - 1; i > 0; i--) {
    const j = rng.nextMod(i + 1)
    const t = stacks[i]; stacks[i] = stacks[j]; stacks[j] = t
  }
  const colOrder = []
  for (const stack of stacks) {
    const cols = Array.from({ length: B }, (_, i) => stack * B + i)
    for (let i = B - 1; i > 0; i--) {
      const j = rng.nextMod(i + 1)
      const t = cols[i]; cols[i] = cols[j]; cols[j] = t
    }
    colOrder.push(...cols)
  }
  const transpose = rng.nextMod(2) === 1
  const board = new Int32Array(N * N)
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const rr = rowOrder[r]
      const cc = colOrder[c]
      const baseVal = ((rr % B) * B + ((rr / B) | 0) + cc) % N
      const idx = transpose ? c * N + r : r * N + c
      board[idx] = digits[baseVal]
    }
  }
  return board
}

export function induceSudokuModel(B, mode = 'auto', seed = 9001) {
  const N = B * B
  const numNodes = N * N
  const t0 = performance.now()
  const useBlind = mode === 'blind' || (mode === 'auto' && B <= 4)

  if (useBlind) {
    const rng = new GoldenIntRNG(seed + B * 1337)
    const trainCount = Math.min(450, Math.max(80, Math.ceil(Math.log(1e-5) / Math.log((N - 1) / N))))
    const seqs = Array.from({ length: trainCount }, () => generateRandomValidSudoku(B, rng))
    const { peers, totalEdges } = induceBlindExclusionGraph(numNodes, seqs)
    const cliques = extractCliquesOfSize(numNodes, peers, N)
    return {
      B,
      N,
      numNodes,
      peers,
      cliques,
      totalEdges,
      method: `Blind Flat-Token (${trainCount} boards, 0 prior)`,
      ms: performance.now() - t0,
    }
  }

  const rng = new GoldenIntRNG(seed + B * 777)
  const sample = generateRandomValidSudoku(B, rng)
  const relKey = (a, b) => {
    const r1 = (a / N) | 0, c1 = a % N
    const r2 = (b / N) | 0, c2 = b % N
    const sameR = r1 === r2 ? 1 : 0
    const sameC = c1 === c2 ? 1 : 0
    const sameB = ((r1 / B) | 0) === ((r2 / B) | 0) && ((c1 / B) | 0) === ((c2 / B) | 0) ? 1 : 0
    return `${sameR}${sameC}${sameB}`
  }
  const seen = new Set(['000', '100', '010', '001', '101', '011'])
  const cooccur = new Set()
  const buckets = Array.from({ length: N }, () => [])
  for (let i = 0; i < numNodes; i++) buckets[sample[i]].push(i)
  for (let d = 0; d < N; d++) {
    const list = buckets[d]
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        cooccur.add(relKey(list[i], list[j]))
      }
    }
  }
  const forbidden = new Set([...seen].filter((k) => !cooccur.has(k)))

  const peers = new Array(numNodes)
  let totalEdges = 0
  for (let a = 0; a < numNodes; a++) {
    const r1 = (a / N) | 0, c1 = a % N
    const br = ((r1 / B) | 0) * B, bc = ((c1 / B) | 0) * B
    const set = new Set()
    if (forbidden.has('100')) for (let c = 0; c < N; c++) if (c !== c1) set.add(r1 * N + c)
    if (forbidden.has('010')) for (let r = 0; r < N; r++) if (r !== r1) set.add(r * N + c1)
    if (forbidden.has('001')) {
      for (let dr = 0; dr < B; dr++) {
        for (let dc = 0; dc < B; dc++) {
          const idx = (br + dr) * N + (bc + dc)
          if (idx !== a) set.add(idx)
        }
      }
    }
    peers[a] = Int32Array.from(set)
    totalEdges += peers[a].length
  }

  const cliques = []
  for (let r = 0; r < N; r++) cliques.push(Int32Array.from({ length: N }, (_, c) => r * N + c))
  for (let c = 0; c < N; c++) cliques.push(Int32Array.from({ length: N }, (_, r) => r * N + c))
  for (let br = 0; br < B; br++) {
    for (let bc = 0; bc < B; bc++) {
      const box = []
      for (let dr = 0; dr < B; dr++) {
        for (let dc = 0; dc < B; dc++) box.push((br * B + dr) * N + (bc * B + dc))
      }
      cliques.push(Int32Array.from(box))
    }
  }

  return {
    B,
    N,
    numNodes,
    peers,
    cliques,
    totalEdges,
    method: `Relational Zero-Co-Occurrence (${forbidden.size} induced keys, 1 board)`,
    ms: performance.now() - t0,
  }
}

export const SUDOKU_PRESETS_9X9 = [
  {
    name: 'Sudoku-Extreme (Rating 60)',
    puzzle: '.....8..1.6.9..2...4.52.9..4..6......9..45..6....924..9......7........3.35.2..6..',
  },
  {
    name: '17-Clue Minimal Hard',
    puzzle: '000000010400000000020000000000050407008000300001090000300400200050100000000806000',
  },
  {
    name: 'Arto Inkala Hardest',
    puzzle: '800000000003600000070090200050007000000045700000100030001000068008500010090000400',
  },
]

export function generateSudokuPuzzle(B, emptyRatio = 0.55, seed = 101) {
  const N = B * B
  const rng = new GoldenIntRNG(seed)
  const full = generateRandomValidSudoku(B, rng)
  const grid = new Int32Array(full)
  const total = N * N
  const idxs = Array.from({ length: total }, (_, i) => i)
  for (let i = total - 1; i > 0; i--) {
    const j = rng.nextMod(i + 1)
    const t = idxs[i]; idxs[i] = idxs[j]; idxs[j] = t
  }
  const blanks = Math.floor(total * emptyRatio)
  for (let k = 0; k < blanks; k++) grid[idxs[k]] = -1
  return grid
}

let cachedNQueensRays = null
export function induceNQueensModel(N) {
  const t0 = performance.now()
  if (!cachedNQueensRays) {
    const sols = []
    const cols = new Int32Array(8)
    const uC = new Uint8Array(8), uD1 = new Uint8Array(16), uD2 = new Uint8Array(16)
    const bt = (r) => {
      if (sols.length >= 92) return
      if (r === 8) { sols.push(Array.from(cols)); return }
      for (let c = 0; c < 8; c++) {
        if (uC[c] || uD1[r - c + 8] || uD2[r + c]) continue
        cols[r] = c; uC[c] = uD1[r - c + 8] = uD2[r + c] = 1
        bt(r + 1)
        uC[c] = uD1[r - c + 8] = uD2[r + c] = 0
      }
    }
    bt(0)
    const train = sols.filter((_, i) => i % 2 === 0).map((rowCols) => ({
      allNodes: 64,
      activeSlots: rowCols.map((c, r) => ({ node: r * 8 + c, ch: 0 })),
      relKey: (a, b) => boardRayKey((a / 8) | 0, a % 8, (b / 8) | 0, b % 8),
    }))
    cachedNQueensRays = induceForbiddenRelations(train, 200)
  }

  const numNodes = N * N
  const relKeyFn = (a, b) => boardRayKey((a / N) | 0, a % N, (b / N) | 0, b % N)
  const { peers, totalEdges } = compileProjectionOperator(numNodes, relKeyFn, cachedNQueensRays.forbidden)
  return {
    N,
    numNodes,
    peers,
    totalEdges,
    inducedRays: [...cachedNQueensRays.forbidden],
    method: `Zero-Shot Ray Transfer (8x8 induced -> ${N}x${N})`,
    ms: performance.now() - t0,
  }
}

export function buildNQueensProblem(N, fixedQueens, peers) {
  const fixedRows = new Set(fixedQueens.map(([r]) => r))
  const fixedSlots = fixedQueens.map(([r, c]) => ({ node: r * N + c, ch: 0 }))
  const mutableGroups = []
  for (let r = 0; r < N; r++) {
    if (fixedRows.has(r)) continue
    const g = []
    for (let c = 0; c < N; c++) g.push({ node: r * N + c, ch: 0 })
    mutableGroups.push(g)
  }
  return { numNodes: N * N, numChannels: 1, peers, cliques: null, fixedSlots, mutableGroups }
}

export function generateGraphColoringInstance(preset = 'petersen', numVertices = 10, seed = 303) {
  const t0 = performance.now()
  let V = numVertices
  let edges = []
  let layout = []

  if (preset === 'petersen') {
    V = 10
    edges = [
      [0, 1], [1, 2], [2, 3], [3, 4], [4, 0],
      [5, 7], [7, 9], [9, 6], [6, 8], [8, 5],
      [0, 5], [1, 6], [2, 7], [3, 8], [4, 9],
    ]
    for (let i = 0; i < 5; i++) {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / 5
      layout.push([0.5 + 0.42 * Math.cos(ang), 0.5 + 0.42 * Math.sin(ang)])
    }
    for (let i = 0; i < 5; i++) {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / 5
      layout.push([0.5 + 0.2 * Math.cos(ang), 0.5 + 0.2 * Math.sin(ang)])
    }
  } else {
    const rng = new GoldenIntRNG(seed)
    const part = Array.from({ length: V }, (_, i) => i % 3)
    for (let i = V - 1; i > 0; i--) {
      const j = rng.nextMod(i + 1)
      const t = part[i]; part[i] = part[j]; part[j] = t
    }
    const edgeProb = Math.min(65, Math.max(25, Math.round(450 / V)))
    for (let u = 0; u < V; u++) {
      for (let v = u + 1; v < V; v++) {
        if (part[u] !== part[v] && rng.nextMod(100) < edgeProb) {
          edges.push([u, v])
        }
      }
    }
    for (let i = 0; i < V; i++) {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / V
      layout.push([0.5 + 0.4 * Math.cos(ang), 0.5 + 0.4 * Math.sin(ang)])
    }
  }

  const adj = Array.from({ length: V }, () => [])
  for (const [u, v] of edges) {
    adj[u].push(v)
    adj[v].push(u)
  }
  const peers = adj.map((list) => Int32Array.from(list))
  return {
    V,
    edges,
    layout,
    peers,
    totalEdges: edges.length * 2,
    method: `Zero-Shot Edge Exclusion (8-vertex induced -> ${V}-vertex)`,
    ms: performance.now() - t0,
  }
}

export function generateMazeGrid(N = 21, braidPct = 15, seed = 505) {
  const size = N % 2 === 0 ? N + 1 : N
  const rng = new GoldenIntRNG(seed)
  const grid = new Array(size * size).fill('#')

  const stack = [[1, 1]]
  grid[1 * size + 1] = ' '
  const dirs = [[0, 2], [2, 0], [0, -2], [-2, 0]]
  while (stack.length > 0) {
    const [r, c] = stack[stack.length - 1]
    const cand = []
    for (const [dr, dc] of dirs) {
      const nr = r + dr, nc = c + dc
      if (nr > 0 && nr < size - 1 && nc > 0 && nc < size - 1 && grid[nr * size + nc] === '#') {
        cand.push([nr, nc, r + dr / 2, c + dc / 2])
      }
    }
    if (cand.length === 0) {
      stack.pop()
    } else {
      const [nr, nc, mr, mc] = cand[rng.nextMod(cand.length)]
      grid[mr * size + mc] = ' '
      grid[nr * size + nc] = ' '
      stack.push([nr, nc])
    }
  }

  for (let r = 1; r < size - 1; r++) {
    for (let c = 1; c < size - 1; c++) {
      if (grid[r * size + c] === '#' && rng.nextMod(100) < braidPct) {
        const horiz = grid[r * size + (c - 1)] === ' ' && grid[r * size + (c + 1)] === ' '
        const vert = grid[(r - 1) * size + c] === ' ' && grid[(r + 1) * size + c] === ' '
        if (horiz || vert) grid[r * size + c] = ' '
      }
    }
  }

  grid[1 * size + 1] = 'S'
  grid[(size - 2) * size + (size - 2)] = 'G'
  return { size, grid }
}
