import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { prepareSamplePlanes } from '../../../../deep_learning/GoldenNeuralWebGPU.js'
import {
  DEFAULT_TUNER_AXES,
  HEAVY_TUNER_AXES,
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

function buildInitialAxesPreview(preset, locks, selfTuneMeta, metaLocks) {
  const axes = preset === 'heavy' ? HEAVY_TUNER_AXES : DEFAULT_TUNER_AXES
  return {
    networkAxes: axes.map((ax) => {
      const lk = locks[ax.name]
      const enabled = lk ? lk.enabled !== false : true
      const lockedCh = lk?.lockedCh ?? 0
      return {
        name: ax.name,
        band: ax.band,
        enabled,
        lockedCh,
        channels: ax.channels.map((ch, idx) => ({
          idx,
          label: ch.label,
          ray: 0,
          fixed: !enabled && lockedCh === idx
        }))
      }
    }),
    metaAxes: DEFAULT_META_AXES.map((ax) => {
      const lk = metaLocks[ax.name]
      const enabled = lk ? lk.enabled !== false : true
      const activeCh = lk?.lockedCh ?? Math.min(1, ax.channels.length - 1)
      return {
        name: ax.name,
        label: ax.label,
        band: 'meta',
        enabled,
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
  const [presetMode, setPresetMode] = useState('standard')  // 'standard' | 'heavy'
  const [popSize, setPopSize] = useState(8)
  const [concurrentSlots, setConcurrentSlots] = useState(4)
  const [selfTuneMeta, setSelfTuneMeta] = useState(true)
  const [autoPushBest, setAutoPushBest] = useState(true)

  // Per-axis enable/lock controls (network + meta-CSP axes)
  const [axisLocks, setAxisLocks] = useState({})
  const [metaLocks, setMetaLocks] = useState({})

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
  const [statusMsg, setStatusMsg] = useState('Ready. Configure tunable axes or click Run Expanding Solve.')
  const [snapshot, setSnapshot] = useState(null)
  const [logs, setLogs] = useState([])

  useEffect(() => {
    activeTileIdxRef.current = activeTileIdx
  }, [activeTileIdx])

  const appendLog = useCallback((msg) => {
    const ts = new Date().toLocaleTimeString([], { hour12: false })
    setLogs((prev) => [`[${ts}] ${msg}`, ...prev].slice(0, 80))
  }, [])

  // Sync prop-driven caller config if embedded in-process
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
    appendLog(`RPC APPLY_CONFIG pushed (${meta.species || cfg.arch}, B=${cfg.batchSize}, Val=${meta.bestValAcc ?? '-'}%)`)
  }, [onApplyConfig, appendLog])

  // Prepare 3 expanding dataset tiles (fast -> medium -> full)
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
      setStatusMsg('Preparing pixels + Q=K=V curvature planes for 3 expanding tiles...')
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

      const mkTile = (tileIdx, perClassCap, label) => {
        const trainCurv = []
        const valCurv = []
        const trainRaw = []
        const valRaw = []
        for (let c = 0; c < 10; c++) {
          const b = prepByClass[c]
          const take = Math.min(perClassCap, b.length)
          const cut = Math.floor(take * 0.9)
          for (let i = 0; i < take; i++) {
            if (i < cut) { trainCurv.push(b[i].curv); trainRaw.push(b[i].raw) }
            else { valCurv.push(b[i].curv); valRaw.push(b[i].raw) }
          }
        }
        return { tileIdx, name: label, curv: { train: trainCurv, val: valCurv, test: testCurv }, raw: { train: trainRaw, val: valRaw, test: testRaw } }
      }
      return [
        mkTile(0, 500, 'Tile 0 (4.5k Fast)'),
        mkTile(1, 1500, 'Tile 1 (13.5k Mid)'),
        mkTile(2, 10000, 'Tile 2 (54k Full)')
      ]
    }

    // Default: Compact Real MNIST (instant zero-fetch browser bundle, 3 expanding tiles 1k -> 2.5k -> 4.5k)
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

    const mkTile = (tileIdx, perClassCap, label) => {
      const trainCurv = []
      const valCurv = []
      const trainRaw = []
      const valRaw = []
      for (let c = 0; c < 10; c++) {
        const b = prepByClass[c]
        const take = Math.min(perClassCap, b.length)
        const cut = Math.floor(take * 0.9)
        for (let i = 0; i < take; i++) {
          if (i < cut) { trainCurv.push(b[i].curv); trainRaw.push(b[i].raw) }
          else { valCurv.push(b[i].curv); valRaw.push(b[i].raw) }
        }
      }
      return { tileIdx, name: label, curv: { train: trainCurv, val: valCurv, test: testCurv }, raw: { train: trainRaw, val: valRaw, test: testRaw } }
    }

    return [
      mkTile(0, 150, 'Tile 0 (1.35k Fast)'),
      mkTile(1, 300, 'Tile 1 (2.7k Mid)'),
      mkTile(2, 500, 'Tile 2 (4.5k Full)')
    ]
  }, [])

  const applyLocksToLiveArena = useCallback((arena, netLocks, mLocks, selfMeta) => {
    if (!arena) return
    arena.csp.selfTuneMeta = Boolean(selfMeta)
    arena.csp.setAxisLocks(netLocks)
    arena.csp.setAxisLocks(mLocks)
  }, [])

  const ensureArenaReady = useCallback(async () => {
    const dev = deviceRef.current
    if (!dev) throw new Error('WebGPU device is not ready')
    if (arenaRef.current && tilesRef.current.length > 0) {
      applyLocksToLiveArena(arenaRef.current, axisLocks, metaLocks, selfTuneMeta)
      return { arena: arenaRef.current, tiles: tilesRef.current }
    }
    const tiles = await prepareTiles(datasetMode)
    tilesRef.current = tiles
    const axes = presetMode === 'heavy' ? HEAVY_TUNER_AXES : DEFAULT_TUNER_AXES
    const arena = new GoldenParallelGPUArena(dev, {
      axes,
      metaAxes: DEFAULT_META_AXES,
      maxConcurrentSlots: concurrentSlots,
      seed: 2026,
      selfTuneMeta,
      callerBaseConfig: rpcState.callerConfig || {}
    })
    applyLocksToLiveArena(arena, axisLocks, metaLocks, selfTuneMeta)
    setStatusMsg(`Spawning ${popSize} disparate parallel GPU networks on ${tiles[0].name}...`)
    await arena.spawnInitialPopulation(tiles[0], popSize)
    arenaRef.current = arena
    setActiveTileIdx(0)
    setTileEpoch(0)
    const snap = arena.getHypervisorSnapshot(tiles[0])
    setSnapshot(snap)
    rpcHostRef.current?.pushSnapshot(snap)
    appendLog(`Spawned ${popSize} disparate networks across ${concurrentSlots} concurrent GPU slots on ${tiles[0].name}`)
    return { arena, tiles }
  }, [datasetMode, presetMode, concurrentSlots, popSize, selfTuneMeta, axisLocks, metaLocks, rpcState.callerConfig, prepareTiles, applyLocksToLiveArena, appendLog])

  const resetArena = useCallback(() => {
    stopFlagRef.current = true
    if (arenaRef.current) {
      arenaRef.current.destroy()
      arenaRef.current = null
    }
    tilesRef.current = []
    setActiveTileIdx(0)
    setTileEpoch(0)
    setSnapshot(null)
    setStatusMsg('Arena reset. Ready for next expanding-board run.')
    appendLog('Reset GPU Population Arena.')
  }, [appendLog])

  const stepOneEpoch = useCallback(async () => {
    if (isRunning) return
    setIsRunning(true)
    try {
      const { arena, tiles } = await ensureArenaReady()
      const tile = tiles[activeTileIdx] || tiles[0]
      setStatusMsg(`Stepping all alive networks 1 epoch in parallel on ${tile.name}...`)
      const stepRes = await arena.stepAllAliveOneEpoch(tile, { totalEpochsHint: 12 })
      const nextEp = tileEpoch + 1
      setTileEpoch(nextEp)
      if (nextEp % 2 === 0) {
        const pc = await arena.pruneAndCloneAtCheckpoint(tile, { preserveSpeciesDiversity: true })
        if (pc.cloned.length > 0) {
          appendLog(`Prune & GPU Clone: ${pc.cloned.map((c) => `#${c.replacedId} -> #${c.childId}(${c.species})`).join(', ')}`)
        }
        if (pc.metaAdapt) {
          const m = pc.metaAdapt.activeMeta
          appendLog(`Self-Tuned Meta-CSP: prune=${Math.round(m.pruneFraction * 100)}%, explore=${m.exploreRate}%, velGuard=${m.velocityGuard}%`)
        }
      }
      const snap = arena.getHypervisorSnapshot(tile)
      setSnapshot(snap)
      rpcHostRef.current?.pushSnapshot(snap)
      setStatusMsg(`Stepped ${stepRes.stepped} nets (${stepRes.swaps} GPU hot-swaps) in ${(stepRes.wallMs / 1000).toFixed(2)} s | BestVal ${snap.bestValAcc}%`)
      if (autoPushBest && snap.bestConfig) {
        pushConfigToCaller(snap.bestConfig, {
          candidateId: snap.bestCandidateId,
          bestValAcc: snap.bestValAcc,
          reason: 'step_best'
        })
      }
    } catch (err) {
      setStatusMsg(`Error: ${err.message}`)
      appendLog(`Error: ${err.message}`)
    } finally {
      setIsRunning(false)
    }
  }, [isRunning, ensureArenaReady, activeTileIdx, tileEpoch, autoPushBest, pushConfigToCaller, appendLog])

  const expandTileNow = useCallback(async () => {
    if (isRunning) return
    setIsRunning(true)
    try {
      const { arena, tiles } = await ensureArenaReady()
      if (activeTileIdx + 1 >= tiles.length) {
        setStatusMsg('Already on the final expanded tile. Running final test evaluation & Dual-Brain Golay-24 fusion...')
        const rep = await arena.evaluateFinalAndFuse(tiles[activeTileIdx])
        const snap = arena.getHypervisorSnapshot(tiles[activeTileIdx], rep)
        setSnapshot(snap)
        rpcHostRef.current?.pushSnapshot(snap)
        setStatusMsg(`Final evaluation complete. Best Test ${rep.leaderboard[0]?.testAcc}%`)
        return
      }
      const prevTile = tiles[activeTileIdx]
      const nextTile = tiles[activeTileIdx + 1]
      const keepNext = activeTileIdx === 0 ? Math.max(4, Math.min(6, popSize - 2)) : 4
      setStatusMsg(`Expanding board ${prevTile.name} -> ${nextTile.name} (learning Expansion Operator E)...`)
      const exp = await arena.expandBoardToNextTile(prevTile, nextTile, { keepCount: keepNext })
      setActiveTileIdx(activeTileIdx + 1)
      setTileEpoch(0)
      const snap = arena.getHypervisorSnapshot(nextTile)
      setSnapshot(snap)
      rpcHostRef.current?.pushSnapshot(snap)
      appendLog(`Expanded ${prevTile.name} -> ${nextTile.name}: continued ${exp.continued.length} live GPU paths`)
      setStatusMsg(`Expanded to ${nextTile.name} with ${exp.continued.length} continued GPU paths.`)
    } catch (err) {
      setStatusMsg(`Expand error: ${err.message}`)
      appendLog(`Expand error: ${err.message}`)
    } finally {
      setIsRunning(false)
    }
  }, [isRunning, ensureArenaReady, activeTileIdx, popSize, appendLog])

  const runFullExpandingSolve = useCallback(async () => {
    if (isRunning) return
    stopFlagRef.current = false
    setIsRunning(true)
    try {
      // Fresh arena on full run
      if (arenaRef.current) {
        arenaRef.current.destroy()
        arenaRef.current = null
      }
      tilesRef.current = []
      const { arena, tiles } = await ensureArenaReady()
      const tileEpochsPlan = datasetMode === 'full_idx'
        ? [
          { epochs: 4, pruneAt: [2], keepNext: 6 },
          { epochs: 4, pruneAt: [2], keepNext: 4 },
          { epochs: presetMode === 'heavy' ? 10 : 6, pruneAt: [3, 6], keepNext: 4 }
        ]
        : [
          { epochs: 3, pruneAt: [2], keepNext: Math.max(4, Math.min(6, popSize - 2)) },
          { epochs: 3, pruneAt: [2], keepNext: 4 },
          { epochs: 4, pruneAt: [2], keepNext: 4 }
        ]

      let bestSeenVal = -1
      for (let s = 0; s < tiles.length; s++) {
        if (stopFlagRef.current) break
        const tile = tiles[s]
        const plan = tileEpochsPlan[s]
        setActiveTileIdx(s)
        setTileEpoch(0)

        for (let ep = 1; ep <= plan.epochs; ep++) {
          if (stopFlagRef.current) break
          setStatusMsg(`${tile.name} | Epoch ${ep}/${plan.epochs}: stepping parallel GPU networks...`)
          const stepRes = await arena.stepAllAliveOneEpoch(tile, { totalEpochsHint: plan.epochs + 4 })
          setTileEpoch(ep)

          if (plan.pruneAt.includes(ep) && !stopFlagRef.current) {
            const pc = await arena.pruneAndCloneAtCheckpoint(tile, { preserveSpeciesDiversity: true })
            if (pc.cloned.length > 0) {
              appendLog(`${tile.name} Ep ${ep} Prune & Clone: ${pc.cloned.map((c) => `#${c.replacedId}->#${c.childId}(${c.species})`).join(', ')}`)
            }
            if (pc.metaAdapt) {
              const m = pc.metaAdapt.activeMeta
              appendLog(`Meta-CSP Self-Tune (reward ${pc.metaAdapt.rewardBps}bps): prune=${Math.round(m.pruneFraction * 100)}%, explore=${m.exploreRate}%, vel=${m.velocityGuard}%`)
            }
          }

          const snap = arena.getHypervisorSnapshot(tile)
          setSnapshot(snap)
          rpcHostRef.current?.pushSnapshot(snap)
          if (autoPushBest && snap.bestConfig && snap.bestValAcc > bestSeenVal) {
            bestSeenVal = snap.bestValAcc
            pushConfigToCaller(snap.bestConfig, {
              candidateId: snap.bestCandidateId,
              bestValAcc: snap.bestValAcc,
              reason: 'tile_best'
            })
          }
          setStatusMsg(
            `${tile.name} Ep ${ep}/${plan.epochs}: ${stepRes.stepped} nets in ${(stepRes.wallMs / 1000).toFixed(2)} s | ` +
            `Cool ${snap.cool.zeroRaySampled}/${snap.cool.totalSampled} | BestVal ${snap.bestValAcc}%`
          )
          await new Promise((r) => setTimeout(r, 0))
        }

        if (s + 1 < tiles.length && !stopFlagRef.current) {
          const nextTile = tiles[s + 1]
          setStatusMsg(`Solved ${tile.name}. Learning Expansion Operator E -> expanding to ${nextTile.name}...`)
          const exp = await arena.expandBoardToNextTile(tile, nextTile, { keepCount: plan.keepNext })
          appendLog(`Expanded ${tile.name} -> ${nextTile.name}: ${exp.continued.length} live GPU paths continued`)
        }
      }

      if (!stopFlagRef.current) {
        const finalTile = tiles[tiles.length - 1]
        setStatusMsg('Evaluating held-out test leaderboard & Dual/Multi-Brain Golay-24 Superposition on GPU...')
        const rep = await arena.evaluateFinalAndFuse(finalTile)
        const snap = arena.getHypervisorSnapshot(finalTile, rep)
        setSnapshot(snap)
        rpcHostRef.current?.pushSnapshot(snap)
        const top = rep.leaderboard[0]
        const fuseBest = rep.multiBrainFusion?.withBm?.best || rep.dualFusion?.best
        setStatusMsg(
          `Expanding Solve complete. Top Test: ${top?.testAcc}% (${top?.species})` +
          (fuseBest ? ` | Golay-24 Fusion: ${fuseBest.fusedAcc}% (Dual-ECC ${fuseBest.dualEccAcc}% on ${fuseBest.dualEccCov}% cov)` : '')
        )
        appendLog(`Completed solve: Best Test ${top?.testAcc}%` + (fuseBest ? ` | Fusion ${fuseBest.fusedAcc}%` : ''))
        if (autoPushBest && top?.config) {
          pushConfigToCaller(top.config, {
            candidateId: top.id,
            species: top.species,
            bestValAcc: top.bestVal,
            testAcc: top.testAcc,
            dualFusion: rep.dualFusion,
            multiBrainFusion: rep.multiBrainFusion,
            reason: 'final_winner'
          })
        }
      }
    } catch (err) {
      setStatusMsg(`Run error: ${err.message}`)
      appendLog(`Run error: ${err.message}`)
    } finally {
      setIsRunning(false)
    }
  }, [isRunning, ensureArenaReady, datasetMode, presetMode, popSize, autoPushBest, pushConfigToCaller, appendLog])

  const actionsRef = useRef({ runFullExpandingSolve, stepOneEpoch, expandTileNow })
  useEffect(() => {
    actionsRef.current = { runFullExpandingSolve, stepOneEpoch, expandTileNow }
  }, [runFullExpandingSolve, stepOneEpoch, expandTileNow])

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
          if (payload.preset === 'heavy' || payload.preset === 'standard') {
            setPresetMode(payload.preset)
          }
          if (payload.axisLocks) {
            setAxisLocks((prev) => ({ ...prev, ...payload.axisLocks }))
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
            setAxisLocks((prev) => ({ ...prev, ...payload.locks }))
            if (arenaRef.current) arenaRef.current.csp.setAxisLocks(payload.locks)
            appendLog(`RPC SET_AXIS_LOCKS updated (${Object.keys(payload.locks).join(', ')})`)
          }
        },
        [RPC_MSG.START_SOLVE]: (payload) => {
          if (payload?.preset === 'heavy' || payload?.preset === 'standard') setPresetMode(payload.preset)
          if (payload?.datasetMode === 'full_idx' || payload?.datasetMode === 'compact') setDatasetMode(payload.datasetMode)
          appendLog('RPC START_SOLVE received.')
          actionsRef.current.runFullExpandingSolve?.()
        },
        [RPC_MSG.STEP_EPOCH]: () => {
          appendLog('RPC STEP_EPOCH received.')
          actionsRef.current.stepOneEpoch?.()
        },
        [RPC_MSG.EXPAND_TILE]: () => {
          appendLog('RPC EXPAND_TILE received.')
          actionsRef.current.expandTileNow?.()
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

  const toggleNetworkAxis = (axisName, currentEnabled, lockedCh) => {
    const nextEnabled = !currentEnabled
    setAxisLocks((prev) => ({ ...prev, [axisName]: { enabled: nextEnabled, lockedCh } }))
    if (arenaRef.current) {
      arenaRef.current.csp.setAxisEnabled(axisName, nextEnabled, lockedCh)
      setSnapshot(arenaRef.current.getHypervisorSnapshot(tilesRef.current[activeTileIdx] || null))
    }
  }

  const selectLockedNetworkChannel = (axisName, chIdx) => {
    setAxisLocks((prev) => ({ ...prev, [axisName]: { enabled: false, lockedCh: chIdx } }))
    if (arenaRef.current) {
      arenaRef.current.csp.setAxisEnabled(axisName, false, chIdx)
      setSnapshot(arenaRef.current.getHypervisorSnapshot(tilesRef.current[activeTileIdx] || null))
    }
  }

  const toggleMetaAxis = (axisName, currentEnabled, activeCh) => {
    const nextEnabled = !currentEnabled
    setMetaLocks((prev) => ({ ...prev, [axisName]: { enabled: nextEnabled, lockedCh: activeCh } }))
    if (arenaRef.current) {
      arenaRef.current.csp.setAxisEnabled(axisName, nextEnabled, activeCh)
      setSnapshot(arenaRef.current.getHypervisorSnapshot(tilesRef.current[activeTileIdx] || null))
    }
  }

  const selectMetaChannel = (axisName, chIdx) => {
    setMetaLocks((prev) => ({ ...prev, [axisName]: { enabled: false, lockedCh: chIdx } }))
    if (arenaRef.current) {
      arenaRef.current.csp.setAxisEnabled(axisName, false, chIdx)
      setSnapshot(arenaRef.current.getHypervisorSnapshot(tilesRef.current[activeTileIdx] || null))
    }
  }

  const previewAxes = useMemo(
    () => buildInitialAxesPreview(presetMode, axisLocks, selfTuneMeta, metaLocks),
    [presetMode, axisLocks, selfTuneMeta, metaLocks]
  )
  const displayNetworkAxes = snapshot?.networkAxes || previewAxes.networkAxes
  const displayMetaAxes = snapshot?.metaAxes || previewAxes.metaAxes

  const tileLabels = datasetMode === 'full_idx'
    ? ['Tile 0 (4.5k Fast)', 'Tile 1 (13.5k Mid)', 'Tile 2 (54k Full)']
    : ['Tile 0 (1.35k Fast)', 'Tile 1 (2.7k Mid)', 'Tile 2 (4.5k Full)']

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
            <span className="hv-pill is-gold">Session: {sessionId}</span>
          </div>
          <div className="hv-sub">{statusMsg}</div>
        </div>

        <div className="hv-actions">
          <button
            type="button"
            className="hv-btn is-primary"
            disabled={!gpuStatus.ready || isRunning}
            onClick={runFullExpandingSolve}
          >
            Run Expanding Solve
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
            className="hv-btn"
            disabled={!gpuStatus.ready || isRunning || !snapshot}
            onClick={expandTileNow}
          >
            Expand Tile
          </button>
          {isRunning ? (
            <button
              type="button"
              className="hv-btn is-danger"
              onClick={() => { stopFlagRef.current = true }}
            >
              Stop
            </button>
          ) : (
            <button type="button" className="hv-btn" onClick={resetArena} disabled={!snapshot}>
              Reset
            </button>
          )}
          <button
            type="button"
            className="hv-btn is-rpc"
            disabled={!snapshot?.bestConfig}
            onClick={() => pushConfigToCaller(snapshot.bestConfig, {
              candidateId: snapshot.bestCandidateId,
              bestValAcc: snapshot.bestValAcc,
              dualFusion: snapshot.finalReport?.dualFusion,
              multiBrainFusion: snapshot.finalReport?.multiBrainFusion,
              reason: 'manual_push'
            })}
          >
            Push Solved Config via RPC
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
          Species Preset
          <select value={presetMode} disabled={isRunning} onChange={(e) => { setPresetMode(e.target.value); resetArena() }}>
            <option value="standard">Standard (256x192 / 384x256 / 3L / Deform16 / BM 3136)</option>
            <option value="heavy">Heavy Wider (512x384 / 384x256 / 3L / Deform24 / BM 6272)</option>
          </select>
        </label>
        <label className="hv-field">
          Population
          <select value={popSize} disabled={isRunning} onChange={(e) => setPopSize(Number(e.target.value))}>
            <option value={6}>6 disparate nets</option>
            <option value={8}>8 disparate nets</option>
            <option value={10}>10 disparate nets</option>
          </select>
        </label>
        <label className="hv-field">
          GPU Slots
          <select value={concurrentSlots} disabled={isRunning} onChange={(e) => setConcurrentSlots(Number(e.target.value))}>
            <option value={2}>2 concurrent (hot-swap)</option>
            <option value={4}>4 concurrent (hot-swap)</option>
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
          Auto-Push Best via RPC
        </label>
        {rpcState.callerConfig && (
          <span className="hv-pill is-violet">
            Attached Baseline: {rpcState.callerConfig.arch} | B={rpcState.callerConfig.batchSize} | L={rpcState.callerConfig.numLayers}
          </span>
        )}
      </section>

      {/* Dynamic Expanding-Board Tile Pipeline & Rarification */}
      <section className="hv-tile-strip" aria-label="Expanding board tiles">
        {tileLabels.map((lbl, idx) => {
          const isActive = snapshot && activeTileIdx === idx
          const isDone = snapshot && activeTileIdx > idx
          const hist = snapshot?.tileHistory?.find((h) => h.tileIdx === idx)
          return (
            <div key={lbl} className={`hv-tile-card ${isActive ? 'is-active' : isDone ? 'is-done' : ''}`}>
              <div className="hv-tile-head">
                <span>{lbl}</span>
                <span className={`hv-pill ${isActive ? 'is-gold' : isDone ? 'is-green' : ''}`}>
                  {isActive ? `Active Ep ${tileEpoch}` : isDone ? 'Solved -> Expanded' : 'Queued'}
                </span>
              </div>
              <div className="hv-tile-meta">
                <span>{hist ? `Elite BestVal: ${hist.bestVal.toFixed(2)}%` : (isActive && snapshot ? `BestVal: ${snapshot.bestValAcc}%` : 'Awaiting continuation')}</span>
                <span>
                  {isActive && snapshot
                    ? `Cool ${snapshot.cool.zeroRaySampled}/${snapshot.cool.totalSampled} | Rays ${snapshot.cool.pairExclusionCount}`
                    : isDone ? 'E-Rays Projected' : 'Valid prefix'}
                </span>
              </div>
            </div>
          )
        })}
      </section>

      {/* Main Split Workspace */}
      <div className="hv-main-grid">
        {/* Left Column: Unified State-Space Axes (Network + Self-Tuning Meta-CSP) */}
        <div className="hv-col">
          <section className="hv-card" aria-label="Network parameter state space">
            <div className="hv-card-head">
              <h2 className="hv-card-title">Network State-Space Axes (F_50 / F_25 / F_2)</h2>
              <span className="hv-card-note">Toggle Tune ON/OFF or click a channel to lock in F_50</span>
            </div>
            <div className="hv-axis-list">
              {displayNetworkAxes.map((ax) => (
                <div key={ax.name} className={`hv-axis-row ${!ax.enabled ? 'is-locked' : ''}`}>
                  <div className="hv-axis-top">
                    <span className="hv-axis-name">
                      {ax.name}
                      <span className={`hv-band-tag ${ax.enabled ? ax.band : 'fixed'}`}>
                        {ax.enabled ? (ax.band === 'fixed' ? 'F_50 STRUCT' : 'F_25 TRAJ') : 'F_50 LOCKED'}
                      </span>
                    </span>
                    <button
                      type="button"
                      className={`hv-toggle ${!ax.enabled ? 'is-off' : ''}`}
                      onClick={() => toggleNetworkAxis(ax.name, ax.enabled, ax.lockedCh)}
                    >
                      {ax.enabled ? 'Tuning ON' : 'Locked OFF'}
                    </button>
                  </div>
                  <div className="hv-ch-wrap">
                    {ax.channels.map((ch) => {
                      const heatCls = ch.fixed ? 'is-fixed' : ch.ray === 0 ? 'is-cool' : ch.ray <= 2 ? 'is-warm' : 'is-hot'
                      return (
                        <button
                          key={ch.label}
                          type="button"
                          className={`hv-ch-chip ${heatCls}`}
                          title={`Click to lock ${ax.name} = ${ch.label} in F_50`}
                          onClick={() => selectLockedNetworkChannel(ax.name, ch.idx)}
                        >
                          <span>{ch.label}</span>
                          <span className="hv-ray-badge">{ch.fixed ? 'F50' : `r:${ch.ray}`}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="hv-card" aria-label="Self-referential Meta-CSP state space">
            <div className="hv-card-head">
              <h2 className="hv-card-title">Self-Referential Meta-CSP Axes (Same State Space)</h2>
              <span className="hv-pill is-violet">
                {selfTuneMeta ? `Auto-Solving (${snapshot?.metaSteps || 0} steps)` : 'Manual Lock'}
              </span>
            </div>
            <div className="hv-card-note">
              The constraint solver solves its own pruning, ray strength, exploration, late-bloomer guard, and expansion shift inside the exact same Fibonacci ray algebra.
            </div>
            <div className="hv-axis-list">
              {displayMetaAxes.map((ax) => (
                <div key={ax.name} className={`hv-axis-row is-meta ${!ax.enabled ? 'is-locked' : ''}`}>
                  <div className="hv-axis-top">
                    <span className="hv-axis-name">
                      {ax.label}
                      <span className="hv-band-tag meta">META</span>
                    </span>
                    <button
                      type="button"
                      className={`hv-toggle ${!ax.enabled ? 'is-off' : ''}`}
                      onClick={() => toggleMetaAxis(ax.name, ax.enabled, ax.activeCh)}
                    >
                      {ax.enabled ? 'Self-Tune ON' : 'Locked OFF'}
                    </button>
                  </div>
                  <div className="hv-ch-wrap">
                    {ax.channels.map((ch) => (
                      <button
                        key={ch.label}
                        type="button"
                        className={`hv-ch-chip ${ch.active ? 'is-active' : ch.ray === 0 ? 'is-cool' : 'is-warm'}`}
                        title={`Click to clamp ${ax.label} = ${ch.label}`}
                        onClick={() => selectMetaChannel(ax.name, ch.idx)}
                      >
                        <span>{ch.label}</span>
                        <span className="hv-ray-badge">r:{ch.ray}</span>
                      </button>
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

        {/* Right Column: Live Population Arena, Golden Correlator, Learned E, Fusion & RPC Log */}
        <div className="hv-col">
          {/* Dual-Brain & Multi-Brain Golay-24 Fusion Results (when available) */}
          {(snapshot?.finalReport?.dualFusion || snapshot?.finalReport?.multiBrainFusion) && (
            <section className="hv-card" aria-label="Golay-24 Dual and Multi-Brain Superposition">
              <div className="hv-card-head">
                <h2 className="hv-card-title">Golay-24 ECC Dual &amp; Multi-Brain Superposition</h2>
                <span className="hv-pill is-gold">Pure-Integer GPU LUT Decode</span>
              </div>
              <div className="hv-fusion-grid">
                {snapshot.finalReport.dualFusion && (
                  <div className="hv-fusion-box">
                    <span className="hv-card-note">
                      Dual-Brain ({snapshot.finalReport.dualFusion.neuralSpecies} || Sculpted BM, {snapshot.finalReport.dualFusion.best.ratio})
                    </span>
                    <span className="hv-big-num">{snapshot.finalReport.dualFusion.best.fusedAcc}% Test</span>
                    <span className="hv-card-note">
                      ECC {snapshot.finalReport.dualFusion.best.fusedEccAcc}% ({snapshot.finalReport.dualFusion.best.fusedEccCov}% cov) |
                      Dual-ECC Agree <strong>{snapshot.finalReport.dualFusion.best.dualEccAcc}%</strong> on {snapshot.finalReport.dualFusion.best.dualEccCov}% cov
                    </span>
                  </div>
                )}
                {snapshot.finalReport.multiBrainFusion?.withBm && (
                  <div className="hv-fusion-box">
                    <span className="hv-card-note">
                      Multi-Brain ({snapshot.finalReport.multiBrainFusion.members.map((m) => `#${m.id}`).join('+')} || BM)
                    </span>
                    <span className="hv-big-num">{snapshot.finalReport.multiBrainFusion.withBm.best.fusedAcc}% Test</span>
                    <span className="hv-card-note">
                      Neural Cohort Only: {snapshot.finalReport.multiBrainFusion.neuralOnlyAcc}% |
                      Dual-ECC Agree <strong>{snapshot.finalReport.multiBrainFusion.withBm.best.dualEccAcc}%</strong> on {snapshot.finalReport.multiBrainFusion.withBm.best.dualEccCov}% cov
                    </span>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Parallel Disparate GPU Population Race & Lineage */}
          <section className="hv-card" aria-label="Parallel GPU candidate leaderboard">
            <div className="hv-card-head">
              <h2 className="hv-card-title">
                Parallel Disparate GPU Population ({snapshot?.candidates?.filter((c) => c.alive).length || 0} Alive / {snapshot?.candidates?.length || 0} Total)
              </h2>
              <span className="hv-card-note">Hot-swapped across {concurrentSlots} live GPU slots | 1 epoch per wave</span>
            </div>
            <div className="hv-table-wrap" tabIndex={0} role="region" aria-label="Candidate leaderboard">
              <table className="hv-table">
                <thead>
                  <tr>
                    <th>ID / Lineage</th>
                    <th>Species</th>
                    <th>Batch</th>
                    <th>StepCap</th>
                    <th>Ord</th>
                    <th>Slots</th>
                    <th>Schedule</th>
                    <th>Trend</th>
                    <th>Val</th>
                    <th>BestVal</th>
                    <th>ECC</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {(!snapshot || snapshot.candidates.length === 0) ? (
                    <tr>
                      <td colSpan={12} style={{ color: 'var(--hv-muted)', textAlign: 'center', padding: '18px' }}>
                        Click Run Expanding Solve or Step 1 Epoch to spawn parallel disparate networks on WebGPU.
                      </td>
                    </tr>
                  ) : snapshot.candidates.map((c, idx) => (
                    <tr key={c.id} className={!c.alive ? 'is-pruned' : idx === 0 ? 'is-leader' : ''}>
                      <th className="hv-mono">
                        #{c.id}{c.parentId ? ` <- #${c.parentId}` : ''}{' '}
                        {!c.alive && <span className="hv-pill is-red" style={{ fontSize: '9.5px', padding: '0 5px' }}>pruned</span>}
                      </th>
                      <td className="hv-mono">{c.species}</td>
                      <td className="hv-mono">{c.batchSize}</td>
                      <td className="hv-mono">{c.stepCap}</td>
                      <td className="hv-mono">F_{c.gradOrd}</td>
                      <td className="hv-mono">{c.dirtySlots}L</td>
                      <td className="hv-mono">{c.schedule}</td>
                      <td><MiniSparkline values={c.valHistory} /></td>
                      <td className="hv-mono">{c.valAcc.toFixed(2)}%</td>
                      <td className="hv-mono" style={{ color: 'var(--hv-gold)', fontWeight: 700 }}>{c.bestValAcc.toFixed(2)}%</td>
                      <td className="hv-mono">{c.eccAcc != null ? `${c.eccAcc}%` : '-'}</td>
                      <td>
                        <button
                          type="button"
                          className="hv-btn is-xs is-rpc"
                          onClick={() => {
                            const fullCand = arenaRef.current?.candidates?.find((x) => x.id === c.id)
                            if (fullCand) {
                              pushConfigToCaller({ ...fullCand.config }, {
                                candidateId: c.id,
                                species: c.species,
                                bestValAcc: c.bestValAcc,
                                reason: 'candidate_pick'
                              })
                            }
                          }}
                        >
                          Apply
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
                  {(snapshot?.outcomeCorrs || []).slice(0, 8).map((r) => (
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
                  {(snapshot?.elitePairCorrs || []).slice(0, 8).map((p) => (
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
              <span className="hv-card-note">Induced across solved tiles S_0 -&gt; S_1 -&gt; S_2</span>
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
                  Complete or expand Tile 0 to learn cross-scale conservation and shift rays automatically.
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
