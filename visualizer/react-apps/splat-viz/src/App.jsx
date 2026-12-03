import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import {
  generateMultiDimVoxelScene,
  buildGoldenMirrorFrameSplats,
  voxelizeVideoFrameTo1xNxM,
  generateMirrorDemoSlab,
  buildMirrorCubeSplatsFromSlab,
  patchMirrorVolumeFromSlab,
  encodeMirrorSlabToNetworkTensor,
  ingestVoxelVolumeToGoldenSplats,
  encodeGoldenGaussianWire,
  decodeGoldenGaussianWire,
  buildIntegerOrbitCamera,
  GoldenGaussianSplatRendererWebGPU,
  GOLDEN_SPLAT_BLIT_WGSL,
} from '../../../../codec/GoldenGaussianSplatRenderer.js'
import {
  GOLDEN_BELL_PRESETS,
  GoldenManifoldBellTrainer,
} from '../../../../deep_learning/GoldenManifoldBellTrainer.js'

const SCENES = [
  { id: 'temple_aurora', label: 'Golden Temple + Volumetric Aurora' },
  { id: 'crystal_nebula', label: '24-Cell Crystal + Spiral Nebula' },
  { id: 'torus_reactor', label: 'Symplectic Plasma Torus' },
  { id: 'golden_mirror', label: 'Golden Mirror (Webcam 1×N×M Voxels)' },
]

const MIRROR_GRIDS = [
  { id: '16x12', label: '1×16×12', cols: 16, rows: 12 },
  { id: '24x18', label: '1×24×18', cols: 24, rows: 18 },
  { id: '32x24', label: '1×32×24', cols: 32, rows: 24 },
  { id: '40x30', label: '1×40×30', cols: 40, rows: 30 },
]

const VIEW_MODES = [
  { id: 5, label: '✨ Hybrid Raytrace + Golden Diffusion (Game)' },
  { id: 0, label: '🔔 Pure Splat + Ringing Golden-Bell (i32)' },
  { id: 1, label: 'Subductive LOD Split (F_n -> F_{n-1}+F_{n-2})' },
  { id: 2, label: '16×16 Tile Density Heatmap (cap=512)' },
  { id: 3, label: 'Base-φ gLog Depth Buffer' },
  { id: 4, label: 'Ground-Truth Dense Voxel Raymarch' },
]

export default function App() {
  const canvasRef = useRef(null)
  const gpuRef = useRef(null)
  const trainerRef = useRef(null)
  const dragRef = useRef({ active: false, lastX: 0, lastY: 0 })

  const webcamRef = useRef({
    stream: null,
    video: null,
    capCanvas: null,
    capCtx: null,
    active: false,
    latestSplats: null,
    latestSlab: null,
  })

  const [sceneType, setSceneType] = useState('crystal_nebula')
  const [voxelDim, setVoxelDim] = useState(48)
  const [resolution, setResolution] = useState('480p')
  const [quantLevels, setQuantLevels] = useState(24)
  const [superductThreshold, setSuperductThreshold] = useState(24)
  const [useH4, setUseH4] = useState(true)
  const [neuralImprint, setNeuralImprint] = useState(true)
  const [enableSubductLod, setEnableSubductLod] = useState(true)
  const [vertexStretchCore, setVertexStretchCore] = useState(false)
  const [bandRes, setBandRes] = useState(64)
  const [bellFreq, setBellFreq] = useState(24)
  const [bellAmp, setBellAmp] = useState(1420)
  const [bellDelta, setBellDelta] = useState(36)
  const [viewMode, setViewMode] = useState(5)
  const [autoOrbit, setAutoOrbit] = useState(true)
  const [gpuError, setGpuError] = useState(null)
  const [liveFps, setLiveFps] = useState(0)
  const [benchResult, setBenchResult] = useState(null)
  const [benchBusy, setBenchBusy] = useState(false)

  // Golden Mirror 1 x N x M Webcam Voxelizer state
  const [mirrorGridId, setMirrorGridId] = useState('24x18')
  const [mirrorFlipX, setMirrorFlipX] = useState(true)
  const [webcamActive, setWebcamActive] = useState(false)
  const [webcamStatus, setWebcamStatus] = useState('Demo Reflection')
  const [webcamError, setWebcamError] = useState('')
  const [liveMirrorPacket, setLiveMirrorPacket] = useState(null)

  const [tfTargetMode, setTfTargetMode] = useState('game_smooth')
  const [tfBusy, setTfBusy] = useState(false)
  const [tfApplyLearned, setTfApplyLearned] = useState(true)
  const [tfStatus, setTfStatus] = useState(null)
  const [learnedSplats, setLearnedSplats] = useState(null)

  const camRef = useRef({ yaw: 0.55, pitch: 0.30, camDist: 4.9, lightAngle: 0.7 })
  const ctrlRef = useRef({
    viewMode: 5,
    sceneType: 'crystal_nebula',
    enableSubductLod: true,
    bandRes: 64,
    bellFreq: 24,
    bellAmp: 1420,
    bellDelta: 36,
    autoOrbit: true,
    benchActive: false,
    mirrorGrid: MIRROR_GRIDS[1],
    mirrorFlipX: true,
    quantLevels: 24,
    useH4: true,
    tfApplyLearned: true,
    hasLearnedSplats: false,
    mirrorFrameCache: null,
  })

  const mirrorGrid = useMemo(
    () => MIRROR_GRIDS.find((g) => g.id === mirrorGridId) || MIRROR_GRIDS[1],
    [mirrorGridId]
  )

  const mirrorFrameCache = useMemo(() => {
    if (sceneType !== 'golden_mirror') return null
    return buildGoldenMirrorFrameSplats({
      dim: voxelDim,
      seed: 89,
      superductThreshold,
      vertexStretchCore,
    })
  }, [sceneType, voxelDim, superductThreshold, vertexStretchCore])

  useEffect(() => {
    ctrlRef.current.viewMode = viewMode
    ctrlRef.current.sceneType = sceneType
    ctrlRef.current.enableSubductLod = enableSubductLod
    ctrlRef.current.bandRes = bandRes
    ctrlRef.current.bellFreq = bellFreq
    ctrlRef.current.bellAmp = bellAmp
    ctrlRef.current.bellDelta = bellDelta
    ctrlRef.current.autoOrbit = autoOrbit
    ctrlRef.current.mirrorGrid = mirrorGrid
    ctrlRef.current.mirrorFlipX = mirrorFlipX
    ctrlRef.current.quantLevels = quantLevels
    ctrlRef.current.useH4 = useH4
    ctrlRef.current.tfApplyLearned = tfApplyLearned
    ctrlRef.current.hasLearnedSplats = Boolean(learnedSplats)
    ctrlRef.current.mirrorFrameCache = mirrorFrameCache
  }, [
    viewMode, sceneType, enableSubductLod, bandRes, bellFreq, bellAmp, bellDelta,
    autoOrbit, mirrorGrid, mirrorFlipX, quantLevels, useH4, tfApplyLearned, learnedSplats,
    mirrorFrameCache,
  ])

  const stopWebcam = useCallback(() => {
    const wc = webcamRef.current
    if (wc.stream) {
      for (const track of wc.stream.getTracks()) {
        try { track.stop() } catch {}
      }
      wc.stream = null
    }
    if (wc.video) {
      try {
        wc.video.pause()
        wc.video.srcObject = null
      } catch {}
    }
    wc.active = false
    setWebcamActive(false)
    setWebcamStatus('Demo Reflection')
  }, [])

  const startWebcam = useCallback(async () => {
    setWebcamError('')
    if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setWebcamStatus('Camera Unavailable (Demo)')
      setWebcamError('Webcam API (navigator.mediaDevices.getUserMedia) is not available in this context.')
      return
    }
    stopWebcam()
    setWebcamStatus('Starting Webcam...')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
        audio: false,
      })
      if (ctrlRef.current.sceneType !== 'golden_mirror') {
        for (const track of stream.getTracks()) track.stop()
        return
      }
      const wc = webcamRef.current
      if (!wc.video) {
        wc.video = document.createElement('video')
        wc.video.muted = true
        wc.video.playsInline = true
        wc.video.autoplay = true
      }
      wc.stream = stream
      wc.video.srcObject = stream
      await wc.video.play()
      wc.active = true
      setWebcamActive(true)
      setWebcamStatus('Live Webcam')
    } catch (err) {
      webcamRef.current.active = false
      setWebcamActive(false)
      setWebcamStatus('Demo Reflection')
      setWebcamError(err?.message || 'Camera access declined; using animated 1×N×M demo reflection.')
    }
  }, [stopWebcam])

  useEffect(() => () => stopWebcam(), [stopWebcam])

  const selectScene = useCallback((id) => {
    setSceneType(id)
    ctrlRef.current.sceneType = id
    if (id === 'golden_mirror') {
      setAutoOrbit(false)
      camRef.current.yaw = 0.14
      camRef.current.pitch = 0.06
      camRef.current.camDist = 4.65
      if (!webcamRef.current.active) {
        startWebcam()
      }
    } else {
      stopWebcam()
      setLiveMirrorPacket(null)
    }
  }, [startWebcam, stopWebcam])

  const codecState = useMemo(() => {
    const t0 = performance.now()
    if (sceneType === 'golden_mirror') {
      const wc = webcamRef.current
      const slab = wc.latestSlab && wc.latestSlab.cols === mirrorGrid.cols && wc.latestSlab.rows === mirrorGrid.rows
        ? wc.latestSlab
        : generateMirrorDemoSlab({ cols: mirrorGrid.cols, rows: mirrorGrid.rows, phase: 0 })
      const frameBase = mirrorFrameCache || buildGoldenMirrorFrameSplats({
        dim: voxelDim,
        seed: 89,
        superductThreshold,
        vertexStretchCore,
      })
      patchMirrorVolumeFromSlab(frameBase.volume, slab)
      const cubeSplats = buildMirrorCubeSplatsFromSlab(slab)
      const combined = [...frameBase.frameSplats, ...cubeSplats]
      const fineCount = combined.length
      const packet = encodeGoldenGaussianWire(
        { splats: combined, rawVoxelBytes: frameBase.rawVoxelBytes },
        { quantLevels, useH4Lattice: useH4 }
      )
      const codecMs = +(performance.now() - t0).toFixed(1)
      return {
        volume: frameBase.volume,
        fineCount,
        ingested: { splats: combined, rawVoxelBytes: frameBase.rawVoxelBytes },
        packet,
        decodedSplats: combined,
        codecMs,
      }
    }
    const volume = generateMultiDimVoxelScene(sceneType, { dim: voxelDim, seed: 89 })
    const fineCount = ingestVoxelVolumeToGoldenSplats(volume, { superductThreshold: 0 }).splats.length
    const ingested = ingestVoxelVolumeToGoldenSplats(volume, { superductThreshold, vertexStretchCore })
    const packet = encodeGoldenGaussianWire(ingested, { quantLevels, useH4Lattice: useH4 })
    const decodedSplats = decodeGoldenGaussianWire(packet, { neuralImprint })
    const codecMs = +(performance.now() - t0).toFixed(1)
    return { volume, fineCount, ingested, packet, decodedSplats, codecMs }
  }, [sceneType, voxelDim, quantLevels, superductThreshold, useH4, neuralImprint, vertexStretchCore, mirrorGrid, mirrorFrameCache])

  const displayedPacket = (sceneType === 'golden_mirror' && liveMirrorPacket) ? liveMirrorPacket : codecState.packet
  const activeSplats = (tfApplyLearned && learnedSplats) ? learnedSplats : codecState.decodedSplats

  useEffect(() => {
    setLearnedSplats(null)
    setLiveMirrorPacket(null)
    const gpu = gpuRef.current
    if (!gpu) return
    gpu.renderer.uploadDenseVoxels(codecState.volume)
    gpu.renderer.uploadSplats(codecState.decodedSplats)
  }, [codecState])

  useEffect(() => {
    const gpu = gpuRef.current
    if (!gpu || !activeSplats) return
    gpu.renderer.uploadSplats(activeSplats)
  }, [activeSplats])

  useEffect(() => {
    let cancelled = false
    let rafId = 0
    const width = resolution === '720p' ? 1280 : 640
    const height = resolution === '720p' ? 720 : 480

    async function init() {
      if (!navigator.gpu) {
        setGpuError('WebGPU is not available in this browser. Open in Chrome, Edge, or Safari with WebGPU enabled.')
        return
      }
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
      if (!adapter) {
        setGpuError('No WebGPU adapter found.')
        return
      }
      const device = await adapter.requestDevice()
      if (cancelled) return

      const canvas = canvasRef.current
      if (!canvas) return
      canvas.width = width
      canvas.height = height

      const context = canvas.getContext('webgpu')
      const format = navigator.gpu.getPreferredCanvasFormat()
      context.configure({ device, format, alphaMode: 'opaque' })

      const renderer = new GoldenGaussianSplatRendererWebGPU(device, { width, height })
      await renderer.initPipelines()
      renderer.uploadDenseVoxels(codecState.volume)
      renderer.uploadSplats(activeSplats)

      const blitMod = device.createShaderModule({ code: GOLDEN_SPLAT_BLIT_WGSL })
      const blitPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module: blitMod, entryPoint: 'vs_main' },
        fragment: { module: blitMod, entryPoint: 'fs_main', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      })

      const blitBuf = device.createBuffer({ size: 8, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
      device.queue.writeBuffer(blitBuf, 0, new Uint32Array([width, height]))

      const blitBG = device.createBindGroup({
        layout: blitPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: blitBuf } },
          { binding: 1, resource: { buffer: renderer.fbBuf } },
        ],
      })

      gpuRef.current = { device, context, renderer, blitPipeline, blitBG, blitBuf, width, height, fbGen: renderer.fbGeneration }
      setGpuError(null)

      let frames = 0
      let lastFpsT = performance.now()
      let lastT = performance.now()
      let lastMirrorUpdateT = 0
      let lastMirrorWireT = 0

      const sampleMirrorSlab = (now) => {
        const c = ctrlRef.current
        const wc = webcamRef.current
        const cols = c.mirrorGrid.cols
        const rows = c.mirrorGrid.rows
        if (wc.active && wc.video && wc.video.readyState >= 2 && wc.video.videoWidth > 0 && wc.video.videoHeight > 0) {
          const capW = cols * 4
          const capH = rows * 4
          if (!wc.capCanvas) {
            wc.capCanvas = document.createElement('canvas')
            wc.capCtx = wc.capCanvas.getContext('2d', { willReadFrequently: true })
          }
          if (wc.capCanvas.width !== capW || wc.capCanvas.height !== capH) {
            wc.capCanvas.width = capW
            wc.capCanvas.height = capH
          }
          const vw = wc.video.videoWidth
          const vh = wc.video.videoHeight
          const targetRatio = cols / rows
          const srcRatio = vw / vh
          let sw = vw
          let sh = vh
          let sx = 0
          let sy = 0
          if (srcRatio > targetRatio) {
            sw = Math.round(vh * targetRatio)
            sx = Math.floor((vw - sw) / 2)
          } else if (srcRatio < targetRatio) {
            sh = Math.round(vw / targetRatio)
            sy = Math.floor((vh - sh) / 2)
          }
          wc.capCtx.drawImage(wc.video, sx, sy, sw, sh, 0, 0, capW, capH)
          const imgData = wc.capCtx.getImageData(0, 0, capW, capH)
          return voxelizeVideoFrameTo1xNxM(imgData.data, capW, capH, {
            cols,
            rows,
            mirrorX: c.mirrorFlipX,
          })
        }
        return generateMirrorDemoSlab({ cols, rows, phase: now * 0.0012 })
      }

      const tick = (now) => {
        if (cancelled) return
        if (ctrlRef.current.benchActive) {
          lastT = now
          lastFpsT = now
          frames = 0
          rafId = requestAnimationFrame(tick)
          return
        }
        const dt = Math.min(0.05, (now - lastT) / 1000)
        lastT = now
        if (ctrlRef.current.autoOrbit && !dragRef.current.active) {
          camRef.current.yaw += dt * 0.42
          camRef.current.lightAngle += dt * 0.25
        }

        const g = gpuRef.current
        if (g.fbGen !== renderer.fbGeneration) {
          g.blitBG = device.createBindGroup({
            layout: blitPipeline.getBindGroupLayout(0),
            entries: [
              { binding: 0, resource: { buffer: blitBuf } },
              { binding: 1, resource: { buffer: renderer.fbBuf } },
            ],
          })
          g.fbGen = renderer.fbGeneration
        }

        const vm = ctrlRef.current.viewMode
        if (ctrlRef.current.sceneType === 'golden_mirror' && now - lastMirrorUpdateT >= 33) {
          lastMirrorUpdateT = now
          const slab = sampleMirrorSlab(now)
          webcamRef.current.latestSlab = slab
          renderer.uploadMirrorVoxels(slab)

          const frameBase = ctrlRef.current.mirrorFrameCache
          if (frameBase) {
            const cubeSplats = buildMirrorCubeSplatsFromSlab(slab)
            const combined = [...frameBase.frameSplats, ...cubeSplats]
            webcamRef.current.latestSplats = combined
            if (!(ctrlRef.current.tfApplyLearned && ctrlRef.current.hasLearnedSplats)) {
              renderer.uploadSplats(combined)
            }
            if (vm === 4) {
              patchMirrorVolumeFromSlab(frameBase.volume, slab)
              renderer.uploadDenseVoxels(frameBase.volume)
            }
            if (typeof window !== 'undefined') {
              window.__NUMERAK_MIRROR_VOXELS__ = encodeMirrorSlabToNetworkTensor(slab)
            }
            if (now - lastMirrorWireT >= 260) {
              lastMirrorWireT = now
              setLiveMirrorPacket(
                encodeGoldenGaussianWire(
                  { splats: combined, rawVoxelBytes: frameBase.rawVoxelBytes },
                  { quantLevels: ctrlRef.current.quantLevels, useH4Lattice: ctrlRef.current.useH4 }
                )
              )
            }
          }
        }

        const cam = buildIntegerOrbitCamera(camRef.current)
        const isHybrid = vm === 5
        const effBandRes = ctrlRef.current.bandRes >= 64 ? 252 : ctrlRef.current.bandRes

        renderer.writeRenderUniforms(cam, {
          viewMode: (vm === 4 || vm === 5) ? 0 : vm,
          enableSubductLod: ctrlRef.current.enableSubductLod,
          lodPxThresh: 6,
          bandRes: effBandRes,
          hybridMode: isHybrid,
          sceneType: ctrlRef.current.sceneType,
          bellFreq: ctrlRef.current.bellFreq,
          bellAmp: ctrlRef.current.bellAmp,
          bellDelta: ctrlRef.current.bellDelta,
          vibPhase: Math.round(now * 0.45) & 1023,
        })

        const enc = device.createCommandEncoder()
        if (vm === 4) renderer.encodeDenseVoxelFrame(enc)
        else renderer.encodeSplatFrame(enc, { hybrid: isHybrid })

        const rpass = enc.beginRenderPass({
          colorAttachments: [
            {
              view: context.getCurrentTexture().createView(),
              loadOp: 'clear',
              storeOp: 'store',
              clearValue: { r: 0.04, g: 0.06, b: 0.09, a: 1 },
            },
          ],
        })
        rpass.setPipeline(blitPipeline)
        rpass.setBindGroup(0, g.blitBG)
        rpass.draw(3)
        rpass.end()
        device.queue.submit([enc.finish()])

        frames++
        if (now - lastFpsT >= 500) {
          setLiveFps(Math.round((frames * 1000) / (now - lastFpsT)))
          frames = 0
          lastFpsT = now
        }
        rafId = requestAnimationFrame(tick)
      }
      rafId = requestAnimationFrame(tick)
    }

    init().catch((err) => {
      if (!cancelled) setGpuError(err?.message || String(err))
    })

    return () => {
      cancelled = true
      if (rafId) cancelAnimationFrame(rafId)
      if (trainerRef.current) {
        try { trainerRef.current.destroy() } catch {}
        trainerRef.current = null
      }
      if (gpuRef.current) {
        gpuRef.current.renderer.destroy()
        try { gpuRef.current.blitBuf.destroy() } catch {}
        gpuRef.current = null
      }
    }
  }, [resolution])

  const trainBidirectionalManifold = async () => {
    const gpu = gpuRef.current
    if (!gpu || tfBusy) return
    setTfBusy(true)
    ctrlRef.current.benchActive = true
    try {
      await gpu.device.queue.onSubmittedWorkDone()
      if (!trainerRef.current) {
        trainerRef.current = new GoldenManifoldBellTrainer(gpu.device, { dModel: 64, numHeads: 4, numLayers: 2 })
      }
      const res = await trainerRef.current.train({
        mode: tfTargetMode,
        epochs: 12,
        trainCount: 144,
        valCount: 40,
        onEpoch: (row) => {
          setTfStatus({
            progress: `Epoch ${row.epoch}/12`,
            mseRed: row.mseReductionPct,
            rmse: `${row.rawRmse} → ${row.recRmse}`,
            presetName: 'Training...',
          })
        },
      })
      const inputSplats = (sceneType === 'golden_mirror' && webcamRef.current.latestSplats)
        ? webcamRef.current.latestSplats
        : codecState.decodedSplats
      const applied = await trainerRef.current.applyToSplatCloud(inputSplats, {
        targetMode: tfTargetMode,
        strength: 1.0,
      })
      setLearnedSplats(applied.splats)
      setBellFreq(applied.bellFreq)
      setBellAmp(applied.bellAmp)
      setBellDelta(applied.bellDelta ?? 0)
      setTfApplyLearned(true)
      if (viewMode === 5) setViewMode(0)
      gpu.renderer.uploadSplats(applied.splats)
      setTfStatus({
        progress: `Trained (${res.totalMs} ms)`,
        mseRed: res.mseReductionPct,
        rmse: `${res.initialRmse} → ${res.finalRmse}`,
        presetName: `${applied.preset.name} (ω=${applied.bellFreq}, α=${applied.bellAmp}, δ=${applied.bellDelta ?? 0})`,
      })
    } catch (err) {
      setGpuError(err?.message || String(err))
    } finally {
      ctrlRef.current.benchActive = false
      setTfBusy(false)
    }
  }

  const runHeadToHeadBenchmark = async () => {
    const gpu = gpuRef.current
    if (!gpu || benchBusy) return
    setBenchBusy(true)
    ctrlRef.current.benchActive = true
    try {
      await gpu.device.queue.onSubmittedWorkDone()
      const cam = buildIntegerOrbitCamera(camRef.current)
      const effBandRes = ctrlRef.current.bandRes >= 64 ? 252 : ctrlRef.current.bandRes
      const bHybrid = await gpu.renderer.benchmarkFPS(cam, {
        mode: 'hybrid',
        sceneType: ctrlRef.current.sceneType,
        frames: 60,
        bandRes: effBandRes,
      })
      const bSplat = await gpu.renderer.benchmarkFPS(cam, {
        mode: 'splats',
        sceneType: ctrlRef.current.sceneType,
        frames: 60,
        enableSubductLod: ctrlRef.current.enableSubductLod,
        bandRes: effBandRes,
        bellFreq: ctrlRef.current.bellFreq,
        bellAmp: ctrlRef.current.bellAmp,
        bellDelta: ctrlRef.current.bellDelta,
      })
      const bVoxel = await gpu.renderer.benchmarkFPS(cam, { mode: 'dense_voxels', frames: 60 })
      setBenchResult({
        hybridFps: bHybrid.fps,
        splatFps: bSplat.fps,
        voxelFps: bVoxel.fps,
      })
    } finally {
      ctrlRef.current.benchActive = false
      setBenchBusy(false)
    }
  }

  const onPointerDown = (e) => {
    dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY }
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }
  const onPointerMove = (e) => {
    if (!dragRef.current.active) return
    const dx = e.clientX - dragRef.current.lastX
    const dy = e.clientY - dragRef.current.lastY
    dragRef.current.lastX = e.clientX
    dragRef.current.lastY = e.clientY
    camRef.current.yaw -= dx * 0.007
    camRef.current.pitch = Math.max(-0.45, Math.min(1.25, camRef.current.pitch + dy * 0.006))
  }
  const onPointerUp = () => { dragRef.current.active = false }
  const onWheel = (e) => {
    e.preventDefault()
    camRef.current.camDist = Math.max(2.1, Math.min(8.5, camRef.current.camDist + e.deltaY * 0.0035))
  }

  const { fineCount } = codecState

  return (
    <div className="ggs-shell">
      <div className="ggs-header">
        <div>
          <h2>Hybrid Raytrace + Golden Diffusion &amp; Ringing Golden-Bell Studio</h2>
          <p className="ggs-sub">
            100% Pure-Integer WebGPU (ONE = F_18 = 2584) &middot; Centerline Ringing Bell K(r) = φ^-q(1 + α cos_φ(ωr)) &middot; Bidirectional Transformer Manifold Learning
          </p>
        </div>
        <div className="ggs-badges">
          <span className="ggs-pill ggs-pill-gold">
            Wire: {(displayedPacket.wireBytes / 1024).toFixed(2)} KB ({displayedPacket.compressionRatio}× vs {(displayedPacket.rawVoxelBytes / 1024).toFixed(0)} KB Voxels)
          </span>
          <span className="ggs-pill ggs-pill-blue">
            Splats: {displayedPacket.splatCount} ({(fineCount / Math.max(1, displayedPacket.splatCount)).toFixed(2)}× superducted)
          </span>
          {sceneType === 'golden_mirror' && (
            <span className="ggs-pill ggs-pill-gold">
              Mirror: {mirrorGrid.label} &middot; {webcamStatus}
            </span>
          )}
          <span className="ggs-pill ggs-pill-green">Display: {liveFps} FPS</span>
        </div>
      </div>

      {gpuError && (
        <div style={{ background: '#3d1d24', border: '1px solid #f85149', padding: 12, borderRadius: 8, marginBottom: 12 }}>
          {gpuError}
        </div>
      )}

      <div className="ggs-layout">
        <div className="ggs-controls">
          <div className="ggs-sec-title">Multi-Dim Voxel / Analytical Scene</div>
          <div className="ggs-btn-col">
            {SCENES.map((sc) => (
              <button key={sc.id} className={`ggs-btn ${sceneType === sc.id ? 'active' : ''}`} onClick={() => selectScene(sc.id)}>
                {sc.label}
              </button>
            ))}
          </div>

          {sceneType === 'golden_mirror' && (
            <>
              <div className="ggs-sec-title">Golden Mirror Webcam &amp; 1×N×M Voxels</div>
              <div className="ggs-btn-row">
                <button
                  className={`ggs-btn ${webcamActive ? 'active' : ''}`}
                  onClick={() => (webcamActive ? stopWebcam() : startWebcam())}
                >
                  {webcamActive ? 'Stop Webcam' : 'Start Webcam'}
                </button>
                {MIRROR_GRIDS.map((mg) => (
                  <button
                    key={mg.id}
                    className={`ggs-btn ${mirrorGridId === mg.id ? 'active' : ''}`}
                    style={{ padding: '4px 7px', fontSize: '0.69rem' }}
                    onClick={() => setMirrorGridId(mg.id)}
                  >
                    {mg.label}
                  </button>
                ))}
              </div>
              <label className="ggs-check">
                <input type="checkbox" checked={mirrorFlipX} onChange={(e) => setMirrorFlipX(e.target.checked)} />
                <span>Horizontal Mirror Flip (1×N×M Cube Slab)</span>
              </label>
              {webcamError && <div style={{ fontSize: '0.7rem', color: '#f2cc60' }}>{webcamError}</div>}
            </>
          )}

          <div className="ggs-sec-title">Render Pipeline Mode</div>
          <div className="ggs-btn-col">
            {VIEW_MODES.map((m) => (
              <button key={m.id} className={`ggs-btn ${viewMode === m.id ? 'active' : ''}`} onClick={() => setViewMode(m.id)}>
                {m.label}
              </button>
            ))}
          </div>

          <div className="ggs-sec-title">Ringing Golden-Bell Oscillator</div>
          <div className="ggs-btn-row">
            {GOLDEN_BELL_PRESETS.slice(0, 5).map((pr) => (
              <button
                key={pr.id}
                className={`ggs-btn ${bellFreq === pr.bellFreq && bellAmp === pr.bellAmp && bellDelta === (pr.bellDelta ?? 0) ? 'active' : ''}`}
                style={{ padding: '4px 7px', fontSize: '0.69rem' }}
                onClick={() => { setBellFreq(pr.bellFreq); setBellAmp(pr.bellAmp); setBellDelta(pr.bellDelta ?? 0) }}
              >
                {pr.name.replace(' Bell', '').replace('Pure ', '')}
              </button>
            ))}
          </div>
          <label className="ggs-slider-row">
            <span>Bell Oscillator Freq (ω = {bellFreq})</span>
            <input type="range" min={0} max={40} step={1} value={bellFreq} onChange={(e) => setBellFreq(Number(e.target.value))} />
          </label>
          <label className="ggs-slider-row">
            <span>Bell Side-Lobe Ringing (α = {bellAmp} / 2584)</span>
            <input type="range" min={0} max={2200} step={25} value={bellAmp} onChange={(e) => setBellAmp(Number(e.target.value))} />
          </label>
          <label className="ggs-slider-row">
            <span>Bell Center Delta (δ = {bellDelta > 0 ? `+${bellDelta}` : bellDelta} / 279)</span>
            <input type="range" min={-120} max={168} step={4} value={bellDelta} onChange={(e) => setBellDelta(Number(e.target.value))} />
          </label>

          <div className="ggs-sec-title">Voxel Grid &amp; Wire Bottleneck</div>
          <div className="ggs-btn-row">
            {[32, 48, 64].map((d) => (
              <button key={d} className={`ggs-btn ${voxelDim === d ? 'active' : ''}`} onClick={() => setVoxelDim(d)}>
                {d}³
              </button>
            ))}
            {['480p', '720p'].map((r) => (
              <button key={r} className={`ggs-btn ${resolution === r ? 'active' : ''}`} onClick={() => setResolution(r)}>
                {r}
              </button>
            ))}
          </div>
          <label className="ggs-slider-row">
            <span>Harmonic quantx Rungs (p = {quantLevels}) &middot; {displayedPacket.bitsPerVoxel} bpv</span>
            <input type="range" min={6} max={64} step={2} value={quantLevels} onChange={(e) => setQuantLevels(Number(e.target.value))} />
          </label>
          <label className="ggs-slider-row">
            <span>2×2×2 Octree Superduction (τ = {superductThreshold})</span>
            <input type="range" min={0} max={54} step={2} value={superductThreshold} onChange={(e) => setSuperductThreshold(Number(e.target.value))} />
          </label>
          <label className="ggs-slider-row">
            <span>Base-φ gLog Radiance Bands (R = {bandRes >= 64 ? '252 Smooth' : bandRes})</span>
            <input type="range" min={1} max={64} step={1} value={bandRes} onChange={(e) => setBandRes(Number(e.target.value))} />
          </label>

          <label className="ggs-check"><input type="checkbox" checked={useH4} onChange={(e) => setUseH4(e.target.checked)} /><span>4D Hurwitz H₄ (24-Cell) Coset Snap</span></label>
          <label className="ggs-check"><input type="checkbox" checked={neuralImprint} onChange={(e) => setNeuralImprint(e.target.checked)} /><span>3D Biharmonic + Boltzmann-KAN Fairing</span></label>
          <label className="ggs-check"><input type="checkbox" checked={enableSubductLod} onChange={(e) => setEnableSubductLod(e.target.checked)} /><span>Subductive Curved LOD (1597+987=2584)</span></label>
          <label className="ggs-check"><input type="checkbox" checked={vertexStretchCore} onChange={(e) => { setVertexStretchCore(e.target.checked); if (e.target.checked && viewMode === 5) setViewMode(0) }} /><span>Stretched Vertex Skin + Vibrating Core</span></label>
          <label className="ggs-check"><input type="checkbox" checked={autoOrbit} onChange={(e) => setAutoOrbit(e.target.checked)} /><span>Auto-Orbit Camera</span></label>

          <div className="ggs-sec-title">Bidirectional Transformer Manifold Learner</div>
          <div className="ggs-btn-row">
            <button className={`ggs-btn ${tfTargetMode === 'game_smooth' ? 'active' : ''}`} onClick={() => setTfTargetMode('game_smooth')}>Smooth Game</button>
            <button className={`ggs-btn ${tfTargetMode === 'realworld_organic' ? 'active' : ''}`} onClick={() => setTfTargetMode('realworld_organic')}>Organic Scan</button>
          </div>
          <button className="ggs-btn active" style={{ textAlign: 'center', fontWeight: 600 }} onClick={trainBidirectionalManifold} disabled={tfBusy}>
            {tfBusy ? 'Training Bidirectional TF...' : '🧠 Train Bidirectional Transformer (WebGPU)'}
          </button>
          {tfStatus && (
            <label className="ggs-check">
              <input type="checkbox" checked={tfApplyLearned} onChange={(e) => setTfApplyLearned(e.target.checked)} />
              <span>Apply Learned Manifold ({tfStatus.mseRed}% MSE ↓)</span>
            </label>
          )}

          <button className="ggs-btn" style={{ textAlign: 'center', fontWeight: 600 }} onClick={runHeadToHeadBenchmark} disabled={benchBusy}>
            {benchBusy ? 'Benchmarking WebGPU...' : '⚡ Benchmark Hybrid vs Splats vs Voxels'}
          </button>
        </div>

        <div className="ggs-stage">
          <div className="ggs-canvas-wrap">
            <canvas
              ref={canvasRef}
              className="ggs-canvas"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onWheel={onWheel}
            />
          </div>

          <div className="ggs-metrics-grid">
            <div className="ggs-card">
              <div className="ggs-card-label">Over-the-Wire Packet</div>
              <div className="ggs-card-val">{(displayedPacket.wireBytes / 1024).toFixed(2)} KB ({displayedPacket.compressionRatio}×)</div>
            </div>
            <div className="ggs-card">
              <div className="ggs-card-label">Ringing Golden-Bell</div>
              <div className="ggs-card-val">ω={bellFreq} &middot; α={bellAmp} &middot; δ={bellDelta}</div>
            </div>
            <div className="ggs-card">
              <div className="ggs-card-label">Bidirectional TF Manifold</div>
              <div className="ggs-card-val">{tfStatus ? `${tfStatus.rmse} (${tfStatus.mseRed}% ↓)` : 'Ready to Train'}</div>
            </div>
            <div className="ggs-card">
              <div className="ggs-card-label">Uncapped GPU Benchmark</div>
              <div className="ggs-card-val">
                {benchResult ? `Hyb ${benchResult.hybridFps} · Sp ${benchResult.splatFps} · Vox ${benchResult.voxelFps} FPS` : 'Click Benchmark'}
              </div>
            </div>
          </div>

          <div className="ggs-card">
            <div className="ggs-card-label">Embedded 16-Slot Fibonacci-Hadamard Wire Feature Spectrum</div>
            {tfStatus && <div style={{ fontSize: '0.75rem', color: '#7ee787', marginTop: 4 }}>{tfStatus.progress} &middot; Voted Bell: {tfStatus.presetName}</div>}
            <div className="ggs-token-strip">
              {Array.from(displayedPacket.latentFeature16).map((val, idx) => (
                <span key={idx} className="ggs-tok">H[{idx}]={val}</span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
