import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { prepareSamplePlanes } from '../../../../deep_learning/GoldenNeuralWebGPU.js'
import {
  DEFAULT_TUNER_AXES,
  HEAVY_TUNER_AXES,
  PENROSE_EXHAUSTIVE_AXES,
  DEFAULT_META_AXES,
  GoldenParallelGPUArena
} from '../../../../deep_learning/GoldenDynamicTuner.js'
import { getCompactRealMnist } from '../../../shared/mnistCompactData.js'
import {
  HypervisorRpcHost,
  RPC_MSG,
  parseHypervisorQuery
} from '../../../shared/hypervisorRpc.js'

function parseIdxImages(buf) {
  const dv = new DataView(buf)
  const magic = dv.getUint32(0, false)
  if (magic !== 2051) throw new Error(`Invalid IDX image magic: ${magic}`)
  const count = dv.getUint32(4, false)
  const rows = dv.getUint32(8, false)
  const cols = dv.getUint32(12, false)
  const stride = rows * cols
  const raw = new Uint8Array(buf, 16)
  const out = new Array(count)
  for (let i = 0; i < count; i++) out[i] = raw.subarray(i * stride, (i + 1) * stride)
  return out
}

function parseIdxLabels(buf) {
  const dv = new DataView(buf)
  const magic = dv.getUint32(0, false)
  if (magic !== 2049) throw new Error(`Invalid IDX label magic: ${magic}`)
  const count = dv.getUint32(4, false)
  return new Uint8Array(buf, 8, count)
}

function MiniSparkline({ values }) {
  if (!values || values.length < 2) {
    return <span className="hv-mono" style={{ color: 'var(--hv-muted)' }}>-</span>
  }
  const w = 68
  const h = 20
  const minV = Math.min(...values)
  const maxV = Math.max(...values)
  const span = Math.max(0.5, maxV - minV)
  const pts = values.map((v, i) => {
    const x = (i / Math.max(1, values.length - 1)) * (w - 4) + 2
    const y = h - 2 - ((v - minV) / span) * (h - 4)
    return `${x.toFixed(1)},${y.toFixed(1)}`
  }).join(' ')
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-label="Val accuracy trend" style={{ display: 'block' }}>
      <polyline fill="none" stroke="#56d4dd" strokeWidth="1.6" points={pts} />
    </svg>
  )
}

function CorrBarRow({ label, val, note }) {
  const clamped = Math.max(-1, Math.min(1, Number(val) || 0))
  const pct = Math.abs(clamped) * 50
  const isPos = clamped >= 0
  return (
    <div className="hv-corr-row" title={note || `${label}: ${clamped.toFixed(3)}`}>
      <span className="hv-corr-label">{label}</span>
      <div className="hv-corr-track">
        <div className="hv-corr-mid" />
        <div
          className={`hv-corr-fill ${isPos ? 'pos' : 'neg'}`}
          style={{
            insetInlineStart: isPos ? '50%' : `${50 - pct}%`,
            inlineSize: `${pct}%`
          }}
        />
      </div>
      <span className="hv-corr-val" style={{ color: isPos ? 'var(--hv-green)' : 'var(--hv-red)' }}>
        {isPos ? '+' : ''}{clamped.toFixed(2)}
      </span>
    </div>
  )
}

function resolveAxesForPreset(preset) {
  if (preset === 'penrose') return PENROSE_EXHAUSTIVE_AXES
  if (preset === 'heavy') return HEAVY_TUNER_AXES
  return DEFAULT_TUNER_AXES
}

function buildInitialAxesPreview(preset, selfTuneMeta) {
  const axes = resolveAxesForPreset(preset)
  return {
    networkAxes: axes.map((ax) => ({
      name: ax.name,
      band: ax.band,
      enabled: true,
      lockedCh: 0,
      autoMuted: false,
      autoMuteReason: null,
      dualScore: 0,
      outcomeSpearman: 0,
      outcomePearson: 0,
      maxCoupling: 0,
      consensusLabel: null,
      channels: ax.channels.map((ch, idx) => ({
        idx,
        label: ch.label,
        tileChain: ch.tileChain || null,
        ray: 0,
        fixed: false
      }))
    })),
    metaAxes: DEFAULT_META_AXES.map((ax) => {
      const activeCh = Math.min(1, ax.channels.length - 1)
      return {
        name: ax.name,
        label: ax.label,
        band: 'meta',
        enabled: true,
        activeCh,
        activeLabel: ax.channels[activeCh].label,
        channels: ax.channels.map((ch, idx) => ({
          idx,
          label: ch.label,
          value: ch.value,
          ray: 0,
          active: idx === activeCh
        }))
      }
    }),
    selfTuneMeta
  }
}

export default function HypervisorApp({
  initialCallerConfig = null,
  callerNameProp = null,
  sessionIdProp = null,
  embedModeProp = false,
  sharedDevice = null,
  onApplyConfig = null
}) {
  const query = useMemo(() => parseHypervisorQuery(), [])
  const sessionId = sessionIdProp || query.sessionId || 'default'
  const isEmbed = Boolean(embedModeProp || query.embed)

  // WebGPU & dataset state
  const [gpuStatus, setGpuStatus] = useState({ ready: false, label: 'Initializing WebGPU...' })
  const deviceRef = useRef(null)
  const ownsDeviceRef = useRef(false)
  const arenaRef = useRef(null)
  const tilesRef = useRef([])
  const stopFlagRef = useRef(false)
  const rpcHostRef = useRef(null)

  // Hypervisor configuration controls
  const [datasetMode, setDatasetMode] = useState('compact') // 'compact' (5k) | 'full_idx' (60k)
  const [presetMode, setPresetMode] = useState('penrose')   // 'penrose' | 'heavy' | 'standard'
  const [popSize, setPopSize] = useState(9)
  const [concurrentSlots, setConcurrentSlots] = useState(4)
  const [selfTuneMeta, setSelfTuneMeta] = useState(true)
  const [autoPushBest, setAutoPushBest] = useState(true)
  const [copiedMaze, setCopiedMaze] = useState(false)

  // Programmatic RPC-supplied locks only (manual UI mute buttons removed by design)
  const rpcLocksRef = useRef({})

  // RPC caller context
  const [rpcState, setRpcState] = useState({
    transport: onApplyConfig ? 'in-process' : 'standalone',
    callerName: callerNameProp || query.callerName || null,
    callerConfig: initialCallerConfig || null,
    lastPushedId: null
  })

  // Runtime execution telemetry
  const [isRunning, setIsRunning] = useState(false)
  const [activeTileIdx, setActiveTileIdx] = useState(0)
  const activeTileIdxRef = useRef(0)
  const [tileEpoch, setTileEpoch] = useState(0)
  const tileEpochRef = useRef(0)
  const bestSeenValRef = useRef(-1)
  const lastEvalReportRef = useRef(null)
  const [statusMsg, setStatusMsg] = useState('Ready. Click Start Continuous to launch Penrose multi-phase optimization.')
  const [snapshot, setSnapshot] = useState(null)
  const [logs, setLogs] = useState([])

  useEffect(() => {
    activeTileIdxRef.current = activeTileIdx
  }, [activeTileIdx])

  useEffect(() => {
    tileEpochRef.current = tileEpoch
  }, [tileEpoch])

  const appendLog = useCallback((msg) => {
    const ts = new Date().toLocaleTimeString([], { hour12: false })
    setLogs((prev) => [`[${ts}] ${msg}`, ...prev].slice(0, 80))
  }, [])

  useEffect(() => {
    if (initialCallerConfig) {
      setRpcState((prev) => ({ ...prev, callerConfig: initialCallerConfig }))
    }
  }, [initialCallerConfig])

  // Initialize WebGPU device once (or reuse sharedDevice when embedded in-process)
  useEffect(() => {
    let cancelled = false
    async function initGpu() {
      if (sharedDevice) {
        deviceRef.current = sharedDevice
        ownsDeviceRef.current = false
        setGpuStatus({ ready: true, label: 'Shared Caller WebGPU Device' })
        appendLog('Attached to shared caller WebGPU device.')
        rpcHostRef.current?.announceReady({ hasWebGPU: true, sharedDevice: true })
        return
      }
      if (typeof navigator === 'undefined' || !navigator.gpu) {
        if (!cancelled) setGpuStatus({ ready: false, label: 'WebGPU unavailable in this browser' })
        return
      }
      try {
        const adapter = await navigator.gpu.requestAdapter()
        if (!adapter) {
          if (!cancelled) setGpuStatus({ ready: false, label: 'No WebGPU adapter found' })
          return
        }
        const dev = await adapter.requestDevice()
        if (cancelled) { dev.destroy(); return }
        deviceRef.current = dev
        ownsDeviceRef.current = true
        const info = adapter.info?.description || adapter.info?.architecture || 'WebGPU Ready'
        setGpuStatus({ ready: true, label: info })
        appendLog(`WebGPU adapter ready: ${info}`)
        rpcHostRef.current?.announceReady({ hasWebGPU: true, adapter: info })
      } catch (err) {
        if (!cancelled) setGpuStatus({ ready: false, label: `WebGPU error: ${err.message}` })
      }
    }
    initGpu()
    return () => {
      cancelled = true
      stopFlagRef.current = true
      if (arenaRef.current) {
        arenaRef.current.destroy()
        arenaRef.current = null
      }
      if (ownsDeviceRef.current && deviceRef.current) {
        try { deviceRef.current.destroy() } catch { /* ignore */ }
        deviceRef.current = null
        ownsDeviceRef.current = false
      }
    }
  }, [sharedDevice, appendLog])

  const pushConfigToCaller = useCallback((cfg, meta = {}) => {
    if (!cfg) return
    if (typeof onApplyConfig === 'function') {
      onApplyConfig(cfg, meta)
    }
    rpcHostRef.current?.pushSolvedConfig(cfg, meta)
    setRpcState((prev) => ({ ...prev, lastPushedId: meta.candidateId || 'custom' }))
    appendLog(`Auto-Synced RPC config (${meta.species || cfg.arch}, B=${cfg.batchSize}, Val=${meta.bestValAcc ?? '-'}%)`)
  }, [onApplyConfig, appendLog])

  // Prepare 3 expanding dataset tiles (fast -> medium -> full) with strictly disjoint fixed validation tail
  const prepareTiles = useCallback(async (mode) => {
    if (mode === 'full_idx') {
      setStatusMsg('Fetching local 60k/10k IDX MNIST from /__numerak_data__/...')
      const base = '/__numerak_data__/'
      const [trImgRes, trLblRes, teImgRes, teLblRes] = await Promise.all([
        fetch(`${base}train-images-idx3-ubyte`),
        fetch(`${base}train-labels-idx1-ubyte`),
        fetch(`${base}t10k-images-idx3-ubyte`),
        fetch(`${base}t10k-labels-idx1-ubyte`)
      ])
      if (!trImgRes.ok || !trLblRes.ok || !teImgRes.ok || !teLblRes.ok) {
        throw new Error('Local 60k IDX files unavailable via /__numerak_data__/; switch to Compact 5k dataset.')
      }
      const [trImgs, trLbls, teImgs, teLbls] = await Promise.all([
        trImgRes.arrayBuffer().then(parseIdxImages),
        trLblRes.arrayBuffer().then(parseIdxLabels),
        teImgRes.arrayBuffer().then(parseIdxImages),
        teLblRes.arrayBuffer().then(parseIdxLabels)
      ])

      const byClass = Array.from({ length: 10 }, () => [])
      for (let i = 0; i < trImgs.length; i++) {
        const c = trLbls[i]
        if (c >= 0 && c < 10) byClass[c].push(trImgs[i])
      }
      setStatusMsg('Preparing pixels + Torus Q=K=V curvature planes for expanding tiles...')
      await new Promise((r) => setTimeout(r, 0))

      const prepByClass = Array.from({ length: 10 }, () => [])
      for (let c = 0; c < 10; c++) {
        const arr = byClass[c]
        for (let i = 0; i < arr.length; i++) {
          const pC = prepareSamplePlanes(arr[i], { isFashion: false, useCurvature: true })
          pC.label = c
          const pR = { img: pC.img, curv: null, aux: null, planes: [pC.planes[0]], label: c }
          prepByClass[c].push({ curv: pC, raw: pR })
        }
        await new Promise((r) => setTimeout(r, 0))
      }
      const testCurv = []
      const testRaw = []
      const teLim = Math.min(2000, teImgs.length)
      for (let i = 0; i < teLim; i++) {
        const pC = prepareSamplePlanes(teImgs[i], { isFashion: false, useCurvature: true })
        pC.label = teLbls[i]
        const pR = { img: pC.img, curv: null, aux: null, planes: [pC.planes[0]], label: teLbls[i] }
        testCurv.push(pC)
        testRaw.push(pR)
      }

      const mkTile = (tileIdx, perClassTrainCap, label) => {
        const trainCurv = []
        const valCurv = []
        const trainRaw = []
        const valRaw = []
        for (let c = 0; c < 10; c++) {
          const b = prepByClass[c]
          const valStart = Math.floor(b.length * 0.9)
          const trTake = Math.min(perClassTrainCap, valStart)
          for (let i = 0; i < trTake; i++) {
            trainCurv.push(b[i].curv)
            trainRaw.push(b[i].raw)
          }
          for (let i = valStart; i < b.length; i++) {
            valCurv.push(b[i].curv)
            valRaw.push(b[i].raw)
          }
        }
        return { tileIdx, name: label, curv: { train: trainCurv, val: valCurv, test: testCurv }, raw: { train: trainRaw, val: valRaw, test: testRaw } }
      }
      return [
        mkTile(0, 450, 'Tile 0 (4.5k Fast)'),
        mkTile(1, 1350, 'Tile 1 (13.5k Mid)'),
        mkTile(2, 10000, 'Tile 2 (54k Full)')
      ]
    }

    // Default: Compact Real MNIST (instant zero-fetch browser bundle, 3 expanding tiles 1.35k -> 2.7k -> 4.5k)
    const ds = getCompactRealMnist()
    const prepByClass = Array.from({ length: 10 }, () => [])
    const testCurv = []
    const testRaw = []
    for (let c = 0; c < 10; c++) {
      for (const img of ds.trainBatches[c]) {
        const pC = prepareSamplePlanes(img, { isFashion: false, useCurvature: true })
        pC.label = c
        const pR = { img: pC.img, curv: null, aux: null, planes: [pC.planes[0]], label: c }
        prepByClass[c].push({ curv: pC, raw: pR })
      }
      for (const img of ds.testBatches[c]) {
        const pC = prepareSamplePlanes(img, { isFashion: false, useCurvature: true })
        pC.label = c
        const pR = { img: pC.img, curv: null, aux: null, planes: [pC.planes[0]], label: c }
        testCurv.push(pC)
        testRaw.push(pR)
      }
    }

    const mkTile = (tileIdx, perClassTrainCap, label) => {
      const trainCurv = []
      const valCurv = []
      const trainRaw = []
      const valRaw = []
      for (let c = 0; c < 10; c++) {
        const b = prepByClass[c]
        const valStart = Math.floor(b.length * 0.9)
        const trTake = Math.min(perClassTrainCap, valStart)
        for (let i = 0; i < trTake; i++) {
          trainCurv.push(b[i].curv)
          trainRaw.push(b[i].raw)
        }
        for (let i = valStart; i < b.length; i++) {
          valCurv.push(b[i].curv)
          valRaw.push(b[i].raw)
        }
      }
      return { tileIdx, name: label, curv: { train: trainCurv, val: valCurv, test: testCurv }, raw: { train: trainRaw, val: valRaw, test: testRaw } }
    }

    return [
      mkTile(0, 135, 'Tile 0 (1.35k Fast)'),
      mkTile(1, 270, 'Tile 1 (2.7k Mid)'),
      mkTile(2, 450, 'Tile 2 (4.5k Full)')
    ]
  }, [])

  const ensureArenaReady = useCallback(async () => {
    const dev = deviceRef.current
    if (!dev) throw new Error('WebGPU device is not ready')
    if (arenaRef.current && tilesRef.current.length > 0) {
      arenaRef.current.csp.selfTuneMeta = Boolean(selfTuneMeta)
      return { arena: arenaRef.current, tiles: tilesRef.current }
    }
    const tiles = await prepareTiles(datasetMode)
    tilesRef.current = tiles
    const axes = resolveAxesForPreset(presetMode)
    const arena = new GoldenParallelGPUArena(dev, {
      axes,
      metaAxes: DEFAULT_META_AXES,
      maxConcurrentSlots: concurrentSlots,
      seed: 2026,
      selfTuneMeta,
      callerBaseConfig: rpcState.callerConfig || {}
    })
    if (Object.keys(rpcLocksRef.current).length > 0) {
      arena.csp.setAxisLocks(rpcLocksRef.current)
    }
    setStatusMsg(`Spawning ${popSize} Penrose-composed GPU networks on ${tiles[0].name}...`)
    await arena.spawnInitialPopulation(tiles[0], popSize)
    arenaRef.current = arena
    activeTileIdxRef.current = 0
    tileEpochRef.current = 0
    bestSeenValRef.current = -1
    setActiveTileIdx(0)
    setTileEpoch(0)
    const snap = arena.getHypervisorSnapshot(tiles[0])
    setSnapshot(snap)
    rpcHostRef.current?.pushSnapshot(snap)
    appendLog(`Spawned ${popSize} Penrose networks across ${concurrentSlots} GPU slots on ${tiles[0].name}`)
    return { arena, tiles }
  }, [datasetMode, presetMode, concurrentSlots, popSize, selfTuneMeta, rpcState.callerConfig, prepareTiles, appendLog])

  const resetArena = useCallback(() => {
    stopFlagRef.current = true
    if (arenaRef.current) {
      arenaRef.current.destroy()
      arenaRef.current = null
    }
    tilesRef.current = []
    activeTileIdxRef.current = 0
    tileEpochRef.current = 0
    bestSeenValRef.current = -1
    lastEvalReportRef.current = null
    setActiveTileIdx(0)
    setTileEpoch(0)
    setSnapshot(null)
    setStatusMsg('Arena reset. Ready for continuous multi-phase solve.')
    appendLog('Reset GPU Population Arena.')
  }, [appendLog])

  const scoreTestAndFuseNow = useCallback(async () => {
    if (isRunning || !arenaRef.current || tilesRef.current.length === 0) return
    setIsRunning(true)
    try {
      const arena = arenaRef.current
      const tile = tilesRef.current[activeTileIdxRef.current] || tilesRef.current[0]
      setStatusMsg(`Evaluating held-out Test & Multi-Brain Golay-24 XNOR Superposition on ${tile.name}...`)
      const rep = await arena.evaluateFinalAndFuse(tile)
      lastEvalReportRef.current = rep
      const snap = arena.getHypervisorSnapshot(tile, rep)
      setSnapshot(snap)
      rpcHostRef.current?.pushSnapshot(snap)
      const top = rep.leaderboard[0]
      const fuseBest = rep.multiBrainFusion?.withBm?.best || rep.dualFusion?.best
      setStatusMsg(
        `Test Eval complete. Top: ${top?.testAcc}% Test / ${top?.valAcc}% Val (${top?.species})` +
        (fuseBest ? ` | Golay-24 Fusion: ${fuseBest.fusedAcc}% Test / ${fuseBest.fusedValAcc}% Val` : '')
      )
      appendLog(
        `Scored Test on ${tile.name}: Best ${top?.testAcc}% Test / ${top?.valAcc}% Val (${top?.species})` +
        (fuseBest ? ` | Fusion ${fuseBest.fusedAcc}% Test / ${fuseBest.fusedValAcc}% Val` : '')
      )
      if (autoPushBest && top?.config) {
        pushConfigToCaller(top.config, {
          candidateId: top.id,
          species: top.species,
          bestValAcc: top.bestVal,
          testAcc: top.testAcc,
          dualFusion: rep.dualFusion,
          multiBrainFusion: rep.multiBrainFusion,
          reason: 'test_eval_winner'
        })
      }
    } catch (err) {
      setStatusMsg(`Eval error: ${err.message}`)
      appendLog(`Eval error: ${err.message}`)
    } finally {
      setIsRunning(false)
    }
  }, [isRunning, autoPushBest, pushConfigToCaller, appendLog])

  const executeOneContinuousTick = useCallback(async (arena, tiles) => {
    let curTileIdx = activeTileIdxRef.current
    const tile = tiles[curTileIdx] || tiles[0]
    const nextEp = tileEpochRef.current + 1

    setStatusMsg(`${tile.name} | Phase ${arena.phase} | Ep ${nextEp}: stepping mature + fresh GPU networks...`)
    const stepRes = await arena.stepAllAliveOneEpoch(tile, { totalEpochsHint: Math.max(12, arena.totalEpochsRun + 4) })
    tileEpochRef.current = nextEp
    setTileEpoch(nextEp)

    if (nextEp % 2 === 0 && !stopFlagRef.current) {
      const pc = await arena.pruneAndCloneAtCheckpoint(tile, {
        preserveSpeciesDiversity: true,
        allowFreshStarts: true
      })
      if (pc.cloned.length > 0 || (pc.freshSpawned && pc.freshSpawned.length > 0)) {
        const cloneStr = pc.cloned.map((c) => `#${c.replacedId}->#${c.childId}(${c.species})`).join(', ')
        const freshStr = (pc.freshSpawned || []).map((f) => `FRESH #${f.childId}(${f.species})`).join(', ')
        appendLog(`${tile.name} Ep ${nextEp} Co-Opt: ${[cloneStr, freshStr].filter(Boolean).join(' | ')}`)
      }
      if (pc.metaAdapt) {
        const m = pc.metaAdapt.activeMeta
        appendLog(
          `Meta-CSP (rwd ${pc.metaAdapt.rewardBps}bps): tile=${m.tilePatience}ep, fresh=${Math.round(m.freshSpawnRatio * 100)}%, mute>=${(m.autoMuteThreshold / 1597).toFixed(2)}`
        )
      }
    }

    let freshReport = null
    const decision = arena.shouldAutoExpandTile(curTileIdx, nextEp, tiles.length)

    if (decision.action === 'expand' && curTileIdx + 1 < tiles.length && !stopFlagRef.current) {
      const nextTile = tiles[curTileIdx + 1]
      const keepNext = curTileIdx === 0 ? Math.max(5, Math.min(7, popSize - 2)) : Math.max(5, Math.min(6, popSize - 2))
      setStatusMsg(`Auto-Tiling (${decision.reason}): expanding ${tile.name} -> ${nextTile.name}...`)
      const exp = await arena.expandBoardToNextTile(tile, nextTile, { keepCount: keepNext, injectFresh: 1 })
      curTileIdx += 1
      activeTileIdxRef.current = curTileIdx
      tileEpochRef.current = 0
      setActiveTileIdx(curTileIdx)
      setTileEpoch(0)
      appendLog(
        `Auto-Expanded ${tile.name} -> ${nextTile.name}: ${exp.continued.length} mature continued + ${exp.freshOnExpanded.length} fresh Penrose start`
      )
    } else if (decision.action === 'next_phase' && !stopFlagRef.current) {
      const ph = arena.advanceContinuousPhase(tile)
      setStatusMsg(`Phase ${ph.phase} boundary on ${tile.name}: scoring Test & Golay-24 Fusion...`)
      freshReport = await arena.evaluateFinalAndFuse(tile)
      lastEvalReportRef.current = freshReport
      const top = freshReport.leaderboard[0]
      const fuseBest = freshReport.multiBrainFusion?.withBm?.best || freshReport.dualFusion?.best
      appendLog(
        `Phase ${ph.phase} Checkpoint: Top ${top?.testAcc}% Test / ${top?.valAcc}% Val (${top?.species})` +
        (fuseBest ? ` | Fusion ${fuseBest.fusedAcc}% Test / ${fuseBest.fusedValAcc}% Val` : '') +
        (ph.thawed.length > 0 ? ` | Auto-Thawed ${ph.thawed.length} sp-axes` : '')
      )
    }

    const activeTileNow = tiles[activeTileIdxRef.current] || tile
    const persistedReport = lastEvalReportRef.current
    const snap = arena.getHypervisorSnapshot(activeTileNow, persistedReport)
    setSnapshot(snap)
    rpcHostRef.current?.pushSnapshot(snap)

    if (autoPushBest && snap.bestConfig && (snap.bestValAcc > bestSeenValRef.current || freshReport)) {
      bestSeenValRef.current = Math.max(bestSeenValRef.current, snap.bestValAcc)
      pushConfigToCaller(snap.bestConfig, {
        candidateId: snap.bestCandidateId,
        bestValAcc: snap.bestValAcc,
        testAcc: freshReport?.leaderboard?.[0]?.testAcc ?? null,
        dualFusion: persistedReport?.dualFusion,
        multiBrainFusion: persistedReport?.multiBrainFusion,
        reason: freshReport ? 'phase_checkpoint' : 'continuous_best'
      })
    }

    setStatusMsg(
      `${activeTileNow.name} | Phase ${snap.phase} | Ep ${tileEpochRef.current} (${snap.totalEpochsRun} total): ` +
      `${stepRes.stepped} nets in ${(stepRes.wallMs / 1000).toFixed(2)} s | ` +
      `Auto-Muted ${snap.cool.autoMutedCount} | BestVal ${snap.bestValAcc}%`
    )
  }, [popSize, autoPushBest, pushConfigToCaller, appendLog])

  const stepOneEpoch = useCallback(async () => {
    if (isRunning) return
    stopFlagRef.current = false
    setIsRunning(true)
    try {
      const { arena, tiles } = await ensureArenaReady()
      await executeOneContinuousTick(arena, tiles)
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`)
      appendLog(`Error: ${err.message}`)
    } finally {
      setIsRunning(false)
    }
  }, [isRunning, ensureArenaReady, executeOneContinuousTick, appendLog])

  const runContinuousSolve = useCallback(async () => {
    if (isRunning) return
    stopFlagRef.current = false
    setIsRunning(true)
    try {
      const { arena, tiles } = await ensureArenaReady()
      while (!stopFlagRef.current) {
        await executeOneContinuousTick(arena, tiles)
        await new Promise((r) => setTimeout(r, 0))
      }
      setStatusMsg(`Paused at Phase ${arena.phase}, total ${arena.totalEpochsRun} epochs. Click Resume Continuous to keep pushing mature + fresh models.`)
      appendLog(`Paused continuous optimization (live GPU weights preserved).`)
    } catch (err) {
      setStatusMsg(`Run error: ${err.message}`)
      appendLog(`Run error: ${err.message}`)
    } finally {
      setIsRunning(false)
    }
  }, [isRunning, ensureArenaReady, executeOneContinuousTick, appendLog])

  const actionsRef = useRef({ runContinuousSolve, stepOneEpoch, scoreTestAndFuseNow })
  useEffect(() => {
    actionsRef.current = { runContinuousSolve, stepOneEpoch, scoreTestAndFuseNow }
  }, [runContinuousSolve, stepOneEpoch, scoreTestAndFuseNow])

  // Wire bidirectional RPC Host (iframe postMessage + cross-tab BroadcastChannel)
  useEffect(() => {
    const host = new HypervisorRpcHost({
      sessionId,
      handlers: {
        [RPC_MSG.HELLO]: (payload) => {
          setRpcState((prev) => ({
            ...prev,
            transport: host.transport,
            callerName: payload.callerName || prev.callerName || 'Remote UI'
          }))
          host.announceReady({ hasWebGPU: Boolean(deviceRef.current), sessionId })
          appendLog(`RPC HELLO from ${payload.callerName || 'Caller UI'} (${host.transport})`)
        },
        [RPC_MSG.ATTACH_CONFIG]: (payload) => {
          setRpcState((prev) => ({
            ...prev,
            transport: host.transport,
            callerName: payload.callerName || prev.callerName || 'Remote UI',
            callerConfig: payload.config || prev.callerConfig
          }))
          if (payload.preset === 'penrose' || payload.preset === 'heavy' || payload.preset === 'standard') {
            setPresetMode(payload.preset)
          }
          if (payload.axisLocks) {
            rpcLocksRef.current = { ...rpcLocksRef.current, ...payload.axisLocks }
          }
          if (arenaRef.current && payload.config) {
            arenaRef.current.csp.alignLockedChannelsFromConfig(payload.config)
            if (payload.axisLocks) arenaRef.current.csp.setAxisLocks(payload.axisLocks)
          }
          appendLog(`RPC ATTACH_CONFIG received from ${payload.callerName || 'Caller UI'} (arch=${payload.config?.arch}, B=${payload.config?.batchSize})`)
          host.announceReady({ hasWebGPU: Boolean(deviceRef.current), attached: true })
        },
        [RPC_MSG.SET_AXIS_LOCKS]: (payload) => {
          if (payload.locks) {
            rpcLocksRef.current = { ...rpcLocksRef.current, ...payload.locks }
            if (arenaRef.current) arenaRef.current.csp.setAxisLocks(payload.locks)
            appendLog(`RPC SET_AXIS_LOCKS applied programmatically (${Object.keys(payload.locks).join(', ')})`)
          }
        },
        [RPC_MSG.START_SOLVE]: (payload) => {
          if (payload?.preset === 'penrose' || payload?.preset === 'heavy' || payload?.preset === 'standard') setPresetMode(payload.preset)
          if (payload?.datasetMode === 'full_idx' || payload?.datasetMode === 'compact') setDatasetMode(payload.datasetMode)
          appendLog('RPC START_SOLVE received.')
          actionsRef.current.runContinuousSolve?.()
        },
        [RPC_MSG.STEP_EPOCH]: () => {
          appendLog('RPC STEP_EPOCH received.')
          actionsRef.current.stepOneEpoch?.()
        },
        [RPC_MSG.EXPAND_TILE]: () => {
          appendLog('RPC EXPAND_TILE received (scoring live arena).')
          actionsRef.current.scoreTestAndFuseNow?.()
        },
        [RPC_MSG.STOP_SOLVE]: () => {
          stopFlagRef.current = true
          appendLog('RPC STOP_SOLVE received.')
        },
        [RPC_MSG.REQUEST_SNAPSHOT]: () => {
          if (arenaRef.current) {
            const tile = tilesRef.current[activeTileIdxRef.current] || null
            host.pushSnapshot(arenaRef.current.getHypervisorSnapshot(tile))
          }
        }
      }
    })
    rpcHostRef.current = host
    setRpcState((prev) => ({ ...prev, transport: onApplyConfig ? 'in-process' : host.transport }))
    host.announceReady({ hasWebGPU: Boolean(deviceRef.current), sessionId })
    return () => {
      host.destroy()
      rpcHostRef.current = null
    }
  }, [sessionId, onApplyConfig, appendLog])

  const copyMazeJson = useCallback(async () => {
    const maze = snapshot?.bestMazeSolution
    if (!maze) return
    const payload = JSON.stringify({
      ...maze.baseConfig,
      tileChain: maze.tileChain,
      mazeSchedule: maze.mazeSchedule
    }, null, 2)
    try {
      await navigator.clipboard.writeText(payload)
      setCopiedMaze(true)
      appendLog(`Copied Maze Solution JSON (${maze.species}, ${maze.mazeSchedule.length} waypoints) to clipboard.`)
      setTimeout(() => setCopiedMaze(false), 1800)
    } catch {
      appendLog('Clipboard unavailable in this context; Maze Solution is also emitted via RPC.')
    }
  }, [snapshot, appendLog])

  const previewAxes = useMemo(
    () => buildInitialAxesPreview(presetMode, selfTuneMeta),
    [presetMode, selfTuneMeta]
  )
  const displayNetworkAxes = snapshot?.networkAxes || previewAxes.networkAxes
  const displayMetaAxes = snapshot?.metaAxes || previewAxes.metaAxes
  const hasLiveArena = Boolean(snapshot && snapshot.candidates?.length > 0)

  const tileLabels = datasetMode === 'full_idx'
    ? ['Tile 0 (4.5k Fast)', 'Tile 1 (13.5k Mid)', 'Tile 2 (54k Full)']
    : ['Tile 0 (1.35k Fast)', 'Tile 1 (2.7k Mid)', 'Tile 2 (4.5k Full)']

  const bestMaze = snapshot?.bestMazeSolution || null

  return (
    <div className={`hv-shell ${isEmbed ? 'is-embed' : ''}`}>
      {/* Top Command & RPC Status Bar */}
      <header className="hv-topbar">
        <div className="hv-brand">
          <div className="hv-brand-row">
            <h1 className="hv-title">Golden Dynamic CSP Hypervisor</h1>
            <span className={`hv-pill ${gpuStatus.ready ? 'is-green' : 'is-red'}`}>
              <span className="hv-dot" />
              {gpuStatus.label}
            </span>
            <span className="hv-pill is-cyan">
              RPC: {rpcState.callerName ? `${rpcState.callerName} (${rpcState.transport})` : rpcState.transport}
            </span>
            <span className="hv-pill is-gold">
              Phase {snapshot?.phase ?? 0} | Ep {snapshot?.totalEpochsRun ?? 0}
            </span>
          </div>
          <div className="hv-sub">{statusMsg}</div>
        </div>

        <div className="hv-actions">
          <button
            type="button"
            className="hv-btn is-primary"
            disabled={!gpuStatus.ready || isRunning}
            onClick={runContinuousSolve}
          >
            {hasLiveArena ? 'Resume Continuous' : 'Start Continuous'}
          </button>
          <button
            type="button"
            className="hv-btn is-danger"
            disabled={!isRunning}
            onClick={() => { stopFlagRef.current = true }}
          >
            Pause
          </button>
          <button
            type="button"
            className="hv-btn"
            disabled={!gpuStatus.ready || isRunning}
            onClick={stepOneEpoch}
          >
            Step 1 Epoch
          </button>
          <button
            type="button"
            className="hv-btn is-rpc"
            disabled={!gpuStatus.ready || isRunning || !hasLiveArena}
            onClick={scoreTestAndFuseNow}
          >
            Score Test &amp; Fuse
          </button>
          <button type="button" className="hv-btn" onClick={resetArena} disabled={isRunning || !hasLiveArena}>
            Reset
          </button>
        </div>
      </header>

      {/* Hypervisor Configuration Strip */}
      <section className="hv-ctrl-strip" aria-label="Hypervisor session settings">
        <label className="hv-field">
          Dataset
          <select value={datasetMode} disabled={isRunning} onChange={(e) => { setDatasetMode(e.target.value); resetArena() }}>
            <option value="compact">Compact Real MNIST (1.35k -&gt; 4.5k)</option>
            <option value="full_idx">Full Local IDX MNIST (4.5k -&gt; 54k)</option>
          </select>
        </label>
        <label className="hv-field">
          Tile Composition Preset
          <select value={presetMode} disabled={isRunning} onChange={(e) => { setPresetMode(e.target.value); resetArena() }}>
            <option value="penrose">Penrose Exhaustive (9 Composed Nets, 9 Param Axes)</option>
            <option value="heavy">Heavy Wider (5 Nets, 5 Axes)</option>
            <option value="standard">Standard (5 Nets, 5 Axes)</option>
          </select>
        </label>
        <label className="hv-field">
          Population
          <select value={popSize} disabled={isRunning} onChange={(e) => { setPopSize(Number(e.target.value)); resetArena() }}>
            <option value={6}>6 disparate nets</option>
            <option value={9}>9 disparate nets (all 9 Penrose)</option>
            <option value={12}>12 disparate nets</option>
          </select>
        </label>
        <label className="hv-field">
          GPU Slots
          <select value={concurrentSlots} disabled={isRunning} onChange={(e) => { setConcurrentSlots(Number(e.target.value)); resetArena() }}>
            <option value={2}>2 concurrent (hot-swap)</option>
            <option value={4}>4 concurrent (hot-swap)</option>
            <option value={6}>6 concurrent (hot-swap)</option>
            <option value={9}>9 concurrent (all-resident, zero swap)</option>
          </select>
        </label>
        <label className="hv-check">
          <input
            type="checkbox"
            checked={selfTuneMeta}
            onChange={(e) => {
              setSelfTuneMeta(e.target.checked)
              if (arenaRef.current) arenaRef.current.csp.selfTuneMeta = e.target.checked
            }}
          />
          Self-Tune Meta-CSP
        </label>
        <label className="hv-check">
          <input
            type="checkbox"
            checked={autoPushBest}
            onChange={(e) => setAutoPushBest(e.target.checked)}
          />
          Auto-Sync Best + Maze via RPC
        </label>
      </section>

      {/* Continuous Parameterized Auto-Tiling & Multi-Phase Strip */}
      <section className="hv-tile-strip" aria-label="Continuous auto-tiling and multi-phase board">
        {tileLabels.map((lbl, idx) => {
          const isActive = snapshot && activeTileIdx === idx
          const isDone = snapshot && activeTileIdx > idx
          const hist = snapshot?.tileHistory?.find((h) => h.tileIdx === idx)
          return (
            <div key={lbl} className={`hv-tile-card ${isActive ? 'is-active' : isDone ? 'is-done' : ''}`}>
              <div className="hv-tile-head">
                <span>{lbl}</span>
                <span className={`hv-pill ${isActive ? 'is-gold' : isDone ? 'is-green' : ''}`}>
                  {isActive ? `Ep ${tileEpoch} / Auto ${snapshot?.activeMeta?.tilePatience ?? 3}` : isDone ? 'Solved -> Expanded' : 'Auto-Queued'}
                </span>
              </div>
              <div className="hv-tile-meta">
                <span>{hist ? `Elite BestVal: ${hist.bestVal.toFixed(2)}%` : (isActive && snapshot ? `BestVal: ${snapshot.bestValAcc}%` : 'Valid continuation')}</span>
                <span>
                  {isActive && snapshot
                    ? `Cool ${snapshot.cool.zeroRaySampled}/${snapshot.cool.totalSampled} | Sp-Muted ${snapshot.cool.autoMutedCount}`
                    : isDone ? 'E-Rays + Fresh Injected' : 'Auto-Tiled'}
                </span>
              </div>
            </div>
          )
        })}
        <div className={`hv-tile-card ${(snapshot?.phase ?? 0) >= 3 ? 'is-active' : ''}`}>
          <div className="hv-tile-head">
            <span>Phase 3+ Continuous Co-Opt</span>
            <span className={`hv-pill ${(snapshot?.phase ?? 0) >= 3 ? 'is-violet' : ''}`}>
              {(snapshot?.phase ?? 0) >= 3 ? `Phase ${snapshot.phase} Live` : 'After Tile 2'}
            </span>
          </div>
          <div className="hv-tile-meta">
            <span>Fresh Mix: {Math.round((snapshot?.activeMeta?.freshSpawnRatio ?? 0.33) * 100)}%</span>
            <span>Per-Sp Mute: &lt; {((snapshot?.activeMeta?.autoMuteThreshold ?? 400) / 1597).toFixed(2)}</span>
          </div>
        </div>
      </section>

      {/* Main Split Workspace */}
      <div className="hv-main-grid">
        {/* Left Column: Penrose Network State Space + Per-Species Auto-Mute + Self-Tuning Meta-CSP */}
        <div className="hv-col">
          <section className="hv-card" aria-label="Network parameter state space">
            <div className="hv-card-head">
              <h2 className="hv-card-title">Penrose Tiles &amp; Parametric State Space</h2>
              <span className="hv-card-note">Per-species dual-correlation auto-muting</span>
            </div>
            <div className="hv-axis-list">
              {displayNetworkAxes.map((ax) => (
                <div key={ax.name} className={`hv-axis-row ${ax.mutedSpeciesCount > 0 ? 'is-automuted' : !ax.enabled ? 'is-locked' : ''}`}>
                  <div className="hv-axis-top">
                    <span className="hv-axis-name">
                      {ax.name}
                      <span className={`hv-band-tag ${ax.mutedSpeciesCount > 0 ? 'fixed' : ax.band}`}>
                        {ax.band === 'fixed' ? 'F_50 PENROSE' : ax.mutedSpeciesCount > 0 ? 'PER-SP MUTED' : 'F_25 PARAM'}
                      </span>
                    </span>
                    <span
                      className={`hv-pill ${ax.mutedSpeciesCount > 0 ? 'is-gold' : ax.band === 'fixed' ? 'is-violet' : 'is-cyan'}`}
                      style={{ fontSize: '10px', padding: '1px 7px' }}
                      title={ax.mutedSpeciesLabels?.length > 0 ? `Muted on species: ${ax.mutedSpeciesLabels.join(', ')}` : `Max per-species dual r=${ax.dualScore.toFixed(2)}`}
                    >
                      {ax.band === 'fixed'
                        ? `${ax.channels.length} valid tiles`
                        : ax.mutedSpeciesCount > 0
                          ? `muted on ${ax.mutedSpeciesCount} sp | r=${ax.dualScore.toFixed(2)}`
                          : `dual r=${ax.dualScore.toFixed(2)}`}
                    </span>
                  </div>
                  <div className="hv-ch-wrap">
                    {ax.channels.map((ch) => {
                      const heatCls = ch.fixed ? 'is-fixed' : ch.ray === 0 ? 'is-cool' : ch.ray <= 2 ? 'is-warm' : 'is-hot'
                      return (
                        <span
                          key={ch.label}
                          className={`hv-ch-chip is-readonly ${heatCls}`}
                          title={ch.tileChain ? `Penrose chain: ${ch.tileChain}` : `${ax.name}=${ch.label} | F_2 rays=${ch.ray}`}
                        >
                          <span>{ch.label}</span>
                          <span className="hv-ray-badge">{ch.fixed ? 'F50' : `r:${ch.ray}`}</span>
                        </span>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="hv-card" aria-label="Self-referential Meta-CSP state space">
            <div className="hv-card-head">
              <h2 className="hv-card-title">Self-Referential Meta-CSP (8 Axes)</h2>
              <span className="hv-pill is-violet">
                {selfTuneMeta ? `Auto-Solving (${snapshot?.metaSteps || 0} steps)` : 'Held Static'}
              </span>
            </div>
            <div className="hv-card-note">
              Hypervisor self-tunes pruning, rays, exploration, late-bloomer guard, expansion shift E, auto-tile horizon, fresh-start mix, and dual-correlation auto-mute threshold.
            </div>
            <div className="hv-axis-list">
              {displayMetaAxes.map((ax) => (
                <div key={ax.name} className="hv-axis-row is-meta">
                  <div className="hv-axis-top">
                    <span className="hv-axis-name">
                      {ax.label}
                      <span className="hv-band-tag meta">META</span>
                    </span>
                    <span className="hv-pill is-violet" style={{ fontSize: '10px', padding: '1px 7px' }}>
                      {ax.activeLabel}
                    </span>
                  </div>
                  <div className="hv-ch-wrap">
                    {ax.channels.map((ch) => (
                      <span
                        key={ch.label}
                        className={`hv-ch-chip is-readonly ${ch.active ? 'is-active' : ch.ray === 0 ? 'is-cool' : 'is-warm'}`}
                      >
                        <span>{ch.label}</span>
                        <span className="hv-ray-badge">r:{ch.ray}</span>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {snapshot?.metaCorrs?.length > 0 && (
              <div className="hv-corr-list">
                <div className="hv-card-note" style={{ fontWeight: 700, color: 'var(--hv-violet)' }}>
                  Meta-Parameter -&gt; Meta-Reward Golden Spearman
                </div>
                {snapshot.metaCorrs.map((mc) => (
                  <CorrBarRow key={mc.param} label={mc.label} val={mc.spearman} note={`Pearson=${mc.pearson} (n=${mc.n})`} />
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Permanent Test & Fusion Scoreboard, Population Arena, Maze Solution, Correlator, Learned E & Log */}
        <div className="hv-col">
          {/* Permanent Held-Out Test & Golay-24 XNOR Scoreboard (never pops in/out or shakes layout) */}
          <section className="hv-card" aria-label="Held-out Test and Golay-24 XNOR Superposition scoreboard">
            <div className="hv-card-head">
              <h2 className="hv-card-title">Held-Out Test &amp; Golay-24 XNOR Scoreboard</h2>
              <span className="hv-pill is-gold">
                {snapshot?.finalReport?.leaderboard?.[0]
                  ? `Top Standalone vs Parallel Fusion (${snapshot.finalReport.leaderboard.length} scored)`
                  : 'Click Score Test & Fuse or reach Phase 3'}
              </span>
            </div>
            <div className="hv-fusion-grid">
              {/* Box 1: Top Standalone Network (Val + Test) */}
              <div className="hv-fusion-box">
                <span className="hv-card-note">
                  {snapshot?.finalReport?.leaderboard?.[0]
                    ? `Top Standalone (#${snapshot.finalReport.leaderboard[0].id} ${snapshot.finalReport.leaderboard[0].species})`
                    : 'Top Standalone Network'}
                </span>
                <span className="hv-big-num">
                  {snapshot?.finalReport?.leaderboard?.[0]
                    ? `${snapshot.finalReport.leaderboard[0].testAcc}% Test`
                    : '-- Test'}
                </span>
                <span className="hv-card-note">
                  {snapshot?.finalReport?.leaderboard?.[0]
                    ? `Val ${snapshot.finalReport.leaderboard[0].valAcc ?? snapshot.finalReport.leaderboard[0].bestVal}% | ECC ${snapshot.finalReport.leaderboard[0].eccAcc ?? '-'}% (${snapshot.finalReport.leaderboard[0].eccCov ?? '-'}% cov)`
                    : 'Awaiting held-out Test evaluation'}
                </span>
              </div>

              {/* Box 2: Dual-Brain (Neural || BM) OR Neural Multi-Brain Cohort when BM absent */}
              {snapshot?.finalReport?.dualFusion ? (
                <div className="hv-fusion-box">
                  <span className="hv-card-note">
                    Dual-Brain ({snapshot.finalReport.dualFusion.neuralSpecies} || BM, {snapshot.finalReport.dualFusion.best.ratio})
                  </span>
                  <span className="hv-big-num">{snapshot.finalReport.dualFusion.best.fusedAcc}% Test</span>
                  <span className="hv-card-note">
                    Val <strong>{snapshot.finalReport.dualFusion.best.fusedValAcc}%</strong> | ECC {snapshot.finalReport.dualFusion.best.fusedEccAcc}% |
                    Dual-ECC <strong>{snapshot.finalReport.dualFusion.best.dualEccAcc}%</strong> ({snapshot.finalReport.dualFusion.best.dualEccCov}% cov)
                  </span>
                </div>
              ) : (
                <div className="hv-fusion-box">
                  <span className="hv-card-note">
                    {snapshot?.finalReport?.multiBrainFusion
                      ? `Neural Multi-Brain (${snapshot.finalReport.multiBrainFusion.members.map((m) => `#${m.id}`).join('+')})`
                      : 'Dual-Brain (Neural || BM)'}
                  </span>
                  <span className="hv-big-num">
                    {snapshot?.finalReport?.multiBrainFusion
                      ? `${snapshot.finalReport.multiBrainFusion.neuralOnlyAcc}% Test`
                      : '-- Test'}
                  </span>
                  <span className="hv-card-note">
                    {snapshot?.finalReport?.multiBrainFusion
                      ? `Val ${snapshot.finalReport.multiBrainFusion.neuralOnlyValAcc ?? '-'}% | ECC ${snapshot.finalReport.multiBrainFusion.neuralOnlyEccAcc ?? '-'}% (${snapshot.finalReport.multiBrainFusion.neuralOnlyEccCov ?? '-'}% cov)`
                      : 'Fuses top Golay-24 Neural with Sculpted BM in parallel'}
                  </span>
                </div>
              )}

              {/* Box 3: Multi-Brain + BM (when available) or Neural Cohort summary */}
              {snapshot?.finalReport?.multiBrainFusion?.withBm ? (
                <div className="hv-fusion-box">
                  <span className="hv-card-note">
                    Multi-Brain ({snapshot.finalReport.multiBrainFusion.members.map((m) => `#${m.id}`).join('+')} || BM)
                  </span>
                  <span className="hv-big-num">{snapshot.finalReport.multiBrainFusion.withBm.best.fusedAcc}% Test</span>
                  <span className="hv-card-note">
                    Val <strong>{snapshot.finalReport.multiBrainFusion.withBm.best.fusedValAcc}%</strong> | Neural-Only {snapshot.finalReport.multiBrainFusion.neuralOnlyAcc}% ({snapshot.finalReport.multiBrainFusion.neuralOnlyValAcc}% Val) |
                    Dual-ECC <strong>{snapshot.finalReport.multiBrainFusion.withBm.best.dualEccAcc}%</strong>
                  </span>
                </div>
              ) : snapshot?.finalReport?.dualFusion && snapshot?.finalReport?.multiBrainFusion ? (
                <div className="hv-fusion-box">
                  <span className="hv-card-note">
                    Neural Cohort ({snapshot.finalReport.multiBrainFusion.members.map((m) => `#${m.id}`).join('+')})
                  </span>
                  <span className="hv-big-num">{snapshot.finalReport.multiBrainFusion.neuralOnlyAcc}% Test</span>
                  <span className="hv-card-note">
                    Val <strong>{snapshot.finalReport.multiBrainFusion.neuralOnlyValAcc ?? '-'}%</strong> | ECC {snapshot.finalReport.multiBrainFusion.neuralOnlyEccAcc ?? '-'}%
                  </span>
                </div>
              ) : null}
            </div>
          </section>

          {/* Parallel Disparate GPU Population Race & Multi-Phase Lineage */}
          <section className="hv-card" aria-label="Parallel GPU candidate leaderboard">
            <div className="hv-card-head">
              <h2 className="hv-card-title">
                Multi-Phase GPU Population ({snapshot?.candidates?.filter((c) => c.alive).length || 0} Alive / {snapshot?.candidates?.length || 0} Total)
              </h2>
              <span className="hv-card-note">Mature champions &amp; juvenile-protected fresh Penrose starts optimize together</span>
            </div>
            <div className="hv-table-wrap" tabIndex={0} role="region" aria-label="Candidate leaderboard">
              <table className="hv-table">
                <thead>
                  <tr>
                    <th>ID / Lineage</th>
                    <th>Cohort / Age</th>
                    <th>Penrose Species</th>
                    <th>Batch</th>
                    <th>Cap</th>
                    <th>Ord/M</th>
                    <th>Slots/W</th>
                    <th>ReLU</th>
                    <th>Schedule</th>
                    <th>Maze</th>
                    <th>Trend</th>
                    <th>Val</th>
                    <th>BestVal</th>
                    <th>Test</th>
                    <th>ECC</th>
                  </tr>
                </thead>
                <tbody>
                  {(!snapshot || snapshot.candidates.length === 0) ? (
                    <tr>
                      <td colSpan={15} style={{ color: 'var(--hv-muted)', textAlign: 'center', padding: '18px' }}>
                        Click Start Continuous or Step 1 Epoch to spawn all Penrose-composed networks on WebGPU.
                      </td>
                    </tr>
                  ) : snapshot.candidates.map((c, idx) => (
                    <tr key={c.id} className={!c.alive ? 'is-pruned' : idx === 0 ? 'is-leader' : ''}>
                      <th className="hv-mono">
                        #{c.id}{c.parentId ? ` <- #${c.parentId}` : ''}{' '}
                        {!c.alive && <span className="hv-pill is-red" style={{ fontSize: '9.5px', padding: '0 5px' }}>pruned</span>}
                      </th>
                      <td>
                        <span className={`hv-pill ${c.isFreshStart ? 'is-cyan' : 'is-gold'}`} style={{ fontSize: '9.5px', padding: '0 6px' }}>
                          {c.isFreshStart ? `FRESH ep${c.ageEpochs}` : `MATURE ep${c.ageEpochs}`}
                        </span>
                      </td>
                      <td className="hv-mono" title={c.tileChain}>{c.species}</td>
                      <td className="hv-mono">{c.batchSize}</td>
                      <td className="hv-mono">{c.stepCap}</td>
                      <td className="hv-mono">F_{c.gradOrd}/{c.targetMarginOrd}</td>
                      <td className="hv-mono">{c.dirtySlots}L/F_{c.maxWeightOrd}</td>
                      <td className="hv-mono">{c.reluCap}</td>
                      <td className="hv-mono">{c.schedule}</td>
                      <td className="hv-mono">{c.mazeWaypoints}wp</td>
                      <td><MiniSparkline values={c.valHistory} /></td>
                      <td className="hv-mono">{c.valAcc.toFixed(2)}%</td>
                      <td className="hv-mono" style={{ color: 'var(--hv-gold)', fontWeight: 700 }}>{c.bestValAcc.toFixed(2)}%</td>
                      <td className="hv-mono" style={{ color: 'var(--hv-green)', fontWeight: 700 }}>{c.testAcc != null ? `${c.testAcc.toFixed(2)}%` : '-'}</td>
                      <td className="hv-mono">{c.eccAcc != null ? `${c.eccAcc}%` : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Recorded Parametric Maze Solution Trace */}
          <section className="hv-card" aria-label="Recorded Maze Solution parametric schedule">
            <div className="hv-card-head">
              <h2 className="hv-card-title">Recorded Maze Solution (Parametric Schedule, Zero Adam)</h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {bestMaze && (
                  <span className="hv-pill is-green">
                    #{bestMaze.candidateId} {bestMaze.species} | {bestMaze.mazeSchedule.length} waypoints
                  </span>
                )}
                <button
                  type="button"
                  className="hv-btn is-xs is-rpc"
                  disabled={!bestMaze}
                  onClick={copyMazeJson}
                >
                  {copiedMaze ? 'Copied JSON' : 'Copy Maze JSON'}
                </button>
              </div>
            </div>
            {bestMaze ? (
              <>
                <div className="hv-card-note hv-mono">
                  Tiles: {bestMaze.tileChain}
                </div>
                <div className="hv-maze-list">
                  {bestMaze.mazeSchedule.map((wp, idx) => (
                    <div key={`${wp.epoch}_${wp.event}_${idx}`} className="hv-maze-row">
                      <span className="hv-pill is-gold">Ep {wp.epoch} (T{wp.tileIdx}/P{wp.phase})</span>
                      <span className="hv-pill is-cyan">{wp.event}</span>
                      <span className="hv-mono" style={{ color: 'var(--hv-green)' }}>{wp.valAcc}%</span>
                      <span className="hv-maze-params">
                        B={wp.params.batchSize} cap={wp.params.stepCapL1},{wp.params.stepCapL2} ord=F_{wp.params.gradDivL1Ord}/M{wp.params.targetMarginOrd} slots={wp.params.dirtySlots} W=F_{wp.params.maxWeightOrd} relu={wp.params.learnReluCap ? 'PACT' : `F_${wp.params.reluCapOrd}`} {wp.params.scheduleMode}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="hv-card-note">
                As winning paths clone and cross expanding tiles, their exact pure-integer parametric schedule is recorded here for direct replay.
              </div>
            )}
          </section>

          {/* Pure-Integer Golden Spearman & Pearson Correlator */}
          <section className="hv-card" aria-label="Golden Spearman and Pearson Correlator">
            <div className="hv-card-head">
              <h2 className="hv-card-title">Pure-Integer Golden Spearman &amp; Pearson Correlator (Scaled F_17)</h2>
              <span className="hv-card-note">{snapshot?.trialCount || 0} epoch observations</span>
            </div>
            <div className="hv-corr-grid">
              <div>
                <div className="hv-card-note" style={{ marginBlockEnd: '6px', fontWeight: 700, color: 'var(--hv-cyan)' }}>
                  Parameter -&gt; ValAcc (Golden Spearman)
                </div>
                <div className="hv-corr-list">
                  {(snapshot?.outcomeCorrs || []).slice(0, 10).map((r) => (
                    <CorrBarRow key={r.param} label={r.param} val={r.spearman} note={`Spearman=${r.spearman}, Pearson=${r.pearson} (n=${r.n})`} />
                  ))}
                  {(!snapshot || snapshot.outcomeCorrs.length === 0) && (
                    <div className="hv-card-note">Run at least 1 epoch to compute live Golden correlations.</div>
                  )}
                </div>
              </div>
              <div>
                <div className="hv-card-note" style={{ marginBlockEnd: '6px', fontWeight: 700, color: 'var(--hv-gold)' }}>
                  Elite-Conditioned Couplings (Top 35%)
                </div>
                <div className="hv-corr-list">
                  {(snapshot?.elitePairCorrs || []).slice(0, 10).map((p) => (
                    <CorrBarRow
                      key={`${p.paramA}_${p.paramB}`}
                      label={`${p.paramA} x ${p.paramB}`}
                      val={p.spearman}
                      note={`Pearson=${p.pearson} (elites=${p.n})`}
                    />
                  ))}
                  {(!snapshot || snapshot.elitePairCorrs.length === 0) && (
                    <div className="hv-card-note">Cross-parameter elite couplings appear as trials accumulate.</div>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Learned Board Expansion Operator E */}
          <section className="hv-card" aria-label="Learned Board Expansion Operator E">
            <div className="hv-card-head">
              <h2 className="hv-card-title">Learned Board Expansion Operator E (Zero Hardcoded Priors)</h2>
              <span className="hv-card-note">Induced across auto-tiled stages S_0 -&gt; S_1 -&gt; S_2</span>
            </div>
            <div className="hv-exp-grid">
              {snapshot && Object.keys(snapshot.learnedExpansion || {}).length > 0 ? (
                Object.entries(snapshot.learnedExpansion).map(([k, v]) => (
                  <div key={k} className="hv-exp-item">
                    <span className="hv-axis-name">{k}</span>
                    <span className={`hv-pill ${v.mode === 'conserved' ? 'is-green' : v.mode.startsWith('shift') ? 'is-gold' : 'is-cyan'}`}>
                      {v.mode} -&gt; {v.predictedLabel}
                    </span>
                    <span className="hv-card-note hv-mono">rScale: {v.corrWithScale >= 0 ? '+' : ''}{v.corrWithScale}</span>
                  </div>
                ))
              ) : (
                <div className="hv-card-note">
                  Complete Tile 0 auto-horizon to learn cross-scale conservation and shift rays automatically.
                </div>
              )}
            </div>
          </section>

          {/* Live RPC & Solver Event Trace */}
          <section className="hv-card" aria-label="Hypervisor RPC event log">
            <div className="hv-card-head">
              <h2 className="hv-card-title">Hypervisor &amp; RPC Telemetry Log</h2>
              <span className="hv-card-note">postMessage + BroadcastChannel active</span>
            </div>
            <div className="hv-log">
              {logs.length === 0 ? <div>Waiting for WebGPU solver or external caller RPC...</div> : logs.map((line, i) => <div key={i}>{line}</div>)}
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
