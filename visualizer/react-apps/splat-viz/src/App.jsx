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

const SCENES = [
  { id: 'temple_aurora', label: 'Golden Temple + Volumetric Aurora' },
  { id: 'crystal_nebula', label: '24-Cell Crystal + Spiral Nebula' },
  { id: 'torus_reactor', label: 'Symplectic Plasma Torus' },
]

const VIEW_MODES = [
  { id: 0, label: 'Golden-Gaussian Wire Splats (i32)' },
  { id: 1, label: 'Subductive LOD Split (F_n -> F_{n-1}+F_{n-2})' },
  { id: 2, label: '16×16 Tile Density Heatmap' },
  { id: 3, label: 'Base-φ gLog Depth Buffer' },
  { id: 4, label: 'Ground-Truth Dense Voxel Raymarch' },
]

export default function App() {
  const canvasRef = useRef(null)
  const gpuRef = useRef(null)
  const dragRef = useRef({ active: false, lastX: 0, lastY: 0 })

  const [sceneType, setSceneType] = useState('temple_aurora')
  const [voxelDim, setVoxelDim] = useState(48)
  const [resolution, setResolution] = useState('480p')
  const [quantLevels, setQuantLevels] = useState(24)
  const [superductThreshold, setSuperductThreshold] = useState(30)
  const [useH4, setUseH4] = useState(true)
  const [neuralImprint, setNeuralImprint] = useState(true)
  const [enableSubductLod, setEnableSubductLod] = useState(true)
  const [bandRes, setBandRes] = useState(252)
  const [viewMode, setViewMode] = useState(0)
  const [autoOrbit, setAutoOrbit] = useState(true)
  const [gpuError, setGpuError] = useState(null)
  const [liveFps, setLiveFps] = useState(0)
  const [benchResult, setBenchResult] = useState(null)
  const [benchBusy, setBenchBusy] = useState(false)

  const camRef = useRef({
    yaw: 0.55,
    pitch: 0.32,
    camDist: 5.0,
    lightAngle: 0.7,
  })

  const ctrlRef = useRef({
    viewMode: 0,
    enableSubductLod: true,
    bandRes: 252,
    autoOrbit: true,
    benchActive: false,
  })

  useEffect(() => {
    ctrlRef.current.viewMode = viewMode
    ctrlRef.current.enableSubductLod = enableSubductLod
    ctrlRef.current.bandRes = bandRes
    ctrlRef.current.autoOrbit = autoOrbit
  }, [viewMode, enableSubductLod, bandRes, autoOrbit])

  // Recompute Multi-Dim Voxel Scene -> Golden Superduction -> Lossy '11'-Sync Wire Stream -> Decoded Splats
  const codecState = useMemo(() => {
    const t0 = performance.now()
    const volume = generateMultiDimVoxelScene(sceneType, { dim: voxelDim, seed: 89 })
    const fineCount = ingestVoxelVolumeToGoldenSplats(volume, { superductThreshold: 0 }).splats.length
    const ingested = ingestVoxelVolumeToGoldenSplats(volume, { superductThreshold })
    const packet = encodeGoldenGaussianWire(ingested, {
      quantLevels,
      useH4Lattice: useH4,
    })
    const decodedSplats = decodeGoldenGaussianWire(packet, { neuralImprint })
    const codecMs = +(performance.now() - t0).toFixed(1)
    return {
      volume,
      fineCount,
      ingested,
      packet,
      decodedSplats,
      codecMs,
    }
  }, [sceneType, voxelDim, quantLevels, superductThreshold, useH4, neuralImprint])

  // Upload new wire-decoded splats & ground-truth voxels whenever codec settings change
  useEffect(() => {
    const gpu = gpuRef.current
    if (!gpu) return
    gpu.renderer.uploadDenseVoxels(codecState.volume)
    gpu.renderer.uploadSplats(codecState.decodedSplats)
  }, [codecState])

  // Initialize WebGPU compute renderer + fullscreen canvas blit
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
      renderer.uploadSplats(codecState.decodedSplats)

      const blitMod = device.createShaderModule({ code: GOLDEN_SPLAT_BLIT_WGSL })
      const blitPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module: blitMod, entryPoint: 'vs_main' },
        fragment: {
          module: blitMod,
          entryPoint: 'fs_main',
          targets: [{ format }],
        },
        primitive: { topology: 'triangle-list' },
      })

      const blitBuf = device.createBuffer({
        size: 8,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      })
      device.queue.writeBuffer(blitBuf, 0, new Uint32Array([width, height]))

      const blitBG = device.createBindGroup({
        layout: blitPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: blitBuf } },
          { binding: 1, resource: { buffer: renderer.fbBuf } },
        ],
      })

      gpuRef.current = { device, context, renderer, blitPipeline, blitBG, blitBuf, width, height }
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

        const cam = buildIntegerOrbitCamera(camRef.current)
        const vm = ctrlRef.current.viewMode
        renderer.writeRenderUniforms(cam, {
          viewMode: vm === 4 ? 0 : vm,
          enableSubductLod: ctrlRef.current.enableSubductLod,
          lodPxThresh: 8,
          bandRes: ctrlRef.current.bandRes,
        })

        const enc = device.createCommandEncoder()
        if (vm === 4) renderer.encodeDenseVoxelFrame(enc)
        else renderer.encodeSplatFrame(enc)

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
        rpass.setBindGroup(0, blitBG)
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
      if (gpuRef.current) {
        gpuRef.current.renderer.destroy()
        try {
          gpuRef.current.blitBuf.destroy()
        } catch {}
        gpuRef.current = null
      }
    }
  }, [resolution])

  const runHeadToHeadBenchmark = async () => {
    const gpu = gpuRef.current
    if (!gpu || benchBusy) return
    setBenchBusy(true)
    ctrlRef.current.benchActive = true
    try {
      await gpu.device.queue.onSubmittedWorkDone()
      const cam = buildIntegerOrbitCamera(camRef.current)
      const bSplat = await gpu.renderer.benchmarkFPS(cam, {
        mode: 'splats',
        frames: 80,
        enableSubductLod: ctrlRef.current.enableSubductLod,
        bandRes: ctrlRef.current.bandRes,
      })
      const bVoxel = await gpu.renderer.benchmarkFPS(cam, {
        mode: 'dense_voxels',
        frames: 80,
      })
      setBenchResult({
        res: `${gpu.width}×${gpu.height}`,
        splatFps: bSplat.fps,
        splatMs: bSplat.msPerFrame,
        voxelFps: bVoxel.fps,
        voxelMs: bVoxel.msPerFrame,
        speedup: +(bSplat.fps / Math.max(0.1, bVoxel.fps)).toFixed(2),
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
  const onPointerUp = () => {
    dragRef.current.active = false
  }
  const onWheel = (e) => {
    e.preventDefault()
    camRef.current.camDist = Math.max(2.1, Math.min(8.5, camRef.current.camDist + e.deltaY * 0.0035))
  }

  const { packet, fineCount } = codecState

  return (
    <div className="ggs-shell">
      <div className="ggs-header">
        <div>
          <h2>Golden-Gaussian Wire Codec &amp; Volumetric Splat Renderer</h2>
          <p className="ggs-sub">
            100% Pure-Integer WebGPU (ONE = F_18 = 2584, zero f32 compute) &middot; Lossy quantx + H4 + &apos;11&apos;-Sync Wire Stream &middot; Subductive F_n &rarr; F_&#123;n-1&#125; + F_&#123;n-2&#125; LOD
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
          <div className="ggs-sec-title">Multi-Dim Voxel Input Scene</div>
          <div className="ggs-btn-col">
            {SCENES.map((sc) => (
              <button
                key={sc.id}
                className={`ggs-btn ${sceneType === sc.id ? 'active' : ''}`}
                onClick={() => setSceneType(sc.id)}
              >
                {sc.label}
              </button>
            ))}
          </div>

          <div className="ggs-sec-title">Voxel Grid &amp; Framebuffer</div>
          <div className="ggs-btn-row">
            {[32, 48, 64].map((d) => (
              <button
                key={d}
                className={`ggs-btn ${voxelDim === d ? 'active' : ''}`}
                onClick={() => setVoxelDim(d)}
              >
                {d}³ Voxels
              </button>
            ))}
            {['480p', '720p'].map((r) => (
              <button
                key={r}
                className={`ggs-btn ${resolution === r ? 'active' : ''}`}
                onClick={() => setResolution(r)}
              >
                {r}
              </button>
            ))}
          </div>

          <div className="ggs-sec-title">Over-the-Wire Lossy Bottleneck</div>
          <label className="ggs-slider-row">
            <span>Harmonic quantx Rungs (p = {quantLevels}) &middot; {packet.bitsPerVoxel} bpv</span>
            <input
              type="range"
              min={6}
              max={64}
              step={2}
              value={quantLevels}
              onChange={(e) => setQuantLevels(Number(e.target.value))}
            />
          </label>
          <label className="ggs-slider-row">
            <span>2×2×2 Octree Superduction (τ = {superductThreshold})</span>
            <input
              type="range"
              min={0}
              max={54}
              step={2}
              value={superductThreshold}
              onChange={(e) => setSuperductThreshold(Number(e.target.value))}
            />
          </label>
          <label className="ggs-slider-row">
            <span>Base-φ Gaussian gLog Bands (R = {bandRes})</span>
            <input
              type="range"
              min={7}
              max={252}
              step={7}
              value={bandRes}
              onChange={(e) => setBandRes(Number(e.target.value))}
            />
          </label>

          <label className="ggs-check">
            <input type="checkbox" checked={useH4} onChange={(e) => setUseH4(e.target.checked)} />
            <span>4D Hurwitz H₄ (24-Cell) Lattice Snap</span>
          </label>
          <label className="ggs-check">
            <input type="checkbox" checked={neuralImprint} onChange={(e) => setNeuralImprint(e.target.checked)} />
            <span>Boltzmann-KAN + Biharmonic Imprint</span>
          </label>
          <label className="ggs-check">
            <input type="checkbox" checked={enableSubductLod} onChange={(e) => setEnableSubductLod(e.target.checked)} />
            <span>Subductive Close-Up LOD (1597+987=2584)</span>
          </label>
          <label className="ggs-check">
            <input type="checkbox" checked={autoOrbit} onChange={(e) => setAutoOrbit(e.target.checked)} />
            <span>Auto-Orbit Camera</span>
          </label>

          <div className="ggs-sec-title">Render Pipeline Mode</div>
          <div className="ggs-btn-col">
            {VIEW_MODES.map((m) => (
              <button
                key={m.id}
                className={`ggs-btn ${viewMode === m.id ? 'active' : ''}`}
                onClick={() => setViewMode(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>

          <button
            className="ggs-btn active"
            style={{ textAlign: 'center', fontWeight: 600, marginTop: 4 }}
            onClick={runHeadToHeadBenchmark}
            disabled={benchBusy}
          >
            {benchBusy ? 'Benchmarking WebGPU...' : '⚡ Benchmark Wire Splats vs Dense Voxels'}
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
              <div className="ggs-card-label">Rate / Active Splats</div>
              <div className="ggs-card-val">{packet.bitsPerVoxel} bpv &middot; {packet.splatCount} splats</div>
            </div>
            <div className="ggs-card">
              <div className="ggs-card-label">CPU Wire Encode+Decode</div>
              <div className="ggs-card-val">{codecState.codecMs} ms</div>
            </div>
            <div className="ggs-card">
              <div className="ggs-card-label">Uncapped GPU Benchmark</div>
              <div className="ggs-card-val">
                {benchResult
                  ? `${benchResult.splatFps} vs ${benchResult.voxelFps} FPS (${benchResult.speedup}×)`
                  : 'Click Benchmark'}
              </div>
            </div>
          </div>

          <div className="ggs-card">
            <div className="ggs-card-label">
              Embedded 16-Slot Fibonacci-Hadamard Wire Feature Spectrum (Consumed Directly by GoldenCausalTransformerWebGPU — Zero Voxel Decode)
            </div>
            <div className="ggs-token-strip">
              {Array.from(packet.latentFeature16).map((val, idx) => (
                <span key={idx} className="ggs-tok">
                  H[{idx}]={val}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
