import React, { useState, useEffect, useRef, useCallback } from 'react'
import {
  BLACK,
  WHITE,
  GO_DIFFICULTY_PRESETS,
  GoldenGoSession,
  formatGoCoord
} from '../../../../deep_learning/GoldenGoPlayer.js'

const COL_LETTERS = 'ABCDEFGHJKLMNOPQRST'
const BOARD_SIZES = [19, 13, 9, 5]
const DEFAULT_MODEL_URLS = [
  '/__numerak_models__/go/golden_go_gnn_v1.json',
  '/models/go/golden_go_gnn_v1.json',
  './models/go/golden_go_gnn_v1.json'
]

async function acquireWebGPUDevice() {
  if (typeof navigator === 'undefined' || !navigator.gpu) return null
  try {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
    if (!adapter) return null
    return await adapter.requestDevice()
  } catch {
    return null
  }
}

function getStarCoords(N) {
  if (N === 19) return [3, 9, 15]
  if (N === 13) return [3, 6, 9]
  if (N === 9) return [2, 4, 6]
  if (N === 5) return [2]
  return []
}

function formatScoreHalfPts(halfPts, komiHalfPts) {
  if (halfPts === 0) return `Even (Komi ${(komiHalfPts / 2).toFixed(1)})`
  const lead = halfPts > 0 ? 'B' : 'W'
  return `${lead}+${Math.abs(halfPts / 2).toFixed(1)}`
}

function drawGoban(canvas, {
  gameState,
  analysis,
  hoverCell,
  cursorCell,
  hoveredCandidate,
  showHeatmap,
  showCandidates,
  showOwnership,
  showCoords,
  humanTurnColor
}) {
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const rect = canvas.getBoundingClientRect()
  const cssSize = Math.max(240, Math.round(rect.width || 680))
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const pxSize = Math.round(cssSize * dpr)
  if (canvas.width !== pxSize || canvas.height !== pxSize) {
    canvas.width = pxSize
    canvas.height = pxSize
  }

  ctx.save()
  ctx.scale(dpr, dpr)

  const N = gameState ? gameState.boardSize : 19
  const margin = showCoords ? Math.max(24, Math.round(cssSize * 0.055)) : Math.max(16, Math.round(cssSize * 0.035))
  const gridSpan = cssSize - margin * 2
  const step = N > 1 ? gridSpan / (N - 1) : gridSpan
  const stoneR = Math.max(4, step * 0.455)

  // 1. Warm Kaya Wood Goban Background
  const woodGrad = ctx.createLinearGradient(0, 0, cssSize, cssSize)
  woodGrad.addColorStop(0, '#e3ba76')
  woodGrad.addColorStop(0.45, '#d7a85c')
  woodGrad.addColorStop(1, '#c69346')
  ctx.fillStyle = woodGrad
  ctx.fillRect(0, 0, cssSize, cssSize)

  // Subtle organic wood-grain striations
  ctx.strokeStyle = 'rgba(110, 68, 22, 0.065)'
  ctx.lineWidth = 1
  for (let y = 4; y < cssSize; y += 7) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.bezierCurveTo(cssSize * 0.33, y + Math.sin(y * 0.04) * 2.5, cssSize * 0.66, y - Math.cos(y * 0.03) * 2.5, cssSize, y)
    ctx.stroke()
  }

  // 2. Grid Lines
  ctx.strokeStyle = 'rgba(46, 30, 12, 0.78)'
  ctx.lineWidth = N >= 19 ? 1 : 1.25
  for (let i = 0; i < N; i++) {
    const pos = Math.round(margin + i * step) + 0.5
    ctx.beginPath()
    ctx.moveTo(margin, pos)
    ctx.lineTo(margin + gridSpan, pos)
    ctx.stroke()

    ctx.beginPath()
    ctx.moveTo(pos, margin)
    ctx.lineTo(pos, margin + gridSpan)
    ctx.stroke()
  }

  // Outer border frame emphasis
  ctx.strokeStyle = 'rgba(34, 21, 8, 0.92)'
  ctx.lineWidth = 1.8
  ctx.strokeRect(margin, margin, gridSpan, gridSpan)

  // 3. Star Points (Hoshi)
  const stars = getStarCoords(N)
  ctx.fillStyle = '#251708'
  const starR = Math.max(2.3, step * 0.1)
  for (const r of stars) {
    for (const c of stars) {
      ctx.beginPath()
      ctx.arc(margin + c * step, margin + r * step, starR, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // 4. Standard Go Coordinates (A..T skipping I, 1..N)
  if (showCoords) {
    ctx.fillStyle = 'rgba(42, 26, 10, 0.85)'
    ctx.font = `600 ${Math.max(9, Math.min(12, Math.round(step * 0.34)))}px -apple-system, BlinkMacSystemFont, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const labelOff = Math.max(12, margin * 0.48)
    for (let i = 0; i < N; i++) {
      const x = margin + i * step
      const y = margin + i * step
      const colCh = COL_LETTERS[i] || ''
      const rowStr = String(N - i)
      ctx.fillText(colCh, x, margin - labelOff)
      ctx.fillText(colCh, x, cssSize - margin + labelOff)
      ctx.fillText(rowStr, margin - labelOff, y)
      ctx.fillText(rowStr, cssSize - margin + labelOff, y)
    }
  }

  if (!gameState) {
    ctx.restore()
    return
  }

  const cells = gameState.cells

  // 5. Optional Territory / Bouzy Ownership Overlay
  if (showOwnership && gameState.ownershipMap) {
    const own = gameState.ownershipMap
    const sq = Math.max(5, step * 0.34)
    for (let idx = 0; idx < N * N; idx++) {
      const val = own[idx]
      if (Math.abs(val) < 18) continue
      const r = (idx / N) | 0
      const c = idx % N
      const x = margin + c * step
      const y = margin + r * step
      const alpha = Math.min(0.62, (Math.abs(val) / 100) * 0.58)
      ctx.fillStyle = val > 0
        ? `rgba(15, 23, 42, ${alpha.toFixed(2)})`
        : `rgba(255, 255, 255, ${alpha.toFixed(2)})`
      ctx.fillRect(x - sq * 0.5, y - sq * 0.5, sq, sq)
    }
  }

  // 6. Optional Neural Policy Heatmap Overlay
  if (showHeatmap && analysis?.policyHeatmap && !hoveredCandidate) {
    const hm = analysis.policyHeatmap
    for (let idx = 0; idx < N * N; idx++) {
      if (cells[idx] !== 0) continue
      const v = hm[idx] || 0
      if (v < 420) continue
      const r = (idx / N) | 0
      const c = idx % N
      const x = margin + c * step
      const y = margin + r * step
      const norm = (v - 420) / 580
      const rad = stoneR * (0.48 + norm * 0.54)
      const grad = ctx.createRadialGradient(x, y, rad * 0.1, x, y, rad)
      if (norm > 0.72) {
        grad.addColorStop(0, `rgba(74, 222, 128, ${(0.45 + norm * 0.35).toFixed(2)})`)
        grad.addColorStop(1, 'rgba(74, 222, 128, 0)')
      } else {
        grad.addColorStop(0, `rgba(245, 196, 81, ${(0.32 + norm * 0.35).toFixed(2)})`)
        grad.addColorStop(1, 'rgba(245, 196, 81, 0)')
      }
      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.arc(x, y, rad, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // 7. Stones
  for (let idx = 0; idx < N * N; idx++) {
    const v = cells[idx]
    if (v === 0) continue
    const r = (idx / N) | 0
    const c = idx % N
    const x = margin + c * step
    const y = margin + r * step

    // Soft cast shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.32)'
    ctx.beginPath()
    ctx.arc(x + stoneR * 0.12, y + stoneR * 0.15, stoneR * 0.98, 0, Math.PI * 2)
    ctx.fill()

    if (v === BLACK) {
      const bg = ctx.createRadialGradient(x - stoneR * 0.3, y - stoneR * 0.32, stoneR * 0.08, x, y, stoneR)
      bg.addColorStop(0, '#4b5563')
      bg.addColorStop(0.35, '#181e28')
      bg.addColorStop(1, '#05070a')
      ctx.fillStyle = bg
      ctx.beginPath()
      ctx.arc(x, y, stoneR, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)'
      ctx.lineWidth = 0.8
      ctx.stroke()
    } else {
      const wg = ctx.createRadialGradient(x - stoneR * 0.3, y - stoneR * 0.32, stoneR * 0.08, x, y, stoneR)
      wg.addColorStop(0, '#ffffff')
      wg.addColorStop(0.68, '#eceff4')
      wg.addColorStop(1, '#c3cad4')
      ctx.fillStyle = wg
      ctx.beginPath()
      ctx.arc(x, y, stoneR, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = 'rgba(30, 41, 59, 0.35)'
      ctx.lineWidth = 0.9
      ctx.stroke()
    }

    // Last-move ring marker
    if (idx === gameState.prevMove) {
      ctx.strokeStyle = v === BLACK ? '#f5c451' : '#0f172a'
      ctx.lineWidth = Math.max(1.8, stoneR * 0.16)
      ctx.beginPath()
      ctx.arc(x, y, stoneR * 0.45, 0, Math.PI * 2)
      ctx.stroke()
    }
  }

  // 8. Forbidden Ko Square Marker
  if (gameState.koPoint >= 0 && gameState.koPoint < N * N) {
    const kr = (gameState.koPoint / N) | 0
    const kc = gameState.koPoint % N
    const kx = margin + kc * step
    const ky = margin + kr * step
    const ks = stoneR * 0.65
    ctx.strokeStyle = '#dc2626'
    ctx.lineWidth = 2
    ctx.strokeRect(kx - ks * 0.5, ky - ks * 0.5, ks, ks)
  }

  // 9. Top Candidate Markers OR Hovered Principal Variation Sequence
  if (hoveredCandidate && Array.isArray(hoveredCandidate.pvMoves)) {
    const startColor = gameState.toPlay
    const seen = new Set()
    hoveredCandidate.pvMoves.forEach((mv, idxStep) => {
      if (mv < 0 || mv >= N * N || seen.has(mv)) return
      seen.add(mv)
      const r = (mv / N) | 0
      const c = mv % N
      const x = margin + c * step
      const y = margin + r * step
      const isBlackStone = (idxStep % 2 === 0) ? (startColor === BLACK) : (startColor === WHITE)

      ctx.fillStyle = isBlackStone ? 'rgba(15, 23, 42, 0.84)' : 'rgba(248, 250, 252, 0.9)'
      ctx.beginPath()
      ctx.arc(x, y, stoneR * 0.86, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = idxStep === 0 ? '#f5c451' : '#56d4dd'
      ctx.lineWidth = idxStep === 0 ? 2.4 : 1.5
      ctx.stroke()

      ctx.fillStyle = isBlackStone ? '#f8fafc' : '#0f172a'
      ctx.font = `700 ${Math.max(9, Math.round(stoneR * 0.95))}px -apple-system, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(idxStep + 1), x, y + 0.5)
    })
  } else if (showCandidates && analysis?.topCandidates?.length > 0) {
    const topList = analysis.topCandidates.slice(0, 5)
    topList.forEach((cand, idxRank) => {
      const mv = cand.move
      if (mv < 0 || mv >= N * N || cells[mv] !== 0) return
      const r = (mv / N) | 0
      const c = mv % N
      const x = margin + c * step
      const y = margin + r * step
      ctx.fillStyle = idxRank === 0 ? 'rgba(34, 197, 94, 0.88)' : 'rgba(16, 23, 35, 0.78)'
      ctx.beginPath()
      ctx.arc(x, y, stoneR * 0.58, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = idxRank === 0 ? '#fef08a' : '#56d4dd'
      ctx.lineWidth = idxRank === 0 ? 2 : 1.3
      ctx.stroke()

      ctx.fillStyle = idxRank === 0 ? '#052e16' : '#e6edf3'
      ctx.font = `700 ${Math.max(8, Math.round(stoneR * 0.65))}px -apple-system, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(idxRank + 1), x, y + 0.5)
    })
  }

  // 10. Pointer Hover Ghost Stone & Keyboard Focus Cursor
  const activeGhost = hoverCell !== null ? hoverCell : cursorCell
  if (activeGhost !== null && activeGhost >= 0 && activeGhost < N * N && cells[activeGhost] === 0 && !gameState.isGameOver) {
    const gr = (activeGhost / N) | 0
    const gc = activeGhost % N
    const gx = margin + gc * step
    const gy = margin + gr * step
    const col = humanTurnColor || gameState.toPlay
    ctx.fillStyle = col === BLACK ? 'rgba(15, 23, 42, 0.45)' : 'rgba(255, 255, 255, 0.55)'
    ctx.beginPath()
    ctx.arc(gx, gy, stoneR * 0.92, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = cursorCell === activeGhost ? '#f5c451' : 'rgba(255, 255, 255, 0.55)'
    ctx.lineWidth = cursorCell === activeGhost ? 2.2 : 1.2
    ctx.stroke()
  }

  ctx.restore()
}

export default function App() {
  const sessionRef = useRef(null)
  const gpuDeviceRef = useRef(null)
  const checkpointRef = useRef(null)
  const canvasRef = useRef(null)
  const searchSeqRef = useRef(0)
  const autoplayRef = useRef(false)

  const [modelLoaded, setModelLoaded] = useState(false)
  const [modelFileName, setModelFileName] = useState('')
  const [modelInfo, setModelInfo] = useState(null)
  const [backendLabel, setBackendLabel] = useState('Detecting...')
  const [gpuAvailable, setGpuAvailable] = useState(false)

  const [boardSize, setBoardSize] = useState(19)
  const [humanColor, setHumanColor] = useState('black') // 'black' | 'white' | 'both'
  const [difficulty, setDifficulty] = useState('standard')
  const [backendPref, setBackendPref] = useState('auto') // 'auto' | 'cpu'

  const [gameState, setGameState] = useState(null)
  const [analysis, setAnalysis] = useState(null)
  const [thinking, setThinking] = useState(false)
  const [autoplaying, setAutoplaying] = useState(false)
  const [statusMsg, setStatusMsg] = useState('Detecting WebGPU and checking for saved Golden Go checkpoint...')
  const [statusIsError, setStatusIsError] = useState(false)

  const [showHeatmap, setShowHeatmap] = useState(true)
  const [showCandidates, setShowCandidates] = useState(true)
  const [showOwnership, setShowOwnership] = useState(false)
  const [showCoords, setShowCoords] = useState(true)

  const [hoverCell, setHoverCell] = useState(null)
  const [cursorCell, setCursorCell] = useState(null)
  const [hoveredCandidate, setHoveredCandidate] = useState(null)
  const [dragActive, setDragActive] = useState(false)

  const setStatus = useCallback((msg, isError = false) => {
    setStatusMsg(msg)
    setStatusIsError(isError)
  }, [])

  const stopAutoplay = useCallback(() => {
    autoplayRef.current = false
    setAutoplaying(false)
  }, [])

  const isAiTurn = useCallback((st, hColor) => {
    if (!st || st.isGameOver || hColor === 'both') return false
    const aiCol = hColor === 'black' ? WHITE : BLACK
    return st.toPlay === aiCol
  }, [])

  const runAutoplayLoop = useCallback(async (expectedSeq) => {
    const sess = sessionRef.current
    if (!sess) {
      stopAutoplay()
      return
    }
    setThinking(true)
    setHoveredCandidate(null)

    try {
      while (autoplayRef.current && searchSeqRef.current === expectedSeq && sessionRef.current) {
        const cur = sessionRef.current.getState()
        const maxPliesCap = Math.min(420, cur.boardSize * cur.boardSize + 60)
        if (cur.isGameOver || cur.plies >= maxPliesCap) {
          const score = formatScoreHalfPts(cur.trompTaylorScoreHalfPts, cur.komiHalfPts)
          setStatus(
            cur.isGameOver
              ? `Autoplay complete (double pass). Exact Tromp-Taylor result: ${score}.`
              : `Autoplay reached ${cur.plies}-ply cap. Exact Tromp-Taylor score: ${score}.`
          )
          break
        }

        const sideName = cur.toPlayName === 'BLACK' ? 'Black' : 'White'
        setStatus(
          `Autoplay: ${sideName} pondering ply ${cur.plies + 1} ` +
          `(${sessionRef.current.difficulty.label}, ${sessionRef.current.numHops} hops on ${sessionRef.current.backend})...`
        )

        // Yield paint frame + brief pause so each stone is clearly visible and Stop responds immediately
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 45)))
        if (!autoplayRef.current || searchSeqRef.current !== expectedSeq || !sessionRef.current) break

        const res = await sessionRef.current.thinkAndPlay()
        if (searchSeqRef.current !== expectedSeq) break

        setGameState(res.state)
        setAnalysis(res.analysis)
        const capNote = res.captured.length > 0 ? ` (captured ${res.captured.length})` : ''
        const s = res.analysis.stats
        setStatus(
          `Autoplay ${sideName} played ${res.coord}${capNote} in ${s.elapsedMs} ms ` +
          `(${s.simsDone} sims, ${s.reusedVisits} reused, ${s.backend}).`
        )

        if (res.state.isGameOver) {
          const score = formatScoreHalfPts(res.state.trompTaylorScoreHalfPts, res.state.komiHalfPts)
          setStatus(`Autoplay finished by double pass. Exact Tromp-Taylor result: ${score}.`)
          break
        }
      }
    } catch (err) {
      if (searchSeqRef.current === expectedSeq) {
        setStatus(`Autoplay error: ${err?.message || String(err)}`, true)
      }
    } finally {
      if (searchSeqRef.current === expectedSeq) {
        stopAutoplay()
        setThinking(false)
      }
    }
  }, [setStatus, stopAutoplay])

  const triggerAiTurn = useCallback(async (expectedSeq) => {
    const sess = sessionRef.current
    if (!sess) return
    setThinking(true)
    setHoveredCandidate(null)
    setStatus(`Numerak Golden GNN is pondering (${sess.difficulty.label}, ${sess.numHops} hops on ${sess.backend})...`)

    // Yield one frame so the human stone and pondering indicator render immediately
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))
    if (searchSeqRef.current !== expectedSeq || !sessionRef.current) return

    let chainAutoplay = false
    try {
      const res = await sess.thinkAndPlay()
      if (searchSeqRef.current !== expectedSeq) return
      setGameState(res.state)
      setAnalysis(res.analysis)
      const capNote = res.captured.length > 0 ? ` (captured ${res.captured.length})` : ''
      const s = res.analysis.stats
      setStatus(
        `AI played ${res.coord}${capNote} in ${s.elapsedMs} ms ` +
        `(${s.simsDone} sims, ${s.reusedVisits} reused, ${s.backend}).`
      )
      if (autoplayRef.current && !res.state.isGameOver) {
        chainAutoplay = true
      } else if (res.state.isGameOver) {
        stopAutoplay()
      }
    } catch (err) {
      if (searchSeqRef.current === expectedSeq) {
        stopAutoplay()
        setStatus(`AI search error: ${err?.message || String(err)}`, true)
      }
    } finally {
      if (searchSeqRef.current === expectedSeq && !chainAutoplay) {
        setThinking(false)
      }
    }

    if (chainAutoplay && searchSeqRef.current === expectedSeq) {
      await runAutoplayLoop(expectedSeq)
    }
  }, [runAutoplayLoop, setStatus, stopAutoplay])

  const mountCheckpointObject = useCallback(async (ckptObj, sourceLabel, optsOverride = {}) => {
    stopAutoplay()
    searchSeqRef.current += 1
    const seq = searchSeqRef.current
    setThinking(false)
    setHoveredCandidate(null)

    const targetSize = optsOverride.boardSize ?? boardSize
    const targetDiff = optsOverride.difficulty ?? difficulty
    const targetBackend = optsOverride.backendPref ?? backendPref
    const targetHumanColor = optsOverride.humanColor ?? humanColor

    try {
      let dev = gpuDeviceRef.current
      if (targetBackend === 'auto' && !dev) {
        dev = await acquireWebGPUDevice()
        gpuDeviceRef.current = dev
        setGpuAvailable(Boolean(dev))
      }
      const useDevice = targetBackend === 'cpu' ? null : dev

      if (sessionRef.current) {
        sessionRef.current.destroy()
        sessionRef.current = null
      }

      const sess = await GoldenGoSession.fromCheckpoint(ckptObj, {
        device: useDevice,
        boardSize: targetSize,
        difficulty: targetDiff
      })

      if (searchSeqRef.current !== seq) {
        sess.destroy()
        return
      }

      checkpointRef.current = ckptObj
      sessionRef.current = sess
      const initState = sess.getState()
      setModelLoaded(true)
      setModelFileName(sourceLabel)
      setBackendLabel(sess.backend === 'webgpu' ? 'WebGPU Compute (i32)' : 'Pure-Integer CPU (i32)')
      setModelInfo({
        generation: ckptObj.meta?.generation ?? 1,
        checksum: ckptObj.checksum || 'n/a',
        totalWeights: ckptObj.weightStats?.totalWeights ?? ckptObj.architecture?.totalWeights ?? 0,
        sparsityPct: ckptObj.weightStats?.sparsityPct ?? 0,
        numFeatures: ckptObj.architecture?.numNodeFeatures ?? 32,
        weightTied: Boolean(ckptObj.architecture?.weightTied),
        displayName: ckptObj.meta?.displayName || 'Numerak Golden GNN'
      })
      setGameState(initState)
      setAnalysis(null)
      setCursorCell(Math.floor((targetSize * targetSize) / 2))
      setStatus(
        `Loaded Gen ${ckptObj.meta?.generation ?? 1} [${ckptObj.checksum}] from ${sourceLabel} ` +
        `(${sess.numHops} hops, ${sess.backend}).`
      )

      if (isAiTurn(initState, targetHumanColor)) {
        void triggerAiTurn(seq)
      }
    } catch (err) {
      setStatus(`Failed to load weights file: ${err?.message || String(err)}`, true)
    }
  }, [boardSize, difficulty, backendPref, humanColor, isAiTurn, setStatus, stopAutoplay, triggerAiTurn])

  const loadDefaultRepoCheckpoint = useCallback(async ({ silentIfMissing = false } = {}) => {
    for (const url of DEFAULT_MODEL_URLS) {
      try {
        const resp = await fetch(url, { cache: 'no-cache' })
        if (!resp.ok) continue
        const ckpt = await resp.json()
        await mountCheckpointObject(ckpt, url.split('/').pop())
        return true
      } catch {
        // Try next URL candidate
      }
    }
    if (!silentIfMissing) {
      setStatus('Bundled checkpoint not reachable at default URL. Use Load Weights (.json) to pick models/go/golden_go_gnn_v1.json.', true)
    } else {
      setStatus('Ready. Drop or select models/go/golden_go_gnn_v1.json to start playing.')
    }
    return false
  }, [mountCheckpointObject, setStatus])

  // Initial mount: detect WebGPU and try loading saved checkpoint automatically
  useEffect(() => {
    let active = true
    ;(async () => {
      const dev = await acquireWebGPUDevice()
      if (!active) return
      gpuDeviceRef.current = dev
      setGpuAvailable(Boolean(dev))
      setBackendLabel(dev ? 'WebGPU Available' : 'Pure-Integer CPU (i32)')
      await loadDefaultRepoCheckpoint({ silentIfMissing: true })
    })()

    return () => {
      active = false
      autoplayRef.current = false
      searchSeqRef.current += 1
      if (sessionRef.current) {
        sessionRef.current.destroy()
        sessionRef.current = null
      }
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Re-render Goban canvas whenever board, analysis, hover, or overlays change
  useEffect(() => {
    const hCol = humanColor === 'black' ? BLACK : (humanColor === 'white' ? WHITE : null)
    drawGoban(canvasRef.current, {
      gameState,
      analysis,
      hoverCell,
      cursorCell,
      hoveredCandidate,
      showHeatmap,
      showCandidates,
      showOwnership,
      showCoords,
      humanTurnColor: hCol
    })
  }, [gameState, analysis, hoverCell, cursorCell, hoveredCandidate, showHeatmap, showCandidates, showOwnership, showCoords, humanColor])

  // Resize observer keeps high-DPI goban sharp across container resizes
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      const hCol = humanColor === 'black' ? BLACK : (humanColor === 'white' ? WHITE : null)
      drawGoban(canvas, {
        gameState,
        analysis,
        hoverCell,
        cursorCell,
        hoveredCandidate,
        showHeatmap,
        showCandidates,
        showOwnership,
        showCoords,
        humanTurnColor: hCol
      })
    })
    ro.observe(canvas)
    return () => ro.disconnect()
  }, [gameState, analysis, hoverCell, cursorCell, hoveredCandidate, showHeatmap, showCandidates, showOwnership, showCoords, humanColor])

  const handleLoadWeightsFile = useCallback(async (file) => {
    if (!file) return
    setStatus(`Reading ${file.name}...`)
    try {
      const text = await file.text()
      const ckpt = JSON.parse(text)
      await mountCheckpointObject(ckpt, file.name)
    } catch (err) {
      setStatus(`Invalid checkpoint JSON (${file.name}): ${err?.message || String(err)}`, true)
    }
  }, [mountCheckpointObject, setStatus])

  const handlePlayMoveIdx = useCallback(async (moveIdx) => {
    const sess = sessionRef.current
    if (!sess || thinking || autoplayRef.current) return
    const st = sess.getState()
    if (st.isGameOver) return
    if (isAiTurn(st, humanColor)) return

    const res = sess.playMove(moveIdx)
    if (!res.ok) {
      setStatus(`Illegal move at ${formatGoCoord(moveIdx, st.boardSize)} (${res.reason}).`, true)
      return
    }

    searchSeqRef.current += 1
    const seq = searchSeqRef.current
    setGameState(res.state)
    setAnalysis(null)
    setHoveredCandidate(null)
    const capTxt = res.captured.length > 0 ? ` (captured ${res.captured.length})` : ''
    setStatus(`Played ${res.coord}${capTxt}.`)

    if (res.state.isGameOver) {
      const score = formatScoreHalfPts(res.state.trompTaylorScoreHalfPts, res.state.komiHalfPts)
      setStatus(`Game finished by double pass. Exact Tromp-Taylor result: ${score}.`)
      return
    }

    if (isAiTurn(res.state, humanColor)) {
      await triggerAiTurn(seq)
    }
  }, [thinking, humanColor, isAiTurn, setStatus, triggerAiTurn])

  const handleBoardSizeChange = useCallback(async (nextN) => {
    setBoardSize(nextN)
    const sess = sessionRef.current
    if (!sess) return
    stopAutoplay()
    searchSeqRef.current += 1
    const seq = searchSeqRef.current
    setThinking(false)
    setHoveredCandidate(null)
    const st = await sess.setBoardSize(nextN)
    setGameState(st)
    setAnalysis(null)
    setCursorCell(Math.floor((nextN * nextN) / 2))
    setStatus(`Hot-swapped same Dirty Dorf weights to ${nextN}x${nextN} (${sess.numHops} pondering hops, Komi ${(st.komiHalfPts / 2).toFixed(1)}).`)
    if (isAiTurn(st, humanColor)) {
      void triggerAiTurn(seq)
    }
  }, [humanColor, isAiTurn, setStatus, stopAutoplay, triggerAiTurn])

  const handleDifficultyChange = useCallback((nextDiff) => {
    setDifficulty(nextDiff)
    if (sessionRef.current) {
      sessionRef.current.setDifficulty(nextDiff)
      const preset = GO_DIFFICULTY_PRESETS[nextDiff]
      setStatus(`AI strength set to ${preset ? preset.label : nextDiff}.`)
    }
  }, [setStatus])

  const handleBackendPrefChange = useCallback(async (nextPref) => {
    setBackendPref(nextPref)
    if (checkpointRef.current) {
      await mountCheckpointObject(checkpointRef.current, modelFileName || 'loaded-checkpoint', {
        backendPref: nextPref
      })
    }
  }, [modelFileName, mountCheckpointObject])

  const handleHumanColorChange = useCallback((nextColor) => {
    setHumanColor(nextColor)
    const sess = sessionRef.current
    if (!sess) return
    const st = sess.getState()
    if (!thinking && !autoplayRef.current && isAiTurn(st, nextColor)) {
      searchSeqRef.current += 1
      void triggerAiTurn(searchSeqRef.current)
    }
  }, [thinking, isAiTurn, triggerAiTurn])

  const handleNewGame = useCallback(() => {
    const sess = sessionRef.current
    if (!sess) return
    stopAutoplay()
    searchSeqRef.current += 1
    const seq = searchSeqRef.current
    setThinking(false)
    setHoveredCandidate(null)
    const st = sess.newGame({ boardSize })
    setGameState(st)
    setAnalysis(null)
    setStatus(`Started fresh ${boardSize}x${boardSize} game (Komi ${(st.komiHalfPts / 2).toFixed(1)}).`)
    if (isAiTurn(st, humanColor)) {
      void triggerAiTurn(seq)
    }
  }, [boardSize, humanColor, isAiTurn, setStatus, stopAutoplay, triggerAiTurn])

  const handleUndo = useCallback(() => {
    const sess = sessionRef.current
    if (!sess) return
    stopAutoplay()
    searchSeqRef.current += 1
    setThinking(false)
    setHoveredCandidate(null)

    const u1 = sess.undoMove()
    if (!u1.ok) {
      setStatus('No moves to undo.')
      return
    }
    let curState = u1.state
    // In Human vs AI mode, undo back to the human turn if AI had already replied
    if (humanColor !== 'both' && isAiTurn(curState, humanColor) && curState.plies > 0) {
      const u2 = sess.undoMove()
      if (u2.ok) curState = u2.state
    }
    setGameState(curState)
    setAnalysis(null)
    setStatus(`Rewound to ply ${curState.plies}.`)
  }, [humanColor, isAiTurn, setStatus, stopAutoplay])

  const handleAnalyze = useCallback(async () => {
    const sess = sessionRef.current
    if (!sess || thinking || autoplayRef.current) return
    searchSeqRef.current += 1
    const seq = searchSeqRef.current
    setThinking(true)
    setStatus(`Analyzing position with ${sess.difficulty.label} (${sess.numHops} hops, ${sess.backend})...`)
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)))
    if (searchSeqRef.current !== seq) return
    try {
      const res = await sess.analyzePosition()
      if (searchSeqRef.current !== seq) return
      setAnalysis(res)
      const s = res.stats
      setStatus(
        `Analysis complete in ${s.elapsedMs} ms: best ${res.bestCoord} ` +
        `(Black winrate ${(res.winrateBlackPermille / 10).toFixed(1)}%, ${s.simsDone} sims).`
      )
    } catch (err) {
      if (searchSeqRef.current === seq) {
        setStatus(`Analysis error: ${err?.message || String(err)}`, true)
      }
    } finally {
      if (searchSeqRef.current === seq) setThinking(false)
    }
  }, [thinking, setStatus])

  const handleForceAiMove = useCallback(() => {
    const sess = sessionRef.current
    if (!sess || thinking || autoplayRef.current || gameState?.isGameOver) return
    searchSeqRef.current += 1
    void triggerAiTurn(searchSeqRef.current)
  }, [thinking, gameState, triggerAiTurn])

  const handleToggleAutoplay = useCallback(() => {
    const sess = sessionRef.current
    if (!sess) return

    if (autoplayRef.current) {
      stopAutoplay()
      searchSeqRef.current += 1
      setThinking(false)
      const cur = sess.getState()
      setStatus(`Autoplay stopped at ply ${cur.plies} (${cur.toPlayName === 'BLACK' ? 'Black' : 'White'} to move).`)
      return
    }

    const cur = sess.getState()
    if (cur.isGameOver) return

    autoplayRef.current = true
    setAutoplaying(true)

    // If an AI move is already in flight, let it finish and chain smoothly into runAutoplayLoop
    if (!thinking) {
      searchSeqRef.current += 1
      void runAutoplayLoop(searchSeqRef.current)
    }
  }, [runAutoplayLoop, setStatus, stopAutoplay, thinking])

  const handleExportSgf = useCallback(() => {
    const sess = sessionRef.current
    if (!sess) return
    const bName = humanColor === 'black' ? 'Human' : `Numerak Gen ${modelInfo?.generation ?? 1}`
    const wName = humanColor === 'white' ? 'Human' : `Numerak Gen ${modelInfo?.generation ?? 1}`
    const sgf = sess.exportSGF({ blackName: bName, whiteName: wName })
    const blob = new Blob([sgf], { type: 'application/x-go-sgf;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `numerak_go_${boardSize}x${boardSize}_ply${gameState?.plies ?? 0}.sgf`
    a.click()
    URL.revokeObjectURL(url)
    setStatus('Exported current game as SGF.')
  }, [humanColor, modelInfo, boardSize, gameState, setStatus])

  const handleLoadSgfFile = useCallback(async (file) => {
    const sess = sessionRef.current
    if (!file || !sess) return
    stopAutoplay()
    searchSeqRef.current += 1
    setThinking(false)
    try {
      const text = await file.text()
      const res = await sess.loadSGF(text)
      setBoardSize(res.boardSize)
      setGameState(res.state)
      setAnalysis(null)
      setStatus(`Loaded ${res.movesLoaded} moves on ${res.boardSize}x${res.boardSize} from ${file.name}.`)
    } catch (err) {
      setStatus(`Failed to load SGF: ${err?.message || String(err)}`, true)
    }
  }, [setStatus, stopAutoplay])

  const pointerToCell = useCallback((evt) => {
    const canvas = canvasRef.current
    if (!canvas || !gameState) return null
    const rect = canvas.getBoundingClientRect()
    const cssSize = rect.width
    const N = gameState.boardSize
    const margin = showCoords ? Math.max(24, Math.round(cssSize * 0.055)) : Math.max(16, Math.round(cssSize * 0.035))
    const gridSpan = cssSize - margin * 2
    const step = N > 1 ? gridSpan / (N - 1) : gridSpan
    const x = evt.clientX - rect.left
    const y = evt.clientY - rect.top
    const c = Math.round((x - margin) / step)
    const r = Math.round((y - margin) / step)
    if (r < 0 || r >= N || c < 0 || c >= N) return null
    const dx = x - (margin + c * step)
    const dy = y - (margin + r * step)
    if (dx * dx + dy * dy > (step * 0.48) * (step * 0.48)) return null
    return r * N + c
  }, [gameState, showCoords])

  const handleCanvasClick = useCallback((evt) => {
    if (!modelLoaded || thinking || autoplaying) return
    const idx = pointerToCell(evt)
    if (idx !== null) void handlePlayMoveIdx(idx)
  }, [modelLoaded, thinking, autoplaying, pointerToCell, handlePlayMoveIdx])

  const handleCanvasKeyDown = useCallback((evt) => {
    if (!gameState || !modelLoaded) return
    const N = gameState.boardSize
    const cur = cursorCell !== null ? cursorCell : Math.floor((N * N) / 2)
    let r = (cur / N) | 0
    let c = cur % N

    if (evt.key === 'ArrowUp') { evt.preventDefault(); r = Math.max(0, r - 1); setCursorCell(r * N + c) }
    else if (evt.key === 'ArrowDown') { evt.preventDefault(); r = Math.min(N - 1, r + 1); setCursorCell(r * N + c) }
    else if (evt.key === 'ArrowLeft') { evt.preventDefault(); c = Math.max(0, c - 1); setCursorCell(r * N + c) }
    else if (evt.key === 'ArrowRight') { evt.preventDefault(); c = Math.min(N - 1, c + 1); setCursorCell(r * N + c) }
    else if (evt.key === 'Enter' || evt.key === ' ') {
      evt.preventDefault()
      void handlePlayMoveIdx(cur)
    }
  }, [gameState, modelLoaded, cursorCell, handlePlayMoveIdx])

  const handleDrop = useCallback((evt) => {
    evt.preventDefault()
    setDragActive(false)
    const file = evt.dataTransfer?.files?.[0]
    if (!file) return
    if (file.name.toLowerCase().endsWith('.sgf')) {
      void handleLoadSgfFile(file)
    } else {
      void handleLoadWeightsFile(file)
    }
  }, [handleLoadSgfFile, handleLoadWeightsFile])

  const blackWinPct = analysis ? +(analysis.winrateBlackPermille / 10).toFixed(1) : 50.0
  const whiteWinPct = +(100 - blackWinPct).toFixed(1)
  const scoreLeadText = gameState
    ? formatScoreHalfPts(
        gameState.isGameOver ? gameState.trompTaylorScoreHalfPts : gameState.positionalScoreHalfPts,
        gameState.komiHalfPts
      )
    : 'Even'

  const turnLabel = !modelLoaded
    ? 'Load a weights file to begin playing'
    : gameState?.isGameOver
      ? `Game Over (${formatScoreHalfPts(gameState.trompTaylorScoreHalfPts, gameState.komiHalfPts)})`
      : autoplaying
        ? `Autoplay: ${gameState?.toPlayName === 'BLACK' ? 'Black' : 'White'} AI playing...`
        : thinking
          ? `${gameState?.toPlayName === 'BLACK' ? 'Black' : 'White'} AI pondering...`
          : `${gameState?.toPlayName === 'BLACK' ? 'Black' : 'White'} to move`

  return (
    <div
      className="go-shell"
      onDragEnter={(e) => { e.preventDefault(); setDragActive(true) }}
      onDragOver={(e) => { e.preventDefault(); setDragActive(true) }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false)
      }}
      onDrop={handleDrop}
    >
      {dragActive && (
        <div className="go-drop-overlay" aria-hidden="true">
          <div className="go-drop-card">
            <p className="go-drop-title">Drop Golden Go Weights (.json) or Game (.sgf)</p>
            <p className="go-drop-sub">Accepts golden_go_gnn_v1.json and any models/go/history/gen_*.json checkpoint</p>
          </div>
        </div>
      )}

      <header className="go-topbar">
        <div className="go-brand">
          <div className="go-brand-mark" aria-hidden="true">
            <span className="go-stone-dot is-black" />
            <span className="go-stone-dot is-white" />
          </div>
          <div>
            <h1 className="go-title">Numerak Golden Go Studio</h1>
            <p className="go-subtitle">
              100% Pure-Integer Multi-Scale Golden GNN &amp; Batched PUCT MCTS (5x5 to 19x19)
            </p>
          </div>
        </div>

        <div className="go-topbar-actions">
          <span className={`go-pill ${modelLoaded ? 'is-ready' : 'is-warn'}`} role="status">
            {modelLoaded
              ? `Gen ${modelInfo?.generation ?? 1} · ${modelInfo?.checksum}`
              : 'No Weights Loaded'}
          </span>
          <span className={`go-pill ${backendLabel.includes('WebGPU') ? 'is-gpu' : 'is-gold'}`}>
            {backendLabel}
          </span>
          <label className="go-btn is-primary" htmlFor="go-weights-file-input">
            Load Weights (.json)
          </label>
          <input
            id="go-weights-file-input"
            className="go-visually-hidden"
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              void handleLoadWeightsFile(f)
            }}
          />
          <button
            type="button"
            className="go-btn"
            onClick={() => void loadDefaultRepoCheckpoint({ silentIfMissing: false })}
          >
            Load Repo Gen
          </button>
        </div>
      </header>

      <div className="go-workspace">
        <main className="go-stage">
          <section className="go-board-bar" aria-label="Turn status and board overlays">
            <div className="go-turn-readout" role="status" aria-live="polite">
              <span
                className={`go-stone-dot ${gameState?.toPlay === WHITE ? 'is-white' : 'is-black'}`}
                aria-hidden="true"
              />
              <span>{turnLabel}</span>
              {(thinking || autoplaying) && <span className="go-thinking-pulse" aria-hidden="true" />}
            </div>

            <div className="go-toggles" role="group" aria-label="Goban overlays">
              <label className="go-toggle-chip">
                <input type="checkbox" checked={showHeatmap} onChange={(e) => setShowHeatmap(e.target.checked)} />
                <span>Heatmap</span>
              </label>
              <label className="go-toggle-chip">
                <input type="checkbox" checked={showCandidates} onChange={(e) => setShowCandidates(e.target.checked)} />
                <span>Top Moves</span>
              </label>
              <label className="go-toggle-chip">
                <input type="checkbox" checked={showOwnership} onChange={(e) => setShowOwnership(e.target.checked)} />
                <span>Territory</span>
              </label>
              <label className="go-toggle-chip">
                <input type="checkbox" checked={showCoords} onChange={(e) => setShowCoords(e.target.checked)} />
                <span>Coords</span>
              </label>
            </div>
          </section>

          <div className="go-goban-wrap">
            <canvas
              ref={canvasRef}
              className={`go-goban-canvas ${thinking || autoplaying ? 'is-busy' : ''}`}
              tabIndex={0}
              role="application"
              aria-label="Interactive Go board. Click an intersection or use arrow keys and Enter to place a stone."
              onMouseMove={(e) => setHoverCell(pointerToCell(e))}
              onMouseLeave={() => setHoverCell(null)}
              onClick={handleCanvasClick}
              onKeyDown={handleCanvasKeyDown}
            />

            {!modelLoaded && (
              <div className="go-empty-overlay">
                <h2>Load Golden GNN Weights to Play</h2>
                <p>
                  Drop or choose <code>models/go/golden_go_gnn_v1.json</code> (or any archived generation from
                  <code>models/go/history/</code>) to play live against the pure-integer neural engine on WebGPU or CPU.
                </p>
                <div className="go-empty-actions">
                  <label className="go-btn is-primary" htmlFor="go-weights-file-input">
                    Choose Weights (.json)
                  </label>
                  <button
                    type="button"
                    className="go-btn is-emerald"
                    onClick={() => void loadDefaultRepoCheckpoint({ silentIfMissing: false })}
                  >
                    Load Bundled Checkpoint
                  </button>
                </div>
              </div>
            )}
          </div>

          <section className="go-action-bar" aria-label="Game actions">
            <button
              type="button"
              className="go-btn"
              disabled={!modelLoaded || thinking || autoplaying || gameState?.isGameOver}
              onClick={() => void handlePlayMoveIdx(boardSize * boardSize)}
            >
              Pass
            </button>
            <button
              type="button"
              className="go-btn"
              disabled={!modelLoaded || !gameState?.plies}
              onClick={handleUndo}
            >
              Undo
            </button>
            <button
              type="button"
              className="go-btn"
              disabled={!modelLoaded || thinking || autoplaying || gameState?.isGameOver}
              onClick={() => void handleAnalyze()}
            >
              Analyze
            </button>
            <button
              type="button"
              className="go-btn"
              disabled={!modelLoaded || thinking || autoplaying || gameState?.isGameOver}
              onClick={handleForceAiMove}
            >
              AI Move
            </button>
            <button
              type="button"
              className={`go-btn ${autoplaying ? 'is-danger' : 'is-primary'}`}
              aria-pressed={autoplaying}
              disabled={!modelLoaded || (!autoplaying && gameState?.isGameOver)}
              onClick={handleToggleAutoplay}
            >
              {autoplaying ? 'Stop Autoplay' : 'Autoplay'}
            </button>
            <button
              type="button"
              className="go-btn is-emerald"
              disabled={!modelLoaded}
              onClick={handleNewGame}
            >
              New Game
            </button>
            <span className="go-action-spacer" aria-hidden="true" />
            <button
              type="button"
              className="go-btn is-ghost"
              disabled={!modelLoaded}
              onClick={handleExportSgf}
            >
              Export SGF
            </button>
            <label className="go-btn is-ghost" htmlFor="go-sgf-file-input">
              Load SGF
            </label>
            <input
              id="go-sgf-file-input"
              className="go-visually-hidden"
              type="file"
              accept=".sgf,text/plain"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                void handleLoadSgfFile(f)
              }}
            />
          </section>

          {gameState?.isGameOver && (
            <div className="go-gameover-banner" role="status" aria-live="assertive">
              <span>
                Final Exact Tromp-Taylor Score: {formatScoreHalfPts(gameState.trompTaylorScoreHalfPts, gameState.komiHalfPts)}
                {' '}· Captures B:{gameState.blackCaptures} / W:{gameState.whiteCaptures}
              </span>
              <button type="button" className="go-btn is-primary" onClick={handleNewGame}>
                Play Again
              </button>
            </div>
          )}
        </main>

        <aside className="go-sidebar" aria-label="Match settings and live neural analysis">
          <article className="go-card">
            <h2>Match Controls</h2>
            <div className="go-controls-grid">
              <div className="go-field">
                <label htmlFor="go-select-board">Board Size</label>
                <select
                  id="go-select-board"
                  value={boardSize}
                  onChange={(e) => void handleBoardSizeChange(Number(e.target.value))}
                >
                  {BOARD_SIZES.map((n) => (
                    <option key={n} value={n}>
                      {n} x {n} {n === 19 ? '(Full)' : n === 13 ? '(Medium)' : n === 9 ? '(Tactical)' : '(Micro)'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="go-field">
                <label htmlFor="go-select-color">Human Plays</label>
                <select
                  id="go-select-color"
                  value={humanColor}
                  onChange={(e) => handleHumanColorChange(e.target.value)}
                >
                  <option value="black">Black (Moves First)</option>
                  <option value="white">White (AI Moves First)</option>
                  <option value="both">Both (Analysis / Sandbox)</option>
                </select>
              </div>

              <div className="go-field">
                <label htmlFor="go-select-diff">AI Strength</label>
                <select
                  id="go-select-diff"
                  value={difficulty}
                  onChange={(e) => handleDifficultyChange(e.target.value)}
                >
                  {Object.values(GO_DIFFICULTY_PRESETS).map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="go-field">
                <label htmlFor="go-select-backend">Compute Backend</label>
                <select
                  id="go-select-backend"
                  value={backendPref}
                  onChange={(e) => void handleBackendPrefChange(e.target.value)}
                >
                  <option value="auto">
                    {gpuAvailable ? 'WebGPU GPU (Auto)' : 'Auto (CPU Fallback)'}
                  </option>
                  <option value="cpu">Pure-Integer CPU (Bit-Exact)</option>
                </select>
              </div>
            </div>
          </article>

          <article className="go-card">
            <h2>Live Evaluation</h2>
            <div className="go-score-strip">
              <div className="go-player-box">
                <span className="go-stone-dot is-black" aria-hidden="true" />
                <div>
                  <div className="go-player-name">
                    Black {humanColor === 'black' ? '(You)' : humanColor === 'white' ? '(AI)' : ''}
                  </div>
                  <div className="go-player-caps">Captures: {gameState?.blackCaptures ?? 0}</div>
                </div>
                <strong className="go-win-pct">{blackWinPct.toFixed(1)}%</strong>
              </div>

              <div className="go-player-box is-right">
                <strong className="go-win-pct">{whiteWinPct.toFixed(1)}%</strong>
                <div>
                  <div className="go-player-name">
                    White {humanColor === 'white' ? '(You)' : humanColor === 'black' ? '(AI)' : ''}
                  </div>
                  <div className="go-player-caps">Captures: {gameState?.whiteCaptures ?? 0}</div>
                </div>
                <span className="go-stone-dot is-white" aria-hidden="true" />
              </div>
            </div>

            <div
              className="go-winbar"
              style={{ '--go-black-winrate': `${blackWinPct}%` }}
              role="img"
              aria-label={`Estimated win probability: Black ${blackWinPct.toFixed(1)}%, White ${whiteWinPct.toFixed(1)}%`}
            >
              <div className="go-winbar-black" />
              <div className="go-winbar-mid" aria-hidden="true" />
            </div>

            <dl className="go-metrics-dl">
              <div>
                <dt>Position</dt>
                <dd>{scoreLeadText}</dd>
              </div>
              <div>
                <dt>Ply / Komi</dt>
                <dd>{gameState?.plies ?? 0} / {((gameState?.komiHalfPts ?? 15) / 2).toFixed(1)}</dd>
              </div>
              <div>
                <dt>Search</dt>
                <dd>
                  {analysis?.stats
                    ? `${analysis.stats.elapsedMs} ms (${analysis.stats.simsDone}s)`
                    : '--'}
                </dd>
              </div>
            </dl>
          </article>

          <article className="go-card">
            <h2>Top Candidates &amp; PV</h2>
            <p className="go-card-hint">
              Hover a candidate to preview its Principal Variation on the goban. Click to play.
            </p>
            {analysis?.topCandidates?.length > 0 ? (
              <ol className="go-cand-list">
                {analysis.topCandidates.slice(0, 6).map((c, idx) => (
                  <li key={`${c.move}-${idx}`}>
                    <button
                      type="button"
                      className={`go-cand-btn ${hoveredCandidate?.move === c.move ? 'is-hovered' : ''}`}
                      onMouseEnter={() => setHoveredCandidate(c)}
                      onMouseLeave={() => setHoveredCandidate(null)}
                      onFocus={() => setHoveredCandidate(c)}
                      onBlur={() => setHoveredCandidate(null)}
                      onClick={() => void handlePlayMoveIdx(c.move)}
                    >
                      <span className="go-cand-coord">{c.coord}</span>
                      <span className="go-cand-visits">{c.visits}v</span>
                      <span className="go-cand-win">{(c.winratePermille / 10).toFixed(1)}%</span>
                      <span className="go-cand-pv">{c.pvCoords.join(' ')}</span>
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="go-empty-note">Play a move or click Analyze to inspect GNN candidate moves and PV lines.</p>
            )}
          </article>

          <article className="go-card">
            <details className="go-details" open>
              <summary>Loaded Checkpoint Info</summary>
              <dl className="go-meta-dl">
                <div><dt>Generation</dt><dd>{modelInfo ? `Gen ${modelInfo.generation}` : '--'}</dd></div>
                <div><dt>Checksum</dt><dd>{modelInfo?.checksum || '--'}</dd></div>
                <div><dt>Weights</dt><dd>{modelInfo ? `${modelInfo.totalWeights.toLocaleString()} (${modelInfo.sparsityPct}% sparse)` : '--'}</dd></div>
                <div><dt>Hops / Feats</dt><dd>{gameState ? `${gameState.numHops} hops · ${modelInfo?.numFeatures ?? 32}-bit` : '--'}</dd></div>
                <div><dt>Tree Reuse</dt><dd>{analysis?.stats ? `${analysis.stats.reusedVisits} visits` : '--'}</dd></div>
                <div><dt>Source File</dt><dd>{modelFileName || 'None'}</dd></div>
              </dl>
            </details>
          </article>

          <article className="go-card">
            <details className="go-details">
              <summary>Move History ({gameState?.moveCoords?.length ?? 0})</summary>
              {gameState?.moveCoords?.length > 0 ? (
                <ol className="go-history-list">
                  {gameState.moveCoords.map((coord, idx) => (
                    <li
                      key={`${idx}-${coord}`}
                      className={`go-history-item ${idx === gameState.moveCoords.length - 1 ? 'is-last' : ''}`}
                    >
                      {idx + 1}.{idx % 2 === 0 ? 'B' : 'W'}:{coord}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="go-empty-note">No moves played yet.</p>
              )}
            </details>
          </article>
        </aside>
      </div>

      <footer className={`go-status-footer ${statusIsError ? 'is-error' : ''}`}>
        <span role="status" aria-live="polite">{statusMsg}</span>
        <span>Zero f32 · Pure i32 Dirty Dorf GNN · Bit-Exact WebGPU / CPU</span>
      </footer>
    </div>
  )
}
