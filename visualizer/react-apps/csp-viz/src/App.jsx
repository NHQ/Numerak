import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import {
  F_A,
  F_B,
  F_C,
  cellCollisionEnergy,
  evaluateBoardStateWords,
  solveGoldenStateWordCSP,
  sudokuGlyph,
  parseSudokuGlyph,
  induceSudokuModel,
  generateSudokuPuzzle,
  SUDOKU_PRESETS_9X9,
  induceNQueensModel,
  buildNQueensProblem,
  generateGraphColoringInstance,
  generateMazeGrid,
  solveMazeGoldenCooling,
  synthesizeLogicLoopModel,
  evaluateLogicLoopTrace,
  getBadDemoPathway,
} from './goldenCspEngine.js'

const SUPPORTS_INTEREST_FOR = (
  typeof HTMLButtonElement !== 'undefined' &&
  'interestForElement' in HTMLButtonElement.prototype
)

const SUPPORTS_CSS_ANCHOR = (
  typeof document !== 'undefined' &&
  'anchorName' in document.documentElement.style
)

const SUPPORTS_POPOVER_HINT = (() => {
  if (typeof document === 'undefined') return false
  try {
    const el = document.createElement('div')
    el.setAttribute('popover', 'hint')
    return el.popover === 'hint'
  } catch {
    return false
  }
})()

/**
 * Accessible Top-Layer Help Tooltip (`?`).
 * Uses native `popover="hint"` + `interestfor` + CSS Anchor Positioning where supported,
 * with WCAG 1.4.13 JS fallback.
 */
function HelpTip({ id, title, children }) {
  const btnRef = useRef(null)
  const popRef = useRef(null)
  const hideTimerRef = useRef(null)
  const [jsPos, setJsPos] = useState(null)

  const clearHideTimer = () => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
  }

  const updateFallbackPosition = useCallback(() => {
    if (SUPPORTS_CSS_ANCHOR || !btnRef.current || !popRef.current) return
    const rect = btnRef.current.getBoundingClientRect()
    const popRect = popRef.current.getBoundingClientRect()
    const popW = popRect.width || 280
    const popH = popRect.height || 100
    const vw = window.innerWidth
    const vh = window.innerHeight

    let left = rect.left + rect.width / 2 - popW / 2
    left = Math.max(10, Math.min(vw - popW - 10, left))
    let top = rect.bottom + 7
    if (top + popH > vh - 10 && rect.top - popH - 7 > 8) {
      top = rect.top - popH - 7
    }
    setJsPos({ top: Math.round(top), left: Math.round(left) })
  }, [])

  const openTip = useCallback(() => {
    if (SUPPORTS_INTEREST_FOR) return
    clearHideTimer()
    const pop = popRef.current
    if (!pop) return
    try {
      if (!pop.matches(':popover-open')) pop.showPopover()
      requestAnimationFrame(updateFallbackPosition)
    } catch {
      // Ignore unmounted state
    }
  }, [updateFallbackPosition])

  const scheduleCloseTip = useCallback(() => {
    if (SUPPORTS_INTEREST_FOR) return
    clearHideTimer()
    hideTimerRef.current = setTimeout(() => {
      try {
        if (popRef.current?.matches(':popover-open')) popRef.current.hidePopover()
      } catch {
        // Ignore
      }
    }, 140)
  }, [])

  useEffect(() => {
    if (SUPPORTS_INTEREST_FOR) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && popRef.current?.matches(':popover-open')) {
        e.stopPropagation()
        clearHideTimer()
        try { popRef.current.hidePopover() } catch { /* ignore */ }
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      clearHideTimer()
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [])

  const triggerProps = SUPPORTS_INTEREST_FOR
    ? { interestfor: id }
    : {
        'aria-describedby': id,
        onPointerEnter: openTip,
        onPointerLeave: scheduleCloseTip,
        onFocus: openTip,
        onBlur: scheduleCloseTip,
        onClick: (e) => {
          e.preventDefault()
          e.stopPropagation()
          if (popRef.current?.matches(':popover-open')) {
            clearHideTimer()
            try { popRef.current.hidePopover() } catch { /* ignore */ }
          } else {
            openTip()
          }
        },
      }

  const anchorName = `--csp-tip-${id}`

  return (
    <span className="csp-helptip-wrap">
      <button
        ref={btnRef}
        type="button"
        className="csp-helptip-btn"
        aria-label={title ? `Help: ${title}` : 'Help'}
        style={SUPPORTS_CSS_ANCHOR ? { anchorName } : undefined}
        {...triggerProps}
      >
        ?
      </button>
      <div
        ref={popRef}
        id={id}
        role="tooltip"
        popover={SUPPORTS_POPOVER_HINT ? 'hint' : 'manual'}
        className={`csp-helptip-pop ${SUPPORTS_CSS_ANCHOR ? 'uses-anchor' : 'uses-js-pos'}`}
        style={
          SUPPORTS_CSS_ANCHOR
            ? { positionAnchor: anchorName }
            : jsPos
              ? { top: `${jsPos.top}px`, left: `${jsPos.left}px` }
              : undefined
        }
        onPointerEnter={SUPPORTS_INTEREST_FOR ? undefined : clearHideTimer}
        onPointerLeave={SUPPORTS_INTEREST_FOR ? undefined : scheduleCloseTip}
      >
        {title && <div className="csp-helptip-title">{title}</div>}
        <div className="csp-helptip-body">{children}</div>
      </div>
    </span>
  )
}

// ---------------------------------------------------------------------------
// High-DPI Canvas Renderer for Large Sudoku Grids (N >= 25: 25x25, 36x36, 49x49)
// ---------------------------------------------------------------------------

function LargeSudokuCanvas({
  B,
  N,
  clues,
  solution,
  evalState,
  heatmapMode,
  selectedCell,
  selectedPeerSet,
  onSelectCell,
}) {
  const canvasRef = useRef(null)
  const displaySize = 560

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = displaySize * dpr
    canvas.height = displaySize * dpr
    const ctx = canvas.getContext('2d')
    ctx.scale(dpr, dpr)

    const cellPx = displaySize / N
    ctx.fillStyle = '#090d14'
    ctx.fillRect(0, 0, displaySize, displaySize)

    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const idx = r * N + c
        const x = c * cellPx
        const y = r * cellPx
        const isClue = clues[idx] >= 0
        const hasSol = solution && solution[idx] >= 0
        const isCollision = evalState.nodeCollisions[idx] === 1
        const cool = evalState.coolCounts[idx]

        let bg = '#0d1117'
        if (heatmapMode === 'hotness') {
          if (isCollision) bg = 'rgba(248, 81, 73, 0.55)'
          else if (!isClue && !hasSol && cool === 1) bg = 'rgba(242, 204, 96, 0.36)'
          else if (!isClue && !hasSol) {
            const heat = Math.max(0, Math.min(1, 1 - cool / N))
            bg = `rgba(56, 139, 253, ${(0.08 + heat * 0.32).toFixed(2)})`
          } else if (isClue) {
            bg = 'rgba(188, 140, 255, 0.22)'
          } else if (hasSol) {
            bg = 'rgba(63, 185, 80, 0.16)'
          }
        } else if (heatmapMode === 'rays') {
          if (idx === selectedCell) bg = 'rgba(242, 204, 96, 0.38)'
          else if (selectedPeerSet.has(idx)) bg = 'rgba(88, 166, 255, 0.24)'
          else if (isClue) bg = 'rgba(188, 140, 255, 0.14)'
        } else if (isClue) {
          bg = '#151b26'
        }

        ctx.fillStyle = bg
        ctx.fillRect(x, y, cellPx, cellPx)

        if (idx === selectedCell) {
          ctx.strokeStyle = '#f2cc60'
          ctx.lineWidth = 2
          ctx.strokeRect(x + 1, y + 1, cellPx - 2, cellPx - 2)
        }

        const val = isClue ? clues[idx] : (hasSol ? solution[idx] : -1)
        if (val >= 0 && cellPx >= 10) {
          ctx.fillStyle = isCollision ? '#ff7b72' : (isClue ? '#f0f6fc' : '#7ee787')
          ctx.font = `${isClue ? '700' : '500'} ${Math.max(8, Math.floor(cellPx * 0.52))}px ui-monospace, monospace`
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText(sudokuGlyph(val, N), x + cellPx / 2, y + cellPx / 2 + 0.5)
        }
      }
    }

    // Thin cell lines
    ctx.strokeStyle = 'rgba(48, 54, 61, 0.65)'
    ctx.lineWidth = 0.6
    for (let i = 0; i <= N; i++) {
      const p = i * cellPx
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, displaySize); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(displaySize, p); ctx.stroke()
    }
    // Thick B-box lines
    ctx.strokeStyle = '#58a6ff'
    ctx.lineWidth = 1.6
    for (let i = 0; i <= N; i += B) {
      const p = i * cellPx
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, displaySize); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(displaySize, p); ctx.stroke()
    }
  }, [B, N, clues, solution, evalState, heatmapMode, selectedCell, selectedPeerSet])

  const handleClick = (e) => {
    const rect = canvasRef.current.getBoundingClientRect()
    const c = Math.floor(((e.clientX - rect.left) / rect.width) * N)
    const r = Math.floor(((e.clientY - rect.top) / rect.height) * N)
    if (r >= 0 && r < N && c >= 0 && c < N) {
      onSelectCell(r * N + c)
    }
  }

  return (
    <canvas
      ref={canvasRef}
      className="csp-large-canvas"
      style={{ width: `${displaySize}px`, height: `${displaySize}px` }}
      onClick={handleClick}
    />
  )
}

// ---------------------------------------------------------------------------
// Main Unified Golden CSP Visualizer App
// ---------------------------------------------------------------------------

const GRAPH_COLORS = ['#58a6ff', '#f2cc60', '#3fb950']
const GRAPH_COLOR_NAMES = ['C0 (Blue)', 'C1 (Gold)', 'C2 (Green)']

export default function App() {
  // Active domain: 'sudoku' | 'nqueens' | 'graph' | 'maze'
  const [domain, setDomain] = useState('sudoku')
  const [heatmapMode, setHeatmapMode] = useState('hotness') // 'hotness' | 'rays' | 'none'
  const [selectedNode, setSelectedNode] = useState(0)
  const [inputOrigin, setInputOrigin] = useState('preset') // 'preset' | 'unseen_generated' | 'user_modified' | 'user_pasted'

  // --- Sudoku State ---
  const [boxSizeB, setBoxSizeB] = useState(3) // N = B^2 (3 -> 9x9)
  const [customBInput, setCustomBInput] = useState('3')
  const [sudokuInduceMode, setSudokuInduceMode] = useState('auto') // 'auto' | 'blind' | 'relational'
  const [sudokuEmptyPct, setSudokuEmptyPct] = useState(55)
  const [sudokuSeed, setSudokuSeed] = useState(101)
  const [sudokuClues, setSudokuClues] = useState(() => {
    const p = SUDOKU_PRESETS_9X9[0].puzzle
    return Int32Array.from(p, (ch) => (ch === '.' || ch === '0' ? -1 : Number(ch) - 1))
  })
  const [sudokuSol, setSudokuSol] = useState(null)
  const [pasteText, setPasteText] = useState('')
  const [showPasteBox, setShowPasteBox] = useState(false)

  // --- N-Queens State ---
  const [nqSize, setNqSize] = useState(10)
  const [nqFixed, setNqFixed] = useState([[0, 2], [4, 7]])
  const [nqSol, setNqSol] = useState(null)

  // --- Graph Coloring State ---
  const [gcPreset, setGcPreset] = useState('petersen')
  const [gcVertices, setGcVertices] = useState(10)
  const [gcSeed, setGcSeed] = useState(303)
  const [gcFixed, setGcFixed] = useState([[0, 0], [1, 1]])
  const [gcSol, setGcSol] = useState(null)

  // --- Maze State ---
  const [mazeSize, setMazeSize] = useState(21)
  const mazeBraid = 18
  const [mazeSeed, setMazeSeed] = useState(505)
  const [mazeGrid, setMazeGrid] = useState(() => generateMazeGrid(21, 18, 505).grid)
  const [mazeTool, setMazeTool] = useState('toggle') // 'toggle' | 'start' | 'goal'
  const [mazeSol, setMazeSol] = useState(null)

  // --- BM Logic / CPU Adder Loop-Board State ---
  const [logicTask, setLogicTask] = useState('adder') // 'adder' | 'subtractor' | 'comparator'
  const [logicBits, setLogicBits] = useState(8) // 8 | 16 | 32 (zero-shot loop horizon)
  const [logicA, setLogicA] = useState(173)
  const [logicB, setLogicB] = useState(91)
  const [logicModelRes, setLogicModelRes] = useState(null)
  const [logicPathIdx, setLogicPathIdx] = useState(0)
  const [logicUseBadDemo, setLogicUseBadDemo] = useState(false)

  // --- Unified Solve Telemetry ---
  const [solveStats, setSolveStats] = useState(null)

  // 1. Induce Domain Model (Zero Backpropagation)
  const sudokuModel = useMemo(
    () => induceSudokuModel(boxSizeB, sudokuInduceMode, 9001),
    [boxSizeB, sudokuInduceMode]
  )

  const nqModel = useMemo(() => induceNQueensModel(nqSize), [nqSize])

  const gcModel = useMemo(
    () => generateGraphColoringInstance(gcPreset, gcVertices, gcSeed),
    [gcPreset, gcVertices, gcSeed]
  )

  const activeLogicPathway = useMemo(() => {
    if (logicUseBadDemo) return getBadDemoPathway()
    if (logicModelRes && logicModelRes.solutions.length > 0) {
      return logicModelRes.solutions[Math.min(logicPathIdx, logicModelRes.solutions.length - 1)]
    }
    return getBadDemoPathway()
  }, [logicUseBadDemo, logicModelRes, logicPathIdx])

  const logicTrace = useMemo(() => {
    if (domain !== 'logic') return null
    return evaluateLogicLoopTrace(activeLogicPathway, logicA, logicB, logicBits, logicTask)
  }, [domain, activeLogicPathway, logicA, logicB, logicBits, logicTask])

  // 2. Live Golden State-Word Evaluation (updates on every user edit)
  const activeEval = useMemo(() => {
    if (domain === 'sudoku') {
      const N = sudokuModel.N
      const fixedSlots = []
      for (let i = 0; i < sudokuClues.length; i++) {
        const val = sudokuClues[i] >= 0 ? sudokuClues[i] : (sudokuSol ? sudokuSol[i] : -1)
        if (val >= 0) fixedSlots.push({ node: i, ch: val })
      }
      return evaluateBoardStateWords(sudokuModel.numNodes, N, sudokuModel.peers, fixedSlots)
    }
    if (domain === 'nqueens') {
      const fixedSlots = nqSol
        ? nqSol.map((node) => ({ node, ch: 0 }))
        : nqFixed.map(([r, c]) => ({ node: r * nqSize + c, ch: 0 }))
      return evaluateBoardStateWords(nqModel.numNodes, 1, nqModel.peers, fixedSlots)
    }
    if (domain === 'graph') {
      const fixedSlots = gcSol
        ? Array.from(gcSol, (ch, node) => ({ node, ch }))
        : gcFixed.map(([v, c]) => ({ node: v, ch: c }))
      return evaluateBoardStateWords(gcModel.V, 3, gcModel.peers, fixedSlots)
    }
    return null
  }, [domain, sudokuModel, sudokuClues, sudokuSol, nqModel, nqSize, nqFixed, nqSol, gcModel, gcFixed, gcSol])

  const selectedPeerSet = useMemo(() => {
    if (domain === 'sudoku' && selectedNode < sudokuModel.peers.length) {
      return new Set(sudokuModel.peers[selectedNode])
    }
    if (domain === 'nqueens' && selectedNode < nqModel.peers.length) {
      return new Set(nqModel.peers[selectedNode])
    }
    if (domain === 'graph' && selectedNode < gcModel.peers.length) {
      return new Set(gcModel.peers[selectedNode])
    }
    return new Set()
  }, [domain, selectedNode, sudokuModel, nqModel, gcModel])

  // 3. Domain Switching & Scale Changes
  const applySudokuScale = useCallback((newB, emptyPct = null, seed = sudokuSeed + 17) => {
    const clampedB = Math.max(2, Math.min(7, newB))
    const targetPct = emptyPct !== null
      ? emptyPct
      : (clampedB >= 6 ? 40 : clampedB === 5 ? 48 : 55)
    setBoxSizeB(clampedB)
    setCustomBInput(String(clampedB))
    setSudokuEmptyPct(targetPct)
    setSudokuSeed(seed)
    setSudokuSol(null)
    setSolveStats(null)
    setSelectedNode(0)
    setSudokuClues(generateSudokuPuzzle(clampedB, targetPct / 100, seed))
    setInputOrigin('unseen_generated')
  }, [sudokuSeed])

  const handleLoadSudokuPreset = (preset) => {
    setBoxSizeB(3)
    setCustomBInput('3')
    setSudokuClues(Int32Array.from(preset.puzzle, (ch) => (ch === '.' || ch === '0' ? -1 : Number(ch) - 1)))
    setSudokuSol(null)
    setSolveStats(null)
    setSelectedNode(0)
    setInputOrigin('preset')
  }

  const handleClearSudoku = () => {
    const N = boxSizeB * boxSizeB
    setSudokuClues(new Int32Array(N * N).fill(-1))
    setSudokuSol(null)
    setSolveStats(null)
    setInputOrigin('user_modified')
  }

  const handleSetSudokuCell = useCallback((idx, val0) => {
    setSudokuClues((prev) => {
      const next = new Int32Array(prev)
      next[idx] = val0
      return next
    })
    setSudokuSol(null)
    setSolveStats(null)
    setInputOrigin('user_modified')
  }, [])

  const handleImportPaste = () => {
    const N = boxSizeB * boxSizeB
    const total = N * N
    const cleaned = pasteText.trim()
    if (!cleaned) return
    const grid = new Int32Array(total).fill(-1)

    if (N <= 9 && cleaned.replace(/\s+/g, '').length === total) {
      const compact = cleaned.replace(/\s+/g, '')
      for (let i = 0; i < total; i++) grid[i] = parseSudokuGlyph(compact[i], N)
    } else {
      const tokens = cleaned.split(/[\s,;]+/).filter(Boolean)
      for (let i = 0; i < Math.min(total, tokens.length); i++) {
        grid[i] = parseSudokuGlyph(tokens[i], N)
      }
    }
    setSudokuClues(grid)
    setSudokuSol(null)
    setSolveStats(null)
    setShowPasteBox(false)
    setInputOrigin('user_pasted')
  }

  // Keyboard editing for selected Sudoku cell
  useEffect(() => {
    if (domain !== 'sudoku') return
    const onKeyDown = (e) => {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return
      const N = sudokuModel.N
      if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') {
        e.preventDefault()
        handleSetSudokuCell(selectedNode, -1)
        return
      }
      if (e.key === 'ArrowRight') { setSelectedNode((n) => (n + 1) % (N * N)); return }
      if (e.key === 'ArrowLeft') { setSelectedNode((n) => (n - 1 + N * N) % (N * N)); return }
      if (e.key === 'ArrowDown') { setSelectedNode((n) => (n + N) % (N * N)); return }
      if (e.key === 'ArrowUp') { setSelectedNode((n) => (n - N + N * N) % (N * N)); return }
      if (e.key.length === 1) {
        const parsed = parseSudokuGlyph(e.key, N)
        if (parsed >= 0) {
          e.preventDefault()
          handleSetSudokuCell(selectedNode, parsed)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [domain, selectedNode, sudokuModel.N, handleSetSudokuCell])

  // 4. Unified Solve Action
  const handleSolve = () => {
    if (domain === 'sudoku') {
      const N = sudokuModel.N
      const fixedSlots = []
      const mutableGroups = []
      for (let i = 0; i < sudokuModel.numNodes; i++) {
        if (sudokuClues[i] >= 0) {
          fixedSlots.push({ node: i, ch: sudokuClues[i] })
        } else {
          const g = new Array(N)
          for (let d = 0; d < N; d++) g[d] = { node: i, ch: d }
          mutableGroups.push(g)
        }
      }
      const res = solveGoldenStateWordCSP(
        {
          numNodes: sudokuModel.numNodes,
          numChannels: N,
          peers: sudokuModel.peers,
          cliques: sudokuModel.cliques,
          fixedSlots,
          mutableGroups,
        },
        { maxProbes: 40000, seed: 40000 + sudokuSeed }
      )
      if (res.solved) {
        const out = new Int32Array(sudokuModel.numNodes).fill(-1)
        for (const { node, ch } of res.slots) out[node] = ch
        setSudokuSol(out)
      } else {
        setSudokuSol(null)
      }
      setSolveStats(res)
      return
    }

    if (domain === 'nqueens') {
      const prob = buildNQueensProblem(nqSize, nqFixed, nqModel.peers)
      const res = solveGoldenStateWordCSP(prob, { maxProbes: 12000, seed: 22000 + nqSize * 37 })
      if (res.solved) {
        setNqSol(res.slots.map((s) => s.node))
      } else {
        setNqSol(null)
      }
      setSolveStats(res)
      return
    }

    if (domain === 'graph') {
      const fixedSet = new Set(gcFixed.map(([v]) => v))
      const fixedSlots = gcFixed.map(([v, c]) => ({ node: v, ch: c }))
      const mutableGroups = []
      for (let v = 0; v < gcModel.V; v++) {
        if (fixedSet.has(v)) continue
        mutableGroups.push([{ node: v, ch: 0 }, { node: v, ch: 1 }, { node: v, ch: 2 }])
      }
      const res = solveGoldenStateWordCSP(
        { numNodes: gcModel.V, numChannels: 3, peers: gcModel.peers, cliques: null, fixedSlots, mutableGroups },
        { maxProbes: 10000, seed: 33000 + gcSeed }
      )
      if (res.solved) {
        const out = new Int32Array(gcModel.V).fill(-1)
        for (const { node, ch } of res.slots) out[node] = ch
        setGcSol(out)
      } else {
        setGcSol(null)
      }
      setSolveStats(res)
      return
    }

    if (domain === 'maze') {
      const res = solveMazeGoldenCooling(mazeGrid, mazeSize)
      setMazeSol(res)
      setSolveStats({
        solved: res.solved,
        reason: res.reason,
        probes: 0,
        cooledRoot: res.cooledCells || 0,
        ms: res.ms,
        pathLength: res.pathLength,
      })
      return
    }

    if (domain === 'logic') {
      const res = synthesizeLogicLoopModel(logicTask, 4)
      setLogicModelRes(res)
      setLogicPathIdx(0)
      setLogicUseBadDemo(false)
      setSolveStats({
        solved: res.solutions.length > 0,
        reason: res.solutions.length > 0 ? 'exact_zero_energy' : 'no_pathway',
        probes: res.tested,
        cooledRoot: res.solutions.length,
        ms: res.ms,
      })
    }
  }

  // N-Queens cell toggle
  const toggleNQueensFixed = (r, c) => {
    setSelectedNode(r * nqSize + c)
    setNqSol(null)
    setSolveStats(null)
    setInputOrigin('user_modified')
    setNqFixed((prev) => {
      const exists = prev.some(([pr, pc]) => pr === r && pc === c)
      if (exists) return prev.filter(([pr, pc]) => !(pr === r && pc === c))
      return [...prev.filter(([pr]) => pr !== r), [r, c]]
    })
  }

  // Graph Coloring vertex cycle
  const cycleGraphVertex = (v) => {
    setSelectedNode(v)
    setGcSol(null)
    setSolveStats(null)
    setInputOrigin('user_modified')
    setGcFixed((prev) => {
      const existing = prev.find(([pv]) => pv === v)
      const rest = prev.filter(([pv]) => pv !== v)
      if (!existing) return [...rest, [v, 0]]
      if (existing[1] < 2) return [...rest, [v, existing[1] + 1]]
      return rest
    })
  }

  // Maze cell edit
  const editMazeCell = (idx) => {
    setSelectedNode(idx)
    setMazeSol(null)
    setSolveStats(null)
    setInputOrigin('user_modified')
    setMazeGrid((prev) => {
      const next = prev.slice()
      if (mazeTool === 'start') {
        const oldS = next.indexOf('S')
        if (oldS >= 0) next[oldS] = ' '
        next[idx] = 'S'
      } else if (mazeTool === 'goal') {
        const oldG = next.indexOf('G')
        if (oldG >= 0) next[oldG] = ' '
        next[idx] = 'G'
      } else {
        if (next[idx] === '#') next[idx] = ' '
        else if (next[idx] === ' ') next[idx] = '#'
      }
      return next
    })
  }

  // Inspector data for selected node
  const inspector = useMemo(() => {
    if (domain === 'logic' && logicTrace) {
      const isTerm = selectedNode >= logicTrace.steps.length
      if (isTerm) {
        const w = logicTrace.termWord
        return {
          label: `Terminus T[${logicBits}]`,
          fixed: Number(w / F_A),
          sampled: Number((w % F_A) / F_B),
          ray: Number(w % F_B),
          word: w,
          collision: logicTrace.termCol,
          coolChannels: [],
          peerCount: activeLogicPathway.gates.length,
        }
      }
      const st = logicTrace.steps[Math.max(0, selectedNode)]
      return {
        label: `Loop Slice t = ${st.t} (bit ${st.t})`,
        fixed: Number(st.word / F_A),
        sampled: Number((st.word % F_A) / F_B),
        ray: Number(st.word % F_B),
        word: st.word,
        collision: st.col,
        coolChannels: [],
        peerCount: activeLogicPathway.gates.length,
      }
    }
    if (domain === 'maze') {
      const ch = mazeGrid[selectedNode] || '#'
      const w = mazeSol?.words ? mazeSol.words[selectedNode] : 0n
      return {
        label: `Cell (${(selectedNode / mazeSize) | 0}, ${selectedNode % mazeSize})`,
        fixed: ch === 'S' || ch === 'G' ? 1 : 0,
        sampled: mazeSol?.path?.has(selectedNode) ? 1 : 0,
        ray: Number(w % F_B),
        word: w,
        collision: 0n,
        coolChannels: [],
        peerCount: 4,
      }
    }
    if (!activeEval) return null
    const C = domain === 'sudoku' ? sudokuModel.N : (domain === 'graph' ? 3 : 1)
    const peers = domain === 'sudoku' ? sudokuModel.peers : (domain === 'graph' ? gcModel.peers : nqModel.peers)
    const node = Math.min(selectedNode, (peers.length || 1) - 1)
    const coolChannels = []
    let displayWord = 0n
    let displayCollision = 0n
    let activeCh = -1

    for (let ch = 0; ch < C; ch++) {
      const w = activeEval.words[node * C + ch]
      if (w >= F_A) {
        activeCh = ch
        displayWord = w
      }
      if (w === 0n) coolChannels.push(ch)
      displayCollision += cellCollisionEnergy(w)
    }
    if (activeCh < 0 && C > 0) displayWord = activeEval.words[node * C]

    const label =
      domain === 'sudoku'
        ? `Cell (${(node / sudokuModel.N) | 0}, ${node % sudokuModel.N})`
        : domain === 'nqueens'
          ? `Square (${(node / nqSize) | 0}, ${node % nqSize})`
          : `Vertex v${node}`

    return {
      label,
      activeCh,
      fixed: Number(displayWord / F_A),
      sampled: Number((displayWord % F_A) / F_B),
      ray: Number(displayWord % F_B),
      word: displayWord,
      collision: displayCollision,
      coolChannels,
      peerCount: peers[node]?.length || 0,
    }
  }, [domain, selectedNode, activeEval, sudokuModel, nqModel, nqSize, gcModel, mazeGrid, mazeSize, mazeSol, logicTrace, logicBits, activeLogicPathway])

  const activeModelSummary =
    domain === 'sudoku'
      ? {
          scale: `${sudokuModel.N}×${sudokuModel.N} (B=${boxSizeB})`,
          words: sudokuModel.numNodes * sudokuModel.N,
          edges: sudokuModel.totalEdges,
          cliques: sudokuModel.cliques.length,
          method: sudokuModel.method,
          ms: sudokuModel.ms,
        }
      : domain === 'nqueens'
        ? {
            scale: `${nqSize}×${nqSize}`,
            words: nqModel.numNodes,
            edges: nqModel.totalEdges,
            cliques: 0,
            method: nqModel.method,
            ms: nqModel.ms,
          }
        : domain === 'graph'
          ? {
              scale: `${gcModel.V}-vertex (3-color)`,
              words: gcModel.V * 3,
              edges: gcModel.totalEdges,
              cliques: 0,
              method: gcModel.method,
              ms: gcModel.ms,
            }
          : domain === 'logic'
            ? {
                scale: `${logicBits}-bit ${logicTask === 'adder' ? 'Adder' : logicTask === 'subtractor' ? 'Subtractor' : 'Comparator'}`,
                words: (logicBits + 1) * 2,
                edges: activeLogicPathway.gates.length * logicBits,
                cliques: 0,
                method: logicModelRes ? `2-Level Loop Synthesis (${logicModelRes.numGates}-gate tile, 0 carry prior)` : 'Awaiting Synthesis (Click Solve)',
                ms: logicModelRes ? logicModelRes.ms : 0,
              }
            : {
                scale: `${mazeSize}×${mazeSize}`,
                words: mazeSize * mazeSize,
                edges: mazeSize * mazeSize * 4,
                cliques: 0,
                method: 'Degree-2 Dead-End Cooling + Linear Length Wave',
                ms: 0,
              }

  const originBadgeLabel =
    inputOrigin === 'user_modified'
      ? 'User-Modified (Unseen)'
      : inputOrigin === 'user_pasted'
        ? 'Imported String (Unseen)'
        : inputOrigin === 'unseen_generated'
          ? 'Fresh Seed (Unseen)'
          : 'Benchmark Preset'

  return (
    <div className="csp-shell">
      {/* Header */}
      <div className="csp-header">
        <div className="csp-title-group">
          <h2>Golden State-Space Constraint Solver</h2>
          <p className="csp-subtitle">
            Unified pure-integer solver over factored Fibonacci state words (F_50 Fixed, F_25 Sampled, F_2 Ray) with zero-backprop constraint induction.
          </p>
        </div>
        <div className="csp-badges">
          <span className={`csp-pill ${inputOrigin !== 'preset' ? 'csp-pill-green' : 'csp-pill-gold'}`}>
            {originBadgeLabel}
          </span>
          <span className="csp-pill">{activeModelSummary.words.toLocaleString()} Golden Words</span>
          <span className="csp-pill">{activeModelSummary.edges.toLocaleString()} Induced Rays</span>
        </div>
      </div>

      {/* Domain Tabs (same UI shell, only board & heatmap swap) */}
      <div className="csp-tabs-bar">
        <div className="csp-tabs">
          {[
            ['sudoku', 'Sudoku (Any Scale)'],
            ['nqueens', 'N-Queens (Zero-Shot)'],
            ['graph', 'Graph 3-Coloring'],
            ['maze', 'Grid Maze'],
            ['logic', 'BM CPU Adder / Logic'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`csp-tab ${domain === key ? 'active' : ''}`}
              onClick={() => {
                setDomain(key)
                setSelectedNode(0)
                setSolveStats(null)
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="csp-heatmap-bar">
          <span className="csp-mini-label">
            Heatmap
            <HelpTip id="heatmap-mode" title="State-Word Heatmap">
              Select how the live Golden State Word is projected onto the board. Ray Pressure / Hotness colors cells by remaining cool channels (gold = 1 forced channel, crimson = collision). Selected Cell Rays highlights every peer receiving +F_2 from the focused cell.
            </HelpTip>
          </span>
          <select
            className="csp-select"
            value={heatmapMode}
            onChange={(e) => setHeatmapMode(e.target.value)}
          >
            <option value="hotness">Ray Pressure / Hotness</option>
            <option value="rays">Selected Cell Rays (+F_2)</option>
            <option value="none">Clean Board</option>
          </select>
        </div>
      </div>

      {/* Main 3-Column Workspace */}
      <div className="csp-grid">
        {/* Column 1: Controls & Induction */}
        <div className="csp-panel">
          <div className="csp-panel-label">
            <span>Scale &amp; Input Controls</span>
            <HelpTip id="scale-controls" title="Arbitrary Scale &amp; Unseen Input">
              Adjust problem scale beyond standard benchmarks or edit the board directly. Any user edit, pasted puzzle, or fresh random seed is strictly disjoint from the boards used during zero-backprop constraint induction.
            </HelpTip>
          </div>

          {domain === 'sudoku' && (
            <div className="csp-controls-stack">
              <div className="csp-field-head">
                <label className="csp-field-label" htmlFor="csp-box-b">
                  Box Size B (Grid N = B² = {boxSizeB * boxSizeB}×{boxSizeB * boxSizeB})
                </label>
                <HelpTip id="sudoku-scale" title="Unbounded Sudoku Scale">
                  Choose preset sizes from 4×4 (B=2) through 36×36 (B=6) or enter custom B up to 7 (49×49 = 2,401 cells and 117,649 Golden state words). Grids with N &ge; 25 switch automatically to an interactive high-DPI canvas.
                </HelpTip>
              </div>
              <div className="csp-btn-row">
                {[2, 3, 4, 5, 6].map((b) => (
                  <button
                    key={b}
                    type="button"
                    className={`csp-btn-sm ${boxSizeB === b ? 'active' : ''}`}
                    onClick={() => applySudokuScale(b)}
                  >
                    {b * b}×{b * b}
                  </button>
                ))}
              </div>
              <div className="csp-inline-form">
                <input
                  id="csp-box-b"
                  type="number"
                  min={2}
                  max={7}
                  className="csp-input"
                  value={customBInput}
                  onChange={(e) => setCustomBInput(e.target.value)}
                />
                <button
                  type="button"
                  className="csp-btn-sm"
                  onClick={() => applySudokuScale(Number(customBInput) || 3)}
                >
                  Set B
                </button>
              </div>

              <div className="csp-field-head">
                <label className="csp-field-label" htmlFor="csp-induce-mode">
                  Induction Method
                </label>
                <HelpTip id="sudoku-induction" title="Zero-Backprop Constraint Induction">
                  Blind Flat-Token inspects only flat token sequences with zero knowledge of rows, columns, or boxes and recovers exact peers and cliques. Relational Zero-Co-Occurrence induces the exclusion keys from 1 valid board and scales instantly to 36×36 and 49×49.
                </HelpTip>
              </div>
              <select
                id="csp-induce-mode"
                className="csp-select full"
                value={sudokuInduceMode}
                onChange={(e) => setSudokuInduceMode(e.target.value)}
              >
                <option value="auto">Auto (Blind &le; 16×16, Relational &ge; 25×25)</option>
                <option value="blind">Blind Flat-Token (0 Geometric Prior)</option>
                <option value="relational">Relational Zero-Co-Occurrence (1 Board)</option>
              </select>

              <div className="csp-field-head">
                <label className="csp-field-label" htmlFor="csp-empty-pct">
                  Blank Ratio ({sudokuEmptyPct}%)
                </label>
                <HelpTip id="sudoku-blanks" title="Random Blank Masking">
                  Percentage of cells cleared when generating a fresh unseen puzzle. Higher blank ratios increase branching depth and cooling probes.
                </HelpTip>
              </div>
              <input
                id="csp-empty-pct"
                type="range"
                min={30}
                max={75}
                value={sudokuEmptyPct}
                onChange={(e) => setSudokuEmptyPct(Number(e.target.value))}
              />

              <div className="csp-btn-row">
                <button
                  type="button"
                  className="csp-btn"
                  onClick={() => applySudokuScale(boxSizeB, sudokuEmptyPct, sudokuSeed + 97)}
                >
                  New Unseen Puzzle
                </button>
                <button type="button" className="csp-btn" onClick={handleClearSudoku}>
                  Blank Board
                </button>
                <button
                  type="button"
                  className="csp-btn"
                  onClick={() => setShowPasteBox((v) => !v)}
                >
                  {showPasteBox ? 'Hide Paste' : 'Paste String'}
                </button>
              </div>

              {showPasteBox && (
                <div className="csp-paste-box">
                  <textarea
                    rows={3}
                    className="csp-textarea"
                    placeholder={`Paste ${boxSizeB * boxSizeB * boxSizeB * boxSizeB} symbols (dots/0 for blanks, or space-separated for N > 9)`}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                  />
                  <button type="button" className="csp-btn-sm active" onClick={handleImportPaste}>
                    Load Unseen String
                  </button>
                </div>
              )}

              <div className="csp-field-head">
                <span className="csp-field-label">9×9 Hard Presets</span>
                <HelpTip id="sudoku-presets" title="Hard 9×9 Benchmarks">
                  Includes a Rating-60 instance from sapientinc/sudoku-extreme, a 17-clue minimal puzzle, and Arto Inkala&apos;s benchmark grid. None of these are used during induction.
                </HelpTip>
              </div>
              <div className="csp-preset-list">
                {SUDOKU_PRESETS_9X9.map((pr) => (
                  <button
                    key={pr.name}
                    type="button"
                    className="csp-preset-btn"
                    onClick={() => handleLoadSudokuPreset(pr)}
                  >
                    {pr.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {domain === 'nqueens' && (
            <div className="csp-controls-stack">
              <div className="csp-field-head">
                <label className="csp-field-label" htmlFor="csp-nq-n">
                  Board Size N ({nqSize}×{nqSize})
                </label>
                <HelpTip id="nq-scale" title="Zero-Shot Cross-Size Transfer">
                  The 8 primitive queen attack directions are induced strictly from 8×8 boards via zero co-occurrence and transferred zero-shot to any N×N board. Click any square to clamp or remove a Fixed queen (F_50).
                </HelpTip>
              </div>
              <div className="csp-btn-row">
                {[6, 8, 10, 12, 16, 20].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`csp-btn-sm ${nqSize === n ? 'active' : ''}`}
                    onClick={() => {
                      setNqSize(n)
                      setNqFixed([[0, Math.min(2, n - 1)]])
                      setNqSol(null)
                      setSolveStats(null)
                      setInputOrigin('unseen_generated')
                    }}
                  >
                    {n}×{n}
                  </button>
                ))}
              </div>
              <div className="csp-btn-row">
                <button
                  type="button"
                  className="csp-btn"
                  onClick={() => {
                    setNqFixed([])
                    setNqSol(null)
                    setSolveStats(null)
                    setInputOrigin('user_modified')
                  }}
                >
                  Clear Fixed Queens
                </button>
              </div>
            </div>
          )}

          {domain === 'graph' && (
            <div className="csp-controls-stack">
              <div className="csp-field-head">
                <span className="csp-field-label">Graph Topology</span>
                <HelpTip id="gc-topo" title="Zero-Shot Edge Exclusion">
                  Edge exclusion is induced on 8-vertex 3-colorable graphs and compiled onto any target graph. Click any vertex to cycle its Fixed color in the F_50 band.
                </HelpTip>
              </div>
              <div className="csp-btn-row">
                <button
                  type="button"
                  className={`csp-btn-sm ${gcPreset === 'petersen' ? 'active' : ''}`}
                  onClick={() => {
                    setGcPreset('petersen')
                    setGcFixed([[0, 0], [1, 1]])
                    setGcSol(null)
                    setSolveStats(null)
                  }}
                >
                  Petersen (10V)
                </button>
                <button
                  type="button"
                  className={`csp-btn-sm ${gcPreset === 'random' ? 'active' : ''}`}
                  onClick={() => {
                    setGcPreset('random')
                    setGcSeed((s) => s + 31)
                    setGcFixed([[0, 0]])
                    setGcSol(null)
                    setSolveStats(null)
                    setInputOrigin('unseen_generated')
                  }}
                >
                  Random 3-Colorable
                </button>
              </div>
              {gcPreset === 'random' && (
                <>
                  <div className="csp-field-head">
                    <label className="csp-field-label" htmlFor="csp-gc-v">
                      Vertices ({gcVertices})
                    </label>
                  </div>
                  <input
                    id="csp-gc-v"
                    type="range"
                    min={8}
                    max={24}
                    value={gcVertices}
                    onChange={(e) => {
                      setGcVertices(Number(e.target.value))
                      setGcFixed([[0, 0]])
                      setGcSol(null)
                    }}
                  />
                </>
              )}
              <button
                type="button"
                className="csp-btn"
                onClick={() => {
                  setGcFixed([])
                  setGcSol(null)
                  setSolveStats(null)
                  setInputOrigin('user_modified')
                }}
              >
                Clear Fixed Colors
              </button>
            </div>
          )}

          {domain === 'maze' && (
            <div className="csp-controls-stack">
              <div className="csp-field-head">
                <span className="csp-field-label">Maze Grid ({mazeSize}×{mazeSize})</span>
                <HelpTip id="maze-ctrl" title="Golden Dead-End Cooling">
                  Walls are cold (0), Start and Goal are clamped in F_50, and open corridors start active in F_25 with neighbor degree in F_2. Cooling removes degree &lt; 2 dead ends until fixed point T(S) = S, then resolves the shortest path through any remaining loops.
                </HelpTip>
              </div>
              <div className="csp-btn-row">
                {[15, 21, 31].map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    className={`csp-btn-sm ${mazeSize === sz ? 'active' : ''}`}
                    onClick={() => {
                      const nextSeed = mazeSeed + 19
                      setMazeSize(sz)
                      setMazeSeed(nextSeed)
                      setMazeGrid(generateMazeGrid(sz, mazeBraid, nextSeed).grid)
                      setMazeSol(null)
                      setSolveStats(null)
                      setInputOrigin('unseen_generated')
                    }}
                  >
                    {sz}×{sz}
                  </button>
                ))}
              </div>
              <div className="csp-field-head">
                <span className="csp-field-label">Click Tool</span>
              </div>
              <div className="csp-btn-row">
                {[
                  ['toggle', 'Wall / Open'],
                  ['start', 'Move S'],
                  ['goal', 'Move G'],
                ].map(([t, lbl]) => (
                  <button
                    key={t}
                    type="button"
                    className={`csp-btn-sm ${mazeTool === t ? 'active' : ''}`}
                    onClick={() => setMazeTool(t)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="csp-btn"
                onClick={() => {
                  const nextSeed = mazeSeed + 41
                  setMazeSeed(nextSeed)
                  setMazeGrid(generateMazeGrid(mazeSize, mazeBraid, nextSeed).grid)
                  setMazeSol(null)
                  setSolveStats(null)
                  setInputOrigin('unseen_generated')
                }}
              >
                New Unseen Maze
              </button>
            </div>
          )}

          {domain === 'logic' && (
            <div className="csp-controls-stack">
              <div className="csp-field-head">
                <span className="csp-field-label">Computation Task</span>
                <HelpTip id="logic-task" title="Zero-Supervision Loop Synthesis">
                  Synthesizes a minimal gate-colored pathway directly from 8-bit input/output pairs with zero 1-bit or carry/borrow supervision. Any pathway that disagrees on any loop step collides (C = P * R &gt; 0) and is rejected.
                </HelpTip>
              </div>
              <div className="csp-btn-row">
                {[
                  ['adder', 'Adder (A+B)'],
                  ['subtractor', 'Sub (A-B)'],
                  ['comparator', 'Cmp (A>B)'],
                ].map(([t, lbl]) => (
                  <button
                    key={t}
                    type="button"
                    className={`csp-btn-sm ${logicTask === t ? 'active' : ''}`}
                    onClick={() => {
                      setLogicTask(t)
                      setLogicModelRes(null)
                      setLogicUseBadDemo(false)
                      setSolveStats(null)
                    }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="csp-field-head">
                <span className="csp-field-label">Loop Horizon (Zero-Shot Width: {logicBits}-bit)</span>
                <HelpTip id="logic-bits" title="Zero-Shot Loop Scaling">
                  Pathways are discovered on an 8-step loop board and executed zero-shot across 8-bit, 16-bit, or 32-bit loop horizons without re-synthesizing the inner gate tile.
                </HelpTip>
              </div>
              <div className="csp-btn-row">
                {[8, 16, 32].map((bw) => (
                  <button
                    key={bw}
                    type="button"
                    className={`csp-btn-sm ${logicBits === bw ? 'active' : ''}`}
                    onClick={() => {
                      setLogicBits(bw)
                      setSelectedNode(0)
                    }}
                  >
                    {bw}-bit
                  </button>
                ))}
              </div>

              <div className="csp-field-head">
                <span className="csp-field-label">Unseen Test Operands (A, B)</span>
                <HelpTip id="logic-operands" title="Custom Unseen Inputs">
                  Enter any decimal operands or click bits directly on the Loop State Board to flip them live and inspect how the discovered gate tile propagates the hidden carry/borrow/order state across every iteration.
                </HelpTip>
              </div>
              <div className="csp-inline-form">
                <input
                  type="number"
                  min={0}
                  max={logicBits === 32 ? 4294967295 : (1 << logicBits) - 1}
                  className="csp-input"
                  style={{ width: '50%' }}
                  aria-label="Operand A"
                  value={logicA}
                  onChange={(e) => {
                    setLogicA(Math.max(0, Number(e.target.value) || 0) >>> 0)
                    setInputOrigin('user_modified')
                  }}
                />
                <input
                  type="number"
                  min={0}
                  max={logicBits === 32 ? 4294967295 : (1 << logicBits) - 1}
                  className="csp-input"
                  style={{ width: '50%' }}
                  aria-label="Operand B"
                  value={logicB}
                  onChange={(e) => {
                    setLogicB(Math.max(0, Number(e.target.value) || 0) >>> 0)
                    setInputOrigin('user_modified')
                  }}
                />
              </div>

              {logicModelRes && logicModelRes.solutions.length > 0 && (
                <>
                  <div className="csp-field-head">
                    <span className="csp-field-label">
                      Discovered Pathways ({logicModelRes.solutions.length})
                    </span>
                    <HelpTip id="logic-pathways" title="Multiple Distinct Solutions">
                      Switch between distinct minimal gate topologies that all exited the Level-2 Loop State Board at E = 0.
                    </HelpTip>
                  </div>
                  <div className="csp-btn-row">
                    {logicModelRes.solutions.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        className={`csp-btn-sm ${!logicUseBadDemo && logicPathIdx === idx ? 'active' : ''}`}
                        onClick={() => {
                          setLogicUseBadDemo(false)
                          setLogicPathIdx(idx)
                        }}
                      >
                        Pathway #{idx + 1}
                      </button>
                    ))}
                  </div>
                </>
              )}

              <button
                type="button"
                className={`csp-btn ${logicUseBadDemo ? 'active' : ''}`}
                onClick={() => setLogicUseBadDemo((v) => !v)}
              >
                {logicUseBadDemo ? 'Showing Bad Pathway (XOR -> NAND)' : 'Test Bad Pathway (XOR -> NAND)'}
              </button>
            </div>
          )}

          {/* Primary Solve Trigger */}
          <div className="csp-solve-bar">
            <button type="button" className="csp-btn-primary" onClick={handleSolve}>
              Solve to Exact E = 0
            </button>
            {(sudokuSol || nqSol || gcSol || mazeSol) && (
              <button
                type="button"
                className="csp-btn"
                onClick={() => {
                  setSudokuSol(null)
                  setNqSol(null)
                  setGcSol(null)
                  setMazeSol(null)
                  setSolveStats(null)
                }}
              >
                Clear Solution
              </button>
            )}
          </div>

          {/* Induction & Solve Telemetry */}
          <div className="csp-telemetry">
            <div className="csp-tel-row">
              <span>Induction</span>
              <strong>{activeModelSummary.method}</strong>
            </div>
            <div className="csp-tel-row">
              <span>Induction Time</span>
              <strong>{activeModelSummary.ms.toFixed(1)} ms</strong>
            </div>
            {activeModelSummary.cliques > 0 && (
              <div className="csp-tel-row">
                <span>Induced Cliques</span>
                <strong>{activeModelSummary.cliques}</strong>
              </div>
            )}
            {activeEval && (
              <div className="csp-tel-row">
                <span>Live Collision Nodes</span>
                <strong className={activeEval.conflictNodes > 0 ? 'text-red' : 'text-green'}>
                  {activeEval.conflictNodes}
                </strong>
              </div>
            )}
            {solveStats && (
              <>
                <div className="csp-tel-row">
                  <span>Solve Status</span>
                  <strong className={solveStats.solved ? 'text-green' : 'text-red'}>
                    {solveStats.solved ? 'E = 0 Certified' : solveStats.reason}
                  </strong>
                </div>
                <div className="csp-tel-row">
                  <span>Solve Time / Probes</span>
                  <strong>
                    {solveStats.ms.toFixed(2)} ms / {solveStats.probes} probes
                  </strong>
                </div>
                <div className="csp-tel-row">
                  <span>{domain === 'logic' ? 'Pathways Found' : 'Root Cooled Cells'}</span>
                  <strong>{solveStats.cooledRoot}</strong>
                </div>
              </>
            )}
            {domain === 'logic' && logicTrace && (
              <div className="csp-tel-row">
                <span>Live Loop Collisions</span>
                <strong className={logicTrace.conflictSteps > 0 ? 'text-red' : 'text-green'}>
                  {logicTrace.conflictSteps}
                </strong>
              </div>
            )}
          </div>
        </div>

        {/* Column 2: Interactive Domain Board + Heatmap */}
        <div className="csp-panel csp-board-panel">
          <div className="csp-panel-label">
            <span>
              Interactive Board &mdash; {activeModelSummary.scale}
            </span>
            <span className="csp-hint-inline">
              {domain === 'sudoku' && 'Click a cell and type 1-9/A-Z or pick below'}
              {domain === 'nqueens' && 'Click any square to clamp/remove a Fixed queen'}
              {domain === 'graph' && 'Click any vertex to cycle Fixed color'}
              {domain === 'maze' && 'Click any cell to edit walls or move S/G'}
              {domain === 'logic' && 'Click A[t] or B[t] bits to flip live; click any slice t to inspect'}
            </span>
          </div>

          {/* SUDOKU BOARD */}
          {domain === 'sudoku' && (
            <div className="csp-board-wrap">
              {sudokuModel.N >= 25 ? (
                <LargeSudokuCanvas
                  B={boxSizeB}
                  N={sudokuModel.N}
                  clues={sudokuClues}
                  solution={sudokuSol}
                  evalState={activeEval}
                  heatmapMode={heatmapMode}
                  selectedCell={selectedNode}
                  selectedPeerSet={selectedPeerSet}
                  onSelectCell={setSelectedNode}
                />
              ) : (
                <div
                  className="csp-sudoku-grid"
                  style={{
                    gridTemplateColumns: `repeat(${sudokuModel.N}, minmax(0, 1fr))`,
                    maxWidth: sudokuModel.N === 16 ? '560px' : '460px',
                  }}
                >
                  {Array.from({ length: sudokuModel.numNodes }, (_, idx) => {
                    const N = sudokuModel.N
                    const r = (idx / N) | 0
                    const c = idx % N
                    const isClue = sudokuClues[idx] >= 0
                    const val = isClue ? sudokuClues[idx] : (sudokuSol ? sudokuSol[idx] : -1)
                    const isCollision = activeEval.nodeCollisions[idx] === 1
                    const cool = activeEval.coolCounts[idx]
                    const isSelected = idx === selectedNode
                    const isPeer = selectedPeerSet.has(idx)

                    let bg = undefined
                    if (heatmapMode === 'hotness') {
                      if (isCollision) bg = 'rgba(248, 81, 73, 0.42)'
                      else if (!isClue && val < 0 && cool === 1) bg = 'rgba(242, 204, 96, 0.30)'
                      else if (!isClue && val < 0) {
                        const heat = Math.max(0, Math.min(1, 1 - cool / N))
                        bg = `rgba(56, 139, 253, ${(0.06 + heat * 0.28).toFixed(2)})`
                      } else if (isClue) bg = 'rgba(188, 140, 255, 0.16)'
                      else if (val >= 0) bg = 'rgba(63, 185, 80, 0.14)'
                    } else if (heatmapMode === 'rays') {
                      if (isSelected) bg = 'rgba(242, 204, 96, 0.32)'
                      else if (isPeer) bg = 'rgba(88, 166, 255, 0.20)'
                    }

                    const borderRight = (c + 1) % boxSizeB === 0 && c !== N - 1 ? '2px solid #58a6ff' : undefined
                    const borderBottom = (r + 1) % boxSizeB === 0 && r !== N - 1 ? '2px solid #58a6ff' : undefined

                    return (
                      <button
                        key={idx}
                        type="button"
                        className={`csp-cell ${isClue ? 'is-clue' : val >= 0 ? 'is-solved' : 'is-empty'} ${isSelected ? 'is-selected' : ''} ${N === 16 ? 'is-dense' : ''}`}
                        style={{ backgroundColor: bg, borderRight, borderBottom }}
                        onClick={() => setSelectedNode(idx)}
                      >
                        {val >= 0 ? sudokuGlyph(val, N) : (heatmapMode === 'hotness' && N <= 9 ? <span className="csp-cool-sub">{cool}</span> : '')}
                      </button>
                    )
                  })}
                </div>
              )}

              {/* Candidate Palette for Editing Selected Sudoku Cell */}
              <div className="csp-palette">
                <span className="csp-mini-label">
                  Edit {inspector?.label}:
                </span>
                <button
                  type="button"
                  className="csp-pal-btn"
                  onClick={() => handleSetSudokuCell(selectedNode, -1)}
                >
                  Clear
                </button>
                {Array.from({ length: sudokuModel.N }, (_, d) => {
                  const isCool = inspector?.coolChannels?.includes(d)
                  return (
                    <button
                      key={d}
                      type="button"
                      className={`csp-pal-btn ${isCool ? 'is-cool' : 'is-blocked'}`}
                      onClick={() => handleSetSudokuCell(selectedNode, d)}
                    >
                      {sudokuGlyph(d, sudokuModel.N)}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* N-QUEENS BOARD */}
          {domain === 'nqueens' && (
            <div className="csp-board-wrap">
              <div
                className="csp-sudoku-grid"
                style={{
                  gridTemplateColumns: `repeat(${nqSize}, minmax(0, 1fr))`,
                  maxWidth: '480px',
                }}
              >
                {Array.from({ length: nqSize * nqSize }, (_, idx) => {
                  const r = (idx / nqSize) | 0
                  const c = idx % nqSize
                  const isFixed = nqFixed.some(([fr, fc]) => fr === r && fc === c)
                  const isSolvedQ = nqSol ? nqSol.includes(idx) && !isFixed : false
                  const ray = Number(activeEval.words[idx] % F_B)
                  const isCollision = activeEval.nodeCollisions[idx] === 1 && (isFixed || isSolvedQ)
                  const isPeer = selectedPeerSet.has(idx)

                  let bg = (r + c) % 2 === 0 ? '#111620' : '#0b0f17'
                  if (heatmapMode === 'hotness') {
                    if (isCollision) bg = 'rgba(248, 81, 73, 0.55)'
                    else if (ray > 0) bg = `rgba(242, 204, 96, ${Math.min(0.45, 0.1 + ray * 0.12).toFixed(2)})`
                  } else if (heatmapMode === 'rays' && isPeer) {
                    bg = 'rgba(88, 166, 255, 0.25)'
                  }

                  return (
                    <button
                      key={idx}
                      type="button"
                      className={`csp-cell ${isFixed ? 'is-clue' : isSolvedQ ? 'is-solved' : ''} ${idx === selectedNode ? 'is-selected' : ''} ${nqSize >= 16 ? 'is-dense' : ''}`}
                      style={{ backgroundColor: bg }}
                      onClick={() => toggleNQueensFixed(r, c)}
                    >
                      {isFixed ? 'Q' : isSolvedQ ? 'q' : (heatmapMode === 'hotness' && ray > 0 && nqSize <= 12 ? <span className="csp-cool-sub">{ray}</span> : '')}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* GRAPH 3-COLORING BOARD */}
          {domain === 'graph' && (
            <div className="csp-board-wrap">
              <svg viewBox="0 0 420 420" className="csp-graph-svg">
                {gcModel.edges.map(([u, v], idx) => {
                  const [x1, y1] = gcModel.layout[u]
                  const [x2, y2] = gcModel.layout[v]
                  const cu = gcSol ? gcSol[u] : (gcFixed.find(([fv]) => fv === u)?.[1] ?? -1)
                  const cv = gcSol ? gcSol[v] : (gcFixed.find(([fv]) => fv === v)?.[1] ?? -1)
                  const conflictEdge = cu >= 0 && cu === cv
                  const highlightRay = heatmapMode === 'rays' && (u === selectedNode || v === selectedNode)
                  return (
                    <line
                      key={idx}
                      x1={x1 * 420}
                      y1={y1 * 420}
                      x2={x2 * 420}
                      y2={y2 * 420}
                      stroke={conflictEdge ? '#f85149' : highlightRay ? '#58a6ff' : '#30363d'}
                      strokeWidth={conflictEdge || highlightRay ? 2.6 : 1.5}
                    />
                  )
                })}
                {gcModel.layout.map(([nx, ny], v) => {
                  const fixedEntry = gcFixed.find(([fv]) => fv === v)
                  const colorIdx = fixedEntry ? fixedEntry[1] : (gcSol ? gcSol[v] : -1)
                  const isCollision = activeEval.nodeCollisions[v] === 1
                  return (
                    <g key={v} onClick={() => cycleGraphVertex(v)} style={{ cursor: 'pointer' }}>
                      <circle
                        cx={nx * 420}
                        cy={ny * 420}
                        r={16}
                        fill={colorIdx >= 0 ? GRAPH_COLORS[colorIdx] : '#161b22'}
                        stroke={isCollision ? '#f85149' : v === selectedNode ? '#ffffff' : fixedEntry ? '#bc8cff' : '#484f58'}
                        strokeWidth={fixedEntry || v === selectedNode ? 3 : 1.5}
                      />
                      <text
                        x={nx * 420}
                        y={ny * 420 + 4}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="700"
                        fill={colorIdx >= 0 ? '#0d1117' : '#c9d1d9'}
                      >
                        {v}
                      </text>
                    </g>
                  )
                })}
              </svg>
              <div className="csp-legend-row">
                {GRAPH_COLOR_NAMES.map((name, i) => (
                  <span key={name} className="csp-legend-item">
                    <span className="csp-dot" style={{ background: GRAPH_COLORS[i] }} /> {name}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* MAZE BOARD */}
          {domain === 'maze' && (
            <div className="csp-board-wrap">
              <div
                className="csp-maze-grid"
                style={{ gridTemplateColumns: `repeat(${mazeSize}, minmax(0, 1fr))` }}
              >
                {mazeGrid.map((ch, idx) => {
                  const isPath = mazeSol?.path?.has(idx)
                  const isCooled = mazeSol?.cooledSet?.has(idx)
                  let bg = '#0d1117'
                  if (ch === '#') bg = '#21262d'
                  else if (ch === 'S') bg = '#3fb950'
                  else if (ch === 'G') bg = '#f85149'
                  else if (isPath) bg = '#f2cc60'
                  else if (heatmapMode === 'hotness' && isCooled) bg = 'rgba(56, 139, 253, 0.22)'
                  return (
                    <button
                      key={idx}
                      type="button"
                      className="csp-maze-cell"
                      style={{ backgroundColor: bg }}
                      onClick={() => editMazeCell(idx)}
                      aria-label={`Maze cell ${idx}`}
                    />
                  )
                })}
              </div>
            </div>
          )}

          {/* BM CPU ADDER / LOGIC LOOP BOARD */}
          {domain === 'logic' && logicTrace && (
            <div className="csp-logic-wrap">
              {/* Level-1 Discovered Gate Tile */}
              <div className="csp-logic-dag-box">
                <div className="csp-logic-dag-head">
                  <span>Level 1 — Active Gate-Colored Tile ({activeLogicPathway.gates.length} gates)</span>
                  <span className={logicTrace.conflictSteps === 0 ? 'text-green' : 'text-red'}>
                    {logicTrace.conflictSteps === 0 ? 'E = 0 Exit Pathway' : `${logicTrace.conflictSteps} Collision(s)`}
                  </span>
                </div>
                <div className="csp-logic-dag-code">{activeLogicPathway.description}</div>
              </div>

              {/* Decimal Verification Strip */}
              <div className="csp-logic-summary">
                <span>
                  A = <strong>{logicA}</strong>
                </span>
                <span>
                  {logicTask === 'adder' ? '+' : logicTask === 'subtractor' ? '−' : '>'} B = <strong>{logicB}</strong>
                </span>
                <span>
                  Result ={' '}
                  <strong className={logicTrace.conflictSteps === 0 ? 'text-green' : 'text-red'}>
                    {logicTask === 'comparator'
                      ? (logicTrace.terminus ? 'TRUE (1)' : 'FALSE (0)')
                      : `${logicTrace.outVal.toString()} (T[${logicBits}]=${logicTrace.terminus})`}
                  </strong>
                </span>
              </div>

              {/* Level-2 Loop State Board (scrollable horizontally for 16/32-bit) */}
              <div className="csp-loop-scroll">
                <div className="csp-loop-board">
                  {/* Header row: MSB -> LSB + Terminus */}
                  <div className="csp-loop-row csp-loop-head-row">
                    <div className="csp-loop-row-lbl">Loop Step</div>
                    {logicTrace.steps.map((st) => (
                      <button
                        key={st.t}
                        type="button"
                        className={`csp-loop-cell is-hdr ${selectedNode === st.t ? 'is-selected' : ''}`}
                        onClick={() => setSelectedNode(st.t)}
                      >
                        t={st.t}
                      </button>
                    ))}
                    <button
                      type="button"
                      className={`csp-loop-cell is-hdr is-term ${selectedNode >= logicTrace.steps.length ? 'is-selected' : ''}`}
                      onClick={() => setSelectedNode(logicTrace.steps.length)}
                    >
                      T[{logicBits}]
                    </button>
                  </div>

                  {/* Row A[t] (clickable bit flip) */}
                  <div className="csp-loop-row">
                    <div className="csp-loop-row-lbl">A[t] (F_50)</div>
                    {logicTrace.steps.map((st) => (
                      <button
                        key={st.t}
                        type="button"
                        className={`csp-loop-cell is-bit ${st.aBit ? 'is-one' : 'is-zero'}`}
                        onClick={() => {
                          setLogicA((prev) => (prev ^ (1 << st.t)) >>> 0)
                          setSelectedNode(st.t)
                          setInputOrigin('user_modified')
                        }}
                      >
                        {st.aBit}
                      </button>
                    ))}
                    <div className="csp-loop-cell is-muted">&mdash;</div>
                  </div>

                  {/* Row B[t] (clickable bit flip) */}
                  <div className="csp-loop-row">
                    <div className="csp-loop-row-lbl">B[t] (F_50)</div>
                    {logicTrace.steps.map((st) => (
                      <button
                        key={st.t}
                        type="button"
                        className={`csp-loop-cell is-bit ${st.bBit ? 'is-one' : 'is-zero'}`}
                        onClick={() => {
                          setLogicB((prev) => (prev ^ (1 << st.t)) >>> 0)
                          setSelectedNode(st.t)
                          setInputOrigin('user_modified')
                        }}
                      >
                        {st.bBit}
                      </button>
                    ))}
                    <div className="csp-loop-cell is-muted">&mdash;</div>
                  </div>

                  {/* Row Hidden State s[t] -> s[t+1] */}
                  <div className="csp-loop-row">
                    <div className="csp-loop-row-lbl">State s[t]</div>
                    {logicTrace.steps.map((st) => (
                      <button
                        key={st.t}
                        type="button"
                        className={`csp-loop-cell ${st.sIn ? 'is-carry' : 'is-zero'} ${selectedNode === st.t ? 'is-selected' : ''}`}
                        onClick={() => setSelectedNode(st.t)}
                      >
                        {st.sIn}
                      </button>
                    ))}
                    <button
                      type="button"
                      className={`csp-loop-cell ${logicTrace.termMismatch ? 'is-hot' : 'is-ok'} ${selectedNode >= logicTrace.steps.length ? 'is-selected' : ''}`}
                      onClick={() => setSelectedNode(logicTrace.steps.length)}
                    >
                      {logicTrace.terminus}
                    </button>
                  </div>

                  {/* Row Output Out[t] */}
                  <div className="csp-loop-row">
                    <div className="csp-loop-row-lbl">Out[t]</div>
                    {logicTrace.steps.map((st) => {
                      const cls =
                        st.predOut === null
                          ? 'is-muted'
                          : st.mismatch && heatmapMode !== 'none'
                            ? 'is-hot'
                            : 'is-ok'
                      return (
                        <button
                          key={st.t}
                          type="button"
                          className={`csp-loop-cell ${cls} ${selectedNode === st.t ? 'is-selected' : ''}`}
                          onClick={() => setSelectedNode(st.t)}
                        >
                          {st.predOut === null ? '·' : st.predOut}
                        </button>
                      )
                    })}
                    <button
                      type="button"
                      className={`csp-loop-cell ${logicTrace.termMismatch ? 'is-hot' : 'is-ok'} ${selectedNode >= logicTrace.steps.length ? 'is-selected' : ''}`}
                      onClick={() => setSelectedNode(logicTrace.steps.length)}
                    >
                      {logicTrace.terminus}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Column 3: Golden State Word Inspector */}
        <div className="csp-panel">
          <div className="csp-panel-label">
            <span>Golden State-Word Inspector</span>
            <HelpTip id="word-inspector" title="Factored Fibonacci State Word">
              Every (node, channel) stores S = Fixed * F_50 + Sampled * F_25 + Ray * F_2 inside one exact integer. Non-overlapping Fibonacci strides separate Fixed clues from mutable samples and incident constraint rays; collision energy C = P * R is strictly 0 when valid.
            </HelpTip>
          </div>

          {inspector && (
            <div className="csp-inspector">
              <div className="csp-insp-head">{inspector.label}</div>
              <div className="csp-word-box">
                <div className="csp-word-eq">
                  S = {inspector.fixed}·F<sub>50</sub> + {inspector.sampled}·F<sub>25</sub> + {inspector.ray}·F<sub>2</sub>
                </div>
                <div className="csp-word-raw">{inspector.word.toString()}</div>
              </div>

              <div className="csp-tel-row">
                <span>Fixed Band (F_50)</span>
                <strong>{inspector.fixed}</strong>
              </div>
              <div className="csp-tel-row">
                <span>Sampled Band (F_25)</span>
                <strong>{inspector.sampled}</strong>
              </div>
              <div className="csp-tel-row">
                <span>Incident Rays (F_2)</span>
                <strong>{inspector.ray}</strong>
              </div>
              <div className="csp-tel-row">
                <span>Induced Peer Degree</span>
                <strong>{inspector.peerCount}</strong>
              </div>
              <div className="csp-tel-row">
                <span>Collision Energy C = P·R</span>
                <strong className={inspector.collision > 0n ? 'text-red' : 'text-green'}>
                  {inspector.collision.toString()}
                </strong>
              </div>

              {domain === 'sudoku' && (
                <div className="csp-cool-list">
                  <div className="csp-field-head">
                    <span className="csp-field-label">
                      Cool Channels ({inspector.coolChannels.length} / {sudokuModel.N})
                    </span>
                    <HelpTip id="cool-channels" title="Zero-Ray Cool Channels">
                      Channels with Ray = 0 at this cell. When only 1 cool channel remains, fixed-point cooling T(S) promotes it deterministically into F_50. When 0 cool channels remain, the branch hits a collision and is rejected.
                    </HelpTip>
                  </div>
                  <div className="csp-cool-chips">
                    {inspector.coolChannels.length === 0 ? (
                      <span className="csp-chip is-hot">None (Clamped or Colliding)</span>
                    ) : (
                      inspector.coolChannels.map((ch) => (
                        <span key={ch} className="csp-chip">
                          {sudokuGlyph(ch, sudokuModel.N)}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              )}

              <div className="csp-constants-box">
                <div>F_50 = {F_A.toString()}</div>
                <div>F_25 = {F_B.toString()}</div>
                <div>F_2  = {F_C.toString()}</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
