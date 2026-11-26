import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import {
  GoldenNeuralWebGPUEngine,
  DEFAULT_GPU_CONFIG,
  prepareSamplePlanes
} from '../../../../deep_learning/GoldenNeuralWebGPU.js'
import { getCompactRealMnist } from '../../../shared/mnistCompactData.js'
import { getCompactRealFashion } from '../../../shared/fashionCompactData.js'
import { buildVisualGraph, ARCH_PRESETS, HIDDEN_ACTIVATION_OPTIONS } from './graphSchema.js'
import GraphCanvas from './components/GraphCanvas.jsx'
import InspectorPanel from './components/InspectorPanel.jsx'
import InferenceLab from './components/InferenceLab.jsx'
import {
  HypervisorRpcClient,
  buildHypervisorUrl,
  generateSessionId
} from '../../../shared/hypervisorRpc.js'
import HypervisorApp from '../../hypervisor-viz/src/App.jsx'
import '../../hypervisor-viz/src/index.css'

const ACT_SHORT = Object.fromEntries(HIDDEN_ACTIVATION_OPTIONS.map((o) => [o.id, o.short]))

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
  for (let i = 0; i < count; i++) {
    out[i] = raw.subarray(i * stride, (i + 1) * stride)
  }
  return out
}

function parseIdxLabels(buf) {
  const dv = new DataView(buf)
  const magic = dv.getUint32(0, false)
  if (magic !== 2049) throw new Error(`Invalid IDX label magic: ${magic}`)
  const count = dv.getUint32(4, false)
  return new Uint8Array(buf, 8, count)
}

function splitCompactDataset(compactDs, maxTrainSamples) {
  const trainRaw = []
  const valRaw = []
  const testRaw = []
  const perClassMax = Math.max(10, Math.floor(maxTrainSamples / 10))

  for (let c = 0; c < 10; c++) {
    const tr = compactDs.trainBatches[c] || []
    const take = Math.min(tr.length, perClassMax)
    const valCut = Math.max(5, Math.floor(take * 0.1))
    const trCut = Math.max(1, take - valCut)
    for (let i = 0; i < take; i++) {
      const entry = { img: tr[i], label: c }
      if (i < trCut) trainRaw.push(entry)
      else valRaw.push(entry)
    }
    const te = compactDs.testBatches[c] || []
    for (let i = 0; i < te.length; i++) {
      testRaw.push({ img: te[i], label: c })
    }
  }
  return { trainRaw, valRaw, testRaw }
}

function splitFullIdxDataset(idxPool, maxTrainSamples) {
  const totalTr = Math.min(idxPool.trainImages.length, maxTrainSamples)
  const valCount = Math.min(10000, Math.max(200, Math.floor(totalTr * 0.15)))
  const trainCount = Math.max(100, totalTr - valCount)
  const trainRaw = new Array(trainCount)
  for (let i = 0; i < trainCount; i++) {
    trainRaw[i] = { img: idxPool.trainImages[i], label: idxPool.trainLabels[i] }
  }
  const valRaw = new Array(valCount)
  for (let i = 0; i < valCount; i++) {
    const src = trainCount + i
    valRaw[i] = { img: idxPool.trainImages[src], label: idxPool.trainLabels[src] }
  }
  const testLen = Math.min(idxPool.testImages.length, 10000)
  const testRaw = new Array(testLen)
  for (let i = 0; i < testLen; i++) {
    testRaw[i] = { img: idxPool.testImages[i], label: idxPool.testLabels[i] }
  }
  return { trainRaw, valRaw, testRaw }
}

async function buildPreparedSplitAsync(rawEntries, opts, onProgress = null, baseDone = 0, grandTotal = 0) {
  const out = new Array(rawEntries.length)
  const chunk = 1500
  for (let i = 0; i < rawEntries.length; i++) {
    const p = prepareSamplePlanes(rawEntries[i].img, opts)
    p.label = rawEntries[i].label
    out[i] = p
    if ((i + 1) % chunk === 0 && i + 1 < rawEntries.length) {
      if (onProgress) onProgress(baseDone + i + 1, grandTotal)
      await new Promise((r) => setTimeout(r, 0))
    }
  }
  if (onProgress) onProgress(baseDone + rawEntries.length, grandTotal)
  return out
}

export default function App() {
  const [config, setConfig] = useState(() => ({
    ...DEFAULT_GPU_CONFIG,
    maxTrainSamples: 4500,
    batchSize: 64,
    epochs: 12
  }))
  const [selectedNodeId, setSelectedNodeId] = useState('layer1')
  const [activeTab, setActiveTab] = useState('activations')

  const [gpuState, setGpuState] = useState({ ready: false, label: 'Initializing WebGPU...', error: null })
  const [isTraining, setIsTraining] = useState(false)
  const [statusMsg, setStatusMsg] = useState('Ready to compile and train on WebGPU.')
  const [activePulse, setActivePulse] = useState(false)

  const [meta, setMeta] = useState(null)
  const [telemetry, setTelemetry] = useState(null)
  const [history, setHistory] = useState([])
  const [runs, setRuns] = useState([])
  const [drawGrid, setDrawGrid] = useState(() => new Uint8Array(784))
  const [liveSnap, setLiveSnap] = useState(null)

  const [fullIdxPools, setFullIdxPools] = useState({ mnist: null, fashion: null })
  const [loadingFullIdx, setLoadingFullIdx] = useState(false)
  const [fullIdxNote, setFullIdxNote] = useState('')

  // Hypervisor RPC bridge + native <dialog> integration
  const hvSessionId = useMemo(() => generateSessionId('ng'), [])
  const [hvOpen, setHvOpen] = useState(false)
  const [hvMode, setHvMode] = useState('direct') // 'direct' (shared GPU) | 'iframe' (postMessage RPC)
  const [hvRpcBanner, setHvRpcBanner] = useState(null)
  const hvDialogRef = useRef(null)
  const hvIframeRef = useRef(null)
  const hvRpcClientRef = useRef(null)
  const configRef = useRef(config)
  configRef.current = config

  const engineRef = useRef(null)
  const deviceRef = useRef(null)
  const stopFlagRef = useRef(false)
  const prepCacheRef = useRef(new Map())
  const fileInputRef = useRef(null)
  const trainedConfigSigRef = useRef('')

  const compactMnist = useMemo(() => getCompactRealMnist(), [])
  const compactFashion = useMemo(() => getCompactRealFashion(), [])

  const applyHypervisorSolvedConfig = useCallback((solvedCfg, metaInfo = {}) => {
    if (!solvedCfg || typeof solvedCfg !== 'object') return
    const allowedKeys = Object.keys(DEFAULT_GPU_CONFIG)
    const patch = {}
    for (const key of allowedKeys) {
      if (key === 'dataset' || key === 'maxTrainSamples') continue
      if (Object.prototype.hasOwnProperty.call(solvedCfg, key) && solvedCfg[key] !== undefined) {
        patch[key] = solvedCfg[key]
      }
    }
    if (Array.isArray(solvedCfg.mazeSchedule) && solvedCfg.mazeSchedule.length > 0) {
      patch.mazeSchedule = solvedCfg.mazeSchedule
    }
    if (Object.keys(patch).length === 0) return
    setConfig((prev) => ({ ...prev, ...patch }))
    const tag = metaInfo.species || patch.arch || 'solved'
    const accStr = metaInfo.testAcc != null
      ? `Test ${metaInfo.testAcc}%`
      : (metaInfo.bestValAcc != null ? `Val ${metaInfo.bestValAcc}%` : 'synced')
    const idTag = metaInfo.candidateId ? `#${metaInfo.candidateId} ` : ''
    const summary = `RPC Applied ${idTag}${tag} (${accStr})`
    setHvRpcBanner({ summary, ts: Date.now() })
    setStatusMsg(`Hypervisor RPC applied ${idTag}${tag} (B=${patch.batchSize ?? configRef.current.batchSize}) -> ${accStr}.`)
  }, [])

  // Persistent Hypervisor RPC client (works across iframe postMessage & detached BroadcastChannel tabs)
  useEffect(() => {
    const client = new HypervisorRpcClient({
      sessionId: hvSessionId,
      callerName: 'Golden Neural Graph Studio',
      onReady: () => {
        client.attachConfig(configRef.current)
      },
      onApplyConfig: (solvedCfg, payload) => {
        applyHypervisorSolvedConfig(solvedCfg, payload)
      }
    })
    hvRpcClientRef.current = client
    return () => {
      client.destroy()
      hvRpcClientRef.current = null
    }
  }, [hvSessionId, applyHypervisorSolvedConfig])

  const openHypervisorDialog = useCallback(() => {
    setHvOpen(true)
    const dlg = hvDialogRef.current
    if (dlg && !dlg.open) {
      dlg.showModal()
    }
    hvRpcClientRef.current?.attachConfig(configRef.current)
  }, [])

  const closeHypervisorDialog = useCallback(() => {
    const dlg = hvDialogRef.current
    if (dlg && dlg.open) {
      dlg.close()
    }
    setHvOpen(false)
  }, [])

  const pushConfigToHypervisor = useCallback(() => {
    const iframeWin = hvIframeRef.current?.contentWindow || null
    if (iframeWin) hvRpcClientRef.current?.attachTargetWindow(iframeWin)
    hvRpcClientRef.current?.attachConfig(configRef.current)
    setHvRpcBanner({
      summary: `Pushed ${configRef.current.arch} (B=${configRef.current.batchSize}) to Hypervisor`,
      ts: Date.now()
    })
  }, [])

  const hypervisorEmbedUrl = useMemo(
    () => buildHypervisorUrl('/examples/hypervisor-viz-app/', {
      sessionId: hvSessionId,
      embed: true,
      callerName: 'Golden Neural Graph Studio'
    }),
    [hvSessionId]
  )

  const hypervisorDetachedUrl = useMemo(
    () => buildHypervisorUrl('/examples/hypervisor-viz-app/', {
      sessionId: hvSessionId,
      embed: false,
      callerName: 'Golden Neural Graph Studio'
    }),
    [hvSessionId]
  )

  // Initialize WebGPU device and compile shared integer pipelines once
  useEffect(() => {
    let cancelled = false
    async function boot() {
      if (typeof navigator === 'undefined' || !navigator.gpu) {
        setGpuState({
          ready: false,
          label: 'WebGPU Unavailable',
          error: 'This browser does not expose navigator.gpu. Open in Chrome, Edge, or Safari with WebGPU enabled.'
        })
        return
      }
      try {
        const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
        if (!adapter) throw new Error('No WebGPU adapter found on this system.')
        const device = await adapter.requestDevice()
        if (cancelled) return
        deviceRef.current = device
        const eng = new GoldenNeuralWebGPUEngine(device)
        await eng.initPipelines()
        if (cancelled) {
          eng.destroy()
          return
        }
        engineRef.current = eng
        const info = adapter.info
        const gpuName = info?.description || info?.architecture || info?.vendor || 'WebGPU Compute'
        setGpuState({ ready: true, label: gpuName, error: null })
        setStatusMsg('Pure-integer WGSL compute shaders compiled. Press Train on GPU.')
      } catch (err) {
        if (!cancelled) {
          setGpuState({ ready: false, label: 'WebGPU Init Error', error: String(err?.message || err) })
        }
      }
    }
    boot()
    return () => {
      cancelled = true
      stopFlagRef.current = true
      if (engineRef.current) {
        engineRef.current.destroy()
        engineRef.current = null
      }
    }
  }, [])

  // Seed drawing pad with a real test digit/garment whenever dataset switches
  useEffect(() => {
    const compact = config.dataset === 'fashion' ? compactFashion : compactMnist
    const sample = compact.testBatches[3]?.[0] || compact.testBatches[0]?.[0]
    if (sample) setDrawGrid(new Uint8Array(sample))
    setLiveSnap(null)
  }, [config.dataset, compactMnist, compactFashion])

  const datasetStatus = useMemo(() => {
    const fullPool = fullIdxPools[config.dataset]
    if (fullPool) {
      return {
        label: `Full IDX (${fullPool.trainImages.length.toLocaleString()} tr / ${fullPool.testImages.length.toLocaleString()} te)`,
        maxAvailable: fullPool.trainImages.length,
        loadingFull: loadingFullIdx,
        fullNote: fullIdxNote
      }
    }
    const isFashion = config.dataset === 'fashion'
    return {
      label: isFashion ? 'Compact Pack (2,500 tr / 500 te)' : 'Compact Pack (5,000 tr / 250 te)',
      maxAvailable: isFashion ? 2500 : 5000,
      loadingFull: loadingFullIdx,
      fullNote: fullIdxNote
    }
  }, [config.dataset, fullIdxPools, loadingFullIdx, fullIdxNote])

  const updateConfig = useCallback((patch) => {
    setConfig((prev) => {
      const next = { ...prev, ...patch }
      if (patch.dataset && patch.dataset !== prev.dataset) {
        const cap = fullIdxPools[patch.dataset]
          ? fullIdxPools[patch.dataset].trainImages.length
          : (patch.dataset === 'fashion' ? 2500 : 5000)
        next.maxTrainSamples = Math.min(cap, Math.max(2000, cap))
      }
      return next
    })
  }, [fullIdxPools])

  const getPreparedSplits = useCallback(async (cfg, onProgress = null) => {
    const isFashion = cfg.dataset === 'fashion'
    const fullPool = fullIdxPools[cfg.dataset]
    const poolTag = fullPool ? `full_${fullPool.trainImages.length}` : 'compact'
    const maxCap = fullPool ? fullPool.trainImages.length : (isFashion ? 2500 : 5000)
    const sampleCap = Math.min(cfg.maxTrainSamples, maxCap)
    const cacheKey = `${cfg.dataset}|${poolTag}|${sampleCap}|${cfg.useCurvature ? 1 : 0}|${(isFashion && cfg.useOctaveSeam) ? 1 : 0}|${cfg.featureActivation}`

    const cached = prepCacheRef.current.get(cacheKey)
    if (cached) return cached

    const rawSplits = fullPool
      ? splitFullIdxDataset(fullPool, sampleCap)
      : splitCompactDataset(isFashion ? compactFashion : compactMnist, sampleCap)

    const prepOpts = {
      isFashion,
      useCurvature: cfg.useCurvature,
      useOctaveSeam: isFashion && cfg.useOctaveSeam,
      featureActivation: cfg.featureActivation
    }
    const grandTotal = rawSplits.trainRaw.length + rawSplits.valRaw.length + rawSplits.testRaw.length
    const train = await buildPreparedSplitAsync(rawSplits.trainRaw, prepOpts, onProgress, 0, grandTotal)
    const val = await buildPreparedSplitAsync(rawSplits.valRaw, prepOpts, onProgress, rawSplits.trainRaw.length, grandTotal)
    const test = await buildPreparedSplitAsync(rawSplits.testRaw, prepOpts, onProgress, rawSplits.trainRaw.length + rawSplits.valRaw.length, grandTotal)
    const result = { train, val, test }

    if (prepCacheRef.current.size > 4) {
      const firstKey = prepCacheRef.current.keys().next().value
      prepCacheRef.current.delete(firstKey)
    }
    prepCacheRef.current.set(cacheKey, result)
    return result
  }, [fullIdxPools, compactMnist, compactFashion])

  const runSingleInference = useCallback(async (gridOverride = null) => {
    const eng = engineRef.current
    if (!eng || !eng._layout) return
    const targetGrid = gridOverride || drawGrid
    try {
      setActivePulse(true)
      const snap = await eng.inferSingle(targetGrid)
      setLiveSnap(snap)
      setTimeout(() => setActivePulse(false), 450)
    } catch (err) {
      setStatusMsg(`Inference error: ${err?.message || err}`)
      setActivePulse(false)
    }
  }, [drawGrid])

  const executeRun = useCallback(async (runCfg, { clearHist = true } = {}) => {
    const eng = engineRef.current
    if (!eng || !gpuState.ready) return null

    stopFlagRef.current = false
    setIsTraining(true)
    if (clearHist) setHistory([])

    try {
      const archInfo = ARCH_PRESETS.find((p) => p.id === runCfg.arch)
      setStatusMsg(`Preparing integer feature planes for ${archInfo?.label || runCfg.arch}...`)
      await new Promise((r) => setTimeout(r, 10))

      const splits = await getPreparedSplits(runCfg, (done, total) => {
        const prepVerb = runCfg.useCurvature
          ? 'Extracting Torus Q=K=V curvature planes'
          : (runCfg.dataset === 'fashion' && runCfg.useOctaveSeam
            ? 'Extracting silhouette + multi-octave seam planes'
            : 'Packing pure-integer silhouette planes')
        setStatusMsg(`${prepVerb}: ${done.toLocaleString()} / ${total.toLocaleString()}...`)
      })
      const setupMeta = eng.setup(splits.train, splits.val, splits.test, runCfg)
      setMeta(setupMeta)
      trainedConfigSigRef.current = JSON.stringify(runCfg)

      const histPoints = []
      let totalGpuMs = 0

      if (runCfg.arch === 'unified_bm') {
        setStatusMsg(
          setupMeta.cachedHit
            ? `1-Shot Boltzmann Bus cache hit (${setupMeta.totalCells.toLocaleString()} slots, 0 ms imprint). Evaluating on GPU...`
            : `1-shot imprinted ${setupMeta.totalCells.toLocaleString()} slots in ${setupMeta.imprintMs.toFixed(0)} ms. Evaluating on GPU...`
        )
        const valEv = await eng.evaluate('val')
        const teEv = await eng.evaluate('test')
        const tel = await eng.readTelemetry()
        totalGpuMs = setupMeta.imprintMs + teEv.evalMs
        const pt = { epoch: 1, valAcc: valEv.acc, testAcc: teEv.acc, eccAcc: teEv.eccAcc, epochMs: setupMeta.imprintMs }
        histPoints.push(pt)
        setHistory([pt])
        setTelemetry(tel)
        const eccStr = teEv.eccAcc != null ? `Golay ECC ${teEv.eccAcc.toFixed(2)}%` : 'Direct 10-Class'
        setStatusMsg(
          `1-Shot Boltzmann Bus complete${setupMeta.cachedHit ? ' (cached)' : ''}: Test ${teEv.acc.toFixed(2)}% | ${eccStr} | GPU eval ${teEv.usPerSample.toFixed(1)} us/img`
        )
        const snap = await eng.inferSingle(drawGrid)
        setLiveSnap(snap)

        const rec = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          archLabel: `${archInfo?.label || runCfg.arch}${setupMeta.cachedHit ? ' (Cached)' : ''}`,
          dataset: runCfg.dataset === 'fashion' ? 'Fashion' : 'MNIST',
          actSig: `1-Shot / ${ACT_SHORT[runCfg.outputActivation]}`,
          batchSize: runCfg.batchSize,
          epochs: 1,
          testAcc: teEv.acc,
          eccAcc: teEv.eccAcc,
          gpuSec: totalGpuMs / 1000,
          throughput: (splits.test.length * 1000) / Math.max(0.1, teEv.evalMs)
        }
        setRuns((prev) => [rec, ...prev].slice(0, 14))
        return rec
      }

      const epochs = Math.max(1, runCfg.epochs | 0)
      let lastTe = null
      let bestValAcc = -1
      let bestValEp = 0
      for (let ep = 1; ep <= epochs; ep++) {
        if (stopFlagRef.current) break
        setStatusMsg(`GPU Epoch ${ep}/${epochs} (${archInfo?.label}, ${runCfg.numLayers}L)...`)
        const trRes = await eng.trainEpoch(ep, { totalEpochs: epochs, shouldStop: () => stopFlagRef.current })
        totalGpuMs += trRes.epochMs
        const valEv = await eng.evaluate('val')
        const teEv = await eng.evaluate('test')
        if (valEv.acc > bestValAcc) {
          bestValAcc = valEv.acc
          bestValEp = ep
          if (runCfg.autoKeepBestVal) await eng.snapshotWeights()
        }
        lastTe = teEv
        const tel = await eng.readTelemetry()

        const pt = {
          epoch: ep,
          valAcc: valEv.acc,
          testAcc: teEv.acc,
          eccAcc: teEv.eccAcc,
          epochMs: trRes.epochMs
        }
        histPoints.push(pt)
        setHistory([...histPoints])
        setTelemetry(tel)
        const headTag = teEv.eccAcc != null ? `ECC ${teEv.eccAcc.toFixed(2)}%` : 'Direct-10'
        setStatusMsg(
          `Ep ${ep}/${epochs}: Test ${teEv.acc.toFixed(2)}% | Val ${valEv.acc.toFixed(2)}% | ${headTag} | ${trRes.epochMs.toFixed(0)} ms/ep (${Math.round(trRes.throughput).toLocaleString()} img/s)`
        )
        await new Promise((r) => setTimeout(r, 0))
      }

      if (lastTe) {
        let restoredNote = ''
        if (runCfg.autoKeepBestVal && bestValEp > 0 && bestValEp < histPoints.length) {
          const restored = await eng.restoreWeights()
          if (restored) {
            lastTe = await eng.evaluate('test')
            const tel = await eng.readTelemetry()
            setTelemetry(tel)
            restoredNote = ` (Restored Best-Val Ep ${bestValEp}: Val ${bestValAcc.toFixed(2)}%, Test ${lastTe.acc.toFixed(2)}%)`
            setStatusMsg(
              `Run complete${restoredNote} | ${(totalGpuMs / 1000).toFixed(2)}s GPU`
            )
          }
        }
        const snap = await eng.inferSingle(drawGrid)
        setLiveSnap(snap)
        const totalSamplesSeen = splits.train.length * histPoints.length
        const depthTag = runCfg.numLayers > 1 ? ` (${runCfg.numLayers}L)` : ''
        const kanTag = (runCfg.arch === 'deform_2d' && runCfg.kanBeforeDeform)
          ? '+PreKAN'
          : (runCfg.enableKanQkv ? (runCfg.numLayers > 1 && runCfg.kanBetweenLayers ? '+InterKAN' : '+KAN') : '')
        const rec = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          archLabel: `${archInfo?.label || runCfg.arch}${depthTag}${kanTag}`,
          dataset: runCfg.dataset === 'fashion' ? 'Fashion' : 'MNIST',
          actSig: `${ACT_SHORT[runCfg.hiddenActivation] || runCfg.hiddenActivation} / ${ACT_SHORT[runCfg.attnActivation]} / ${ACT_SHORT[runCfg.outputActivation]}`,
          batchSize: runCfg.batchSize,
          epochs: histPoints.length,
          testAcc: lastTe.acc,
          eccAcc: lastTe.eccAcc,
          gpuSec: totalGpuMs / 1000,
          throughput: (totalSamplesSeen * 1000) / Math.max(1, totalGpuMs)
        }
        setRuns((prev) => [rec, ...prev].slice(0, 14))
        return rec
      }
      return null
    } catch (err) {
      setStatusMsg(`GPU error: ${err?.message || err}`)
      return null
    } finally {
      setIsTraining(false)
    }
  }, [gpuState.ready, getPreparedSplits, drawGrid])

  const handleTrain = useCallback(() => {
    if (isTraining) {
      stopFlagRef.current = true
      setStatusMsg('Stopping after current GPU batch...')
      return
    }
    executeRun(config)
  }, [isTraining, config, executeRun])

  const handleResetWeights = useCallback(async () => {
    if (isTraining || !engineRef.current || !gpuState.ready) return
    const splits = await getPreparedSplits(config)
    const setupMeta = engineRef.current.setup(splits.train, splits.val, splits.test, config)
    setMeta(setupMeta)
    setHistory([])
    setTelemetry(null)
    setLiveSnap(null)
    setStatusMsg('Dirty Dorf GPU buffers re-initialized deterministically.')
  }, [isTraining, gpuState.ready, config, getPreparedSplits])

  const handleBenchmarkAll4 = useCallback(async () => {
    if (isTraining || !gpuState.ready) return
    const suite = [
      { ...config, arch: 'global_mlp' },
      { ...config, arch: 'tape_1d' },
      { ...config, arch: 'deform_2d' },
      { ...config, arch: 'unified_bm' }
    ]
    for (const sc of suite) {
      setConfig(sc)
      await executeRun(sc)
      if (stopFlagRef.current) break
    }
    setStatusMsg('4-model WebGPU benchmark sweep complete. Compare rows in the scoreboard below.')
  }, [isTraining, gpuState.ready, config, executeRun])

  const handlePickSample = useCallback((classId) => {
    const compact = config.dataset === 'fashion' ? compactFashion : compactMnist
    const c = classId < 0 ? Math.floor(Math.random() * 10) : classId
    const bucket = compact.testBatches[c] || []
    if (bucket.length === 0) return
    const img = bucket[Math.floor(Math.random() * bucket.length)]
    const nextGrid = new Uint8Array(img)
    setDrawGrid(nextGrid)
    if (engineRef.current?._layout) {
      runSingleInference(nextGrid)
    }
  }, [config.dataset, compactMnist, compactFashion, runSingleInference])

  // Stream raw binary IDX files via Vite /__numerak_data__/ middleware, falling back to local file picker
  const handleLoadFullLocalIdx = useCallback(async () => {
    setLoadingFullIdx(true)
    setFullIdxNote('Streaming raw binary IDX files from local data/...')
    const isFashion = config.dataset === 'fashion'
    const baseDir = isFashion
      ? '/__numerak_data__/fashion-mnist'
      : '/__numerak_data__'
    const urls = [
      `${baseDir}/train-images-idx3-ubyte`,
      `${baseDir}/train-labels-idx1-ubyte`,
      `${baseDir}/t10k-images-idx3-ubyte`,
      `${baseDir}/t10k-labels-idx1-ubyte`
    ]
    try {
      const responses = await Promise.all(urls.map((u) => fetch(u)))
      for (const r of responses) {
        const ct = (r.headers.get('content-type') || '').toLowerCase()
        if (!r.ok || ct.includes('text/html') || ct.includes('javascript')) {
          throw new Error('Local binary middleware unavailable')
        }
      }
      const bufs = await Promise.all(responses.map((r) => r.arrayBuffer()))
      const pool = {
        trainImages: parseIdxImages(bufs[0]),
        trainLabels: parseIdxLabels(bufs[1]),
        testImages: parseIdxImages(bufs[2]),
        testLabels: parseIdxLabels(bufs[3])
      }
      setFullIdxPools((prev) => ({ ...prev, [config.dataset]: pool }))
      setConfig((prev) => ({ ...prev, maxTrainSamples: Math.min(60000, pool.trainImages.length) }))
      setFullIdxNote(`Loaded ${pool.trainImages.length.toLocaleString()} train + ${pool.testImages.length.toLocaleString()} test IDX directly from local disk.`)
      setLoadingFullIdx(false)
    } catch {
      setLoadingFullIdx(false)
      setFullIdxNote('Select the 4 local IDX files (train-images, train-labels, t10k-images, t10k-labels).')
      fileInputRef.current?.click()
    }
  }, [config.dataset])

  const handleManualIdxFiles = useCallback(async (e) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (files.length < 4) {
      setFullIdxNote('Select all 4 IDX files: train-images, train-labels, t10k-images, t10k-labels.')
      return
    }
    setLoadingFullIdx(true)
    try {
      const byName = (sub) => files.find((f) => f.name.toLowerCase().includes(sub))
      const fTrI = byName('train-images')
      const fTrL = byName('train-labels')
      const fTeI = byName('t10k-images')
      const fTeL = byName('t10k-labels')
      if (!fTrI || !fTrL || !fTeI || !fTeL) {
        throw new Error('Could not match all 4 standard IDX filenames.')
      }
      const [b0, b1, b2, b3] = await Promise.all([
        fTrI.arrayBuffer(), fTrL.arrayBuffer(), fTeI.arrayBuffer(), fTeL.arrayBuffer()
      ])
      const pool = {
        trainImages: parseIdxImages(b0),
        trainLabels: parseIdxLabels(b1),
        testImages: parseIdxImages(b2),
        testLabels: parseIdxLabels(b3)
      }
      setFullIdxPools((prev) => ({ ...prev, [config.dataset]: pool }))
      setConfig((prev) => ({ ...prev, maxTrainSamples: Math.min(60000, pool.trainImages.length) }))
      setFullIdxNote(`Loaded ${pool.trainImages.length.toLocaleString()} train + ${pool.testImages.length.toLocaleString()} test IDX from disk.`)
    } catch (err) {
      setFullIdxNote(`IDX load failed: ${err?.message || err}`)
    } finally {
      setLoadingFullIdx(false)
    }
  }, [config.dataset])

  const graph = useMemo(() => buildVisualGraph(config, { meta, telemetry }), [config, meta, telemetry])
  const latest = history[history.length - 1]

  return (
    <div className="ng-app">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        style={{ display: 'none' }}
        onChange={handleManualIdxFiles}
      />

      {/* Top Studio Header */}
      <header className="ng-topbar">
        <div className="ng-brand">
          <div className="ng-title-row">
            <h1>Golden Neural WebGPU Graph Studio</h1>
            <span className={`ng-gpu-pill ${gpuState.ready ? 'ok' : 'err'}`}>
              <span className="ng-dot" />
              {gpuState.label}
            </span>
            <span className="ng-int-pill">100% Pure i32 / u32</span>
            {hvRpcBanner && (
              <span className="ng-rpc-pill" title={`Session ${hvSessionId}`}>
                {hvRpcBanner.summary}
              </span>
            )}
          </div>
          <p className="ng-subtitle">{statusMsg}</p>
        </div>

        <div className="ng-top-controls">
          <div className="ng-arch-pills" role="group" aria-label="Model architecture presets">
            {ARCH_PRESETS.map((pr) => (
              <button
                key={pr.id}
                type="button"
                disabled={isTraining}
                className={`ng-arch-pill ${config.arch === pr.id ? 'active' : ''}`}
                onClick={() => updateConfig({ arch: pr.id })}
              >
                {pr.label}
              </button>
            ))}
          </div>

          <div className="ng-action-row">
            <button
              type="button"
              className={`ng-primary-btn ${isTraining ? 'stop' : ''}`}
              disabled={!gpuState.ready}
              onClick={handleTrain}
            >
              {isTraining ? 'Stop GPU Run' : (config.arch === 'unified_bm' ? 'Imprint & Eval GPU' : 'Train on GPU')}
            </button>
            <button
              type="button"
              className="ng-hv-launch-btn"
              disabled={isTraining}
              onClick={openHypervisorDialog}
              title="Open Golden Dynamic CSP Hypervisor over RPC to tune network parameters and send updates back"
            >
              Hypervisor RPC
            </button>
            <button
              type="button"
              className="ng-ghost-btn"
              disabled={!gpuState.ready || isTraining}
              onClick={handleBenchmarkAll4}
            >
              Benchmark All 4
            </button>
            <button
              type="button"
              className="ng-ghost-btn"
              disabled={!gpuState.ready || isTraining}
              onClick={handleResetWeights}
            >
              Reset
            </button>
          </div>
        </div>
      </header>

      {gpuState.error && (
        <div className="ng-error-banner" role="alert">
          {gpuState.error}
        </div>
      )}

      {/* Live Telemetry Strip */}
      <section className="ng-kpi-strip" aria-label="Live GPU telemetry">
        <div className="ng-kpi">
          <span>Test Accuracy</span>
          <strong className="ng-gold">{latest ? `${latest.testAcc.toFixed(2)}%` : '--'}</strong>
        </div>
        <div className="ng-kpi">
          <span>{config.outputHeadMode === 'direct10' ? 'Output Head' : 'Golay-24 ECC'}</span>
          <strong className="ng-green">
            {latest
              ? (latest.eccAcc != null ? `${latest.eccAcc.toFixed(2)}%` : 'Direct-10')
              : (config.outputHeadMode === 'direct10' ? 'Direct-10' : '--')}
          </strong>
        </div>
        <div className="ng-kpi">
          <span>Val Accuracy</span>
          <strong className="ng-blue">{latest ? `${latest.valAcc.toFixed(2)}%` : '--'}</strong>
        </div>
        <div className="ng-kpi">
          <span>GPU Epoch Latency</span>
          <strong>{latest ? `${latest.epochMs.toFixed(0)} ms` : '--'}</strong>
        </div>
        <div className="ng-kpi">
          <span>Dirty Dorf Cells</span>
          <strong>{meta ? meta.totalCells.toLocaleString() : '--'}</strong>
        </div>
        <div className="ng-kpi">
          <span>GPU VRAM</span>
          <strong>{meta ? `${(meta.vramBytes / (1024 * 1024)).toFixed(2)} MB` : '--'}</strong>
        </div>
      </section>

      {/* Main Visual Graph + Parameter Inspector Workspace */}
      <main className="ng-workspace">
        <GraphCanvas
          graph={graph}
          config={config}
          selectedNodeId={selectedNodeId}
          onSelectNode={(nodeId, tab) => {
            setSelectedNodeId(nodeId)
            if (tab) setActiveTab(tab)
          }}
          onUpdateConfig={updateConfig}
          isTraining={isTraining}
          activePulse={activePulse}
          liveSnap={liveSnap}
        />

        <InspectorPanel
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          config={config}
          onUpdateConfig={updateConfig}
          datasetStatus={datasetStatus}
          onLoadFullLocalIdx={handleLoadFullLocalIdx}
          meta={meta}
          telemetry={telemetry}
          isTraining={isTraining}
        />
      </main>

      {/* Bottom Interactive Probe, Live Curves, and Benchmark Scoreboard */}
      <InferenceLab
        config={config}
        drawGrid={drawGrid}
        onChangeDrawGrid={setDrawGrid}
        liveSnap={liveSnap}
        telemetry={telemetry}
        history={history}
        runs={runs}
        onPickSample={handlePickSample}
        onRunSingleInfer={() => runSingleInference()}
      />

      {/* Native <dialog> host for Golden Dynamic CSP Hypervisor (direct shared-GPU or iframe RPC) */}
      <dialog
        ref={hvDialogRef}
        className="ng-hv-dialog"
        aria-labelledby="ng-hv-dialog-title"
        onClose={() => setHvOpen(false)}
      >
        <div className="ng-hv-dialog-bar">
          <div className="ng-hv-dialog-meta">
            <h2 id="ng-hv-dialog-title">Golden Dynamic CSP Hypervisor</h2>
            <span className="ng-mono ng-hv-session-tag">RPC Session: {hvSessionId}</span>
          </div>
          <div className="ng-hv-dialog-controls">
            <div className="ng-hv-mode-switch" role="group" aria-label="Hypervisor transport mode">
              <button
                type="button"
                className={`ng-hv-mode-btn ${hvMode === 'direct' ? 'active' : ''}`}
                onClick={() => setHvMode('direct')}
              >
                Direct Embed (Shared GPU)
              </button>
              <button
                type="button"
                className={`ng-hv-mode-btn ${hvMode === 'iframe' ? 'active' : ''}`}
                onClick={() => setHvMode('iframe')}
              >
                Iframe RPC
              </button>
            </div>
            <button
              type="button"
              className="ng-ghost-btn"
              onClick={pushConfigToHypervisor}
            >
              Push Current Config
            </button>
            <a
              href={hypervisorDetachedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="ng-hv-detach-link"
              onClick={() => {
                setTimeout(() => hvRpcClientRef.current?.attachConfig(configRef.current), 400)
              }}
            >
              Open Detached Tab &nearr;
            </a>
            <button
              type="button"
              className="ng-ghost-btn"
              onClick={closeHypervisorDialog}
              aria-label="Close Hypervisor dialog"
            >
              Close
            </button>
          </div>
        </div>

        <div className="ng-hv-dialog-body">
          {hvOpen && hvMode === 'direct' && (
            <HypervisorApp
              initialCallerConfig={config}
              callerNameProp="Golden Neural Graph Studio"
              sessionIdProp={hvSessionId}
              embedModeProp={true}
              sharedDevice={deviceRef.current}
              onApplyConfig={(solvedCfg, metaInfo) => applyHypervisorSolvedConfig(solvedCfg, metaInfo)}
            />
          )}
          {hvOpen && hvMode === 'iframe' && (
            <iframe
              ref={hvIframeRef}
              src={hypervisorEmbedUrl}
              title="Golden Dynamic CSP Hypervisor Iframe"
              className="ng-hv-iframe"
              onLoad={() => {
                const win = hvIframeRef.current?.contentWindow || null
                if (win) {
                  hvRpcClientRef.current?.attachTargetWindow(win)
                  hvRpcClientRef.current?.attachConfig(configRef.current)
                }
              }}
            />
          )}
        </div>
      </dialog>
    </div>
  )
}
