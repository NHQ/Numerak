import React, { useState, useEffect, useRef, useMemo } from 'react'
import {
  generateMultiDimVoxelScene,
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
  })

  useEffect(() => {
    ctrlRef.current.viewMode = viewMode
    ctrlRef.current.sceneType = sceneType
    ctrlRef.current.enableSubductLod = enableSubductLod
    ctrlRef.current.bandRes = bandRes
    ctrlRef.current.bellFreq = bellFreq
    ctrlRef.current.bellAmp = bellAmp
    ctrlRef.current.bellDelta = bellDelta
    ctrlRef.current.autoOrbit = autoOrbit
  }, [viewMode, sceneType, enableSubductLod, bandRes, bellFreq, bellAmp, bellDelta, autoOrbit])

  const codecState = useMemo(() => {
    const t0 = performance.now()
    const volume = generateMultiDimVoxelScene(sceneType, { dim: voxelDim, seed: 89 })
    const fineCount = ingestVoxelVolumeToGoldenSplats(volume, { superductThreshold: 0 }).splats.length
    const ingested = ingestVoxelVolumeToGoldenSplats(volume, { superductThreshold, vertexStretchCore })
    const packet = encodeGoldenGaussianWire(ingested, { quantLevels, useH4Lattice: useH4 })
    const decodedSplats = decodeGoldenGaussianWire(packet, { neuralImprint })
    const codecMs = +(performance.now() - t0).toFixed(1)
    return { volume, fineCount, ingested, packet, decodedSplats, codecMs }
  }, [sceneType, voxelDim, quantLevels, superductThreshold, useH4, neuralImprint, vertexStretchCore])

  const activeSplats = (tfApplyLearned && learnedSplats) ? learnedSplats : codecState.decodedSplats

  useEffect(() => {
    setLearnedSplats(null)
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

        const cam = buildIntegerOrbitCamera(camRef.current)
        const vm = ctrlRef.current.viewMode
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
      const applied = await trainerRef.current.applyToSplatCloud(codecState.decodedSplats, {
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

  const { packet, fineCount } = codecState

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
            Wire: {(packet.wireBytes / 1024).toFixed(2)} KB ({packet.compressionRatio}× vs {(packet.rawVoxelBytes / 1024).toFixed(0)} KB Voxels)
          </span>
          <span className="ggs-pill ggs-pill-blue">
            Splats: {packet.splatCount} ({(fineCount / Math.max(1, packet.splatCount)).toFixed(2)}× superducted)
          </span>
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
              <button key={sc.id} className={`ggs-btn ${sceneType === sc.id ? 'active' : ''}`} onClick={() => setSceneType(sc.id)}>
                {sc.label}
              </button>
            ))}
          </div>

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
            <span>Harmonic quantx Rungs (p = {quantLevels}) &middot; {packet.bitsPerVoxel} bpv</span>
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
              <div className="ggs-card-val">{(packet.wireBytes / 1024).toFixed(2)} KB ({packet.compressionRatio}×)</div>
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
              {Array.from(packet.latentFeature16).map((val, idx) => (
                <span key={idx} className="ggs-tok">H[{idx}]={val}</span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
