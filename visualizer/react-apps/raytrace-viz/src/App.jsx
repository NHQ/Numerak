import React, { useState, useEffect, useRef, useCallback } from 'react'
import {
  GOLDEN_RAYTRACE_COMPUTE_WGSL,
  FULLSCREEN_BLIT_WGSL,
} from './goldenRaytraceShader.js'

const ONE = 2584 // F_18 = 2584

export default function App() {
  const canvasRef = useRef(null)
  const gpuRef = useRef(null)
  const dragRef = useRef({ active: false, lastX: 0, lastY: 0 })
  const stateRef = useRef({
    yaw: 0.35,
    pitch: 0.22,
    camDist: 6.4,
    animate: true,
    angle: 0,
    viewMode: 0,
    specPower: 8,
    enableRefl: 1,
    bandRes: 252,
    ssaa2x2: 0,
    timeTicks: 0,
    enableWaves: 0,
    enableFire: 0,
    enableFog: 0,
    freqMult: 1.0,
    width: 640,
    height: 480,
  })

  const [resolution, setResolution] = useState('480p') // '480p' | '720p'
  const [viewMode, setViewMode] = useState(0)
  const [specPower, setSpecPower] = useState(8)
  const [enableRefl, setEnableRefl] = useState(true)
  const [bandRes, setBandRes] = useState(252)
  const [ssaa2x2, setSsaa2x2] = useState(false)
  const [enableWaves, setEnableWaves] = useState(false)
  const [enableFire, setEnableFire] = useState(false)
  const [enableFog, setEnableFog] = useState(false)
  const [freqMult, setFreqMult] = useState(1.0)
  const [animate, setAnimate] = useState(true)
  const [gpuError, setGpuError] = useState(null)
  const [gpuReady, setGpuReady] = useState(false)
  const [liveFps, setLiveFps] = useState(0)
  const [uncappedBench, setUncappedBench] = useState(null)
  const [benchRunning, setBenchRunning] = useState(false)

  // Keep mutable ref synced with React controls for zero-overhead RAF loop
  useEffect(() => {
    const s = stateRef.current
    s.viewMode = viewMode
    s.specPower = specPower
    s.enableRefl = enableRefl ? 1 : 0
    s.bandRes = bandRes
    s.ssaa2x2 = ssaa2x2 ? 1 : 0
    s.enableWaves = enableWaves ? 1 : 0
    s.enableFire = enableFire ? 1 : 0
    s.enableFog = enableFog ? 1 : 0
    s.freqMult = freqMult
    s.animate = animate
  }, [viewMode, specPower, enableRefl, bandRes, ssaa2x2, enableWaves, enableFire, enableFog, freqMult, animate])

  // Pack 112-byte (28 x i32/u32) uniform buffer strictly as integers
  const writeUniforms = useCallback((device, uniformBuf, blitBuf) => {
    const s = stateRef.current
    const data = new Int32Array(28)
    const u32View = new Uint32Array(data.buffer)

    // Crane-up curve: close-up stays low and level; zooming out swerves upward
    // and pitches back down directly at the sphere center (0, 0, 0).
    const minDist = 2.1
    const maxDist = 8.5
    const tZoom = Math.max(0, Math.min(1, (s.camDist - minDist) / (maxDist - minDist)))
    const pitch = 0.08 + 0.92 * tZoom * tZoom

    const cosY = Math.cos(s.yaw)
    const sinY = Math.sin(s.yaw)
    const cosP = Math.cos(pitch)
    const sinP = Math.sin(pitch)

    const camX = Math.round(sinY * cosP * s.camDist * ONE)
    const camY = Math.round(sinP * s.camDist * ONE)
    const camZ = Math.round(cosY * cosP * s.camDist * ONE)

    const lightX = Math.round(Math.cos(s.angle * 0.9) * 3.1 * ONE)
    const lightY = Math.round((2.4 + Math.sin(s.angle * 0.6) * 0.5) * ONE)
    const lightZ = Math.round(Math.sin(s.angle * 0.9) * 3.1 * ONE)

    const satX = Math.round(Math.cos(-s.angle * 1.35) * 2.35 * ONE)
    const satY = Math.round((Math.sin(s.angle * 1.7) * 0.35 + 0.15) * ONE)
    const satZ = Math.round(Math.sin(-s.angle * 1.35) * 2.35 * ONE)

    u32View[0] = s.width
    u32View[1] = s.height
    data[2] = camX
    data[3] = camY
    data[4] = camZ
    data[5] = Math.round(cosY * ONE)
    data[6] = Math.round(sinY * ONE)
    data[7] = Math.round(cosP * ONE)
    data[8] = Math.round(-sinP * ONE) // Negative pitch aims directly back down at (0, 0, 0)
    data[9] = lightX
    data[10] = lightY
    data[11] = lightZ
    data[12] = satX
    data[13] = satY
    data[14] = satZ
    u32View[15] = s.viewMode
    u32View[16] = s.specPower
    u32View[17] = s.enableRefl
    u32View[18] = s.bandRes
    u32View[19] = s.ssaa2x2
    data[20] = s.timeTicks
    u32View[21] = s.enableWaves
    u32View[22] = s.enableFire
    u32View[23] = s.enableFog
    data[24] = Math.round(Math.pow(s.freqMult, 1.45) * 256) // Super-linear wave magnitude

    device.queue.writeBuffer(uniformBuf, 0, data)
    device.queue.writeBuffer(blitBuf, 0, new Uint32Array([s.width, s.height]))
  }, [])

  // Initialize / Reallocate WebGPU pipeline on resolution change
  useEffect(() => {
    let cancelled = false
    let rafId = 0

    const width = resolution === '720p' ? 1280 : 640
    const height = resolution === '720p' ? 720 : 480
    stateRef.current.width = width
    stateRef.current.height = height

    async function init() {
      if (!navigator.gpu) {
        setGpuError('WebGPU is not available in this browser. Open in Chrome, Edge, or Safari with WebGPU enabled.')
        return
      }
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
      if (!adapter) {
        setGpuError('No WebGPU adapter found on this system.')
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

      const computeModule = device.createShaderModule({ code: GOLDEN_RAYTRACE_COMPUTE_WGSL })
      const blitModule = device.createShaderModule({ code: FULLSCREEN_BLIT_WGSL })

      const computePipeline = device.createComputePipeline({
        layout: 'auto',
        compute: { module: computeModule, entryPoint: 'main' },
      })

      const renderPipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module: blitModule, entryPoint: 'vs_main' },
        fragment: {
          module: blitModule,
          entryPoint: 'fs_main',
          targets: [{ format }],
        },
        primitive: { topology: 'triangle-list' },
      })

      const fbBuffer = device.createBuffer({
        size: width * height * 4,
        usage: GPUBufferUsage.STORAGE,
      })
      const uniformBuf = device.createBuffer({
        size: 112,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      })
      const blitBuf = device.createBuffer({
        size: 8,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      })

      const computeBindGroup = device.createBindGroup({
        layout: computePipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: uniformBuf } },
          { binding: 1, resource: { buffer: fbBuffer } },
        ],
      })

      const blitBindGroup = device.createBindGroup({
        layout: renderPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: blitBuf } },
          { binding: 1, resource: { buffer: fbBuffer } },
        ],
      })

      gpuRef.current = {
        device,
        context,
        computePipeline,
        renderPipeline,
        uniformBuf,
        blitBuf,
        computeBindGroup,
        blitBindGroup,
        fbBuffer,
        width,
        height,
      }
      setGpuError(null)
      setGpuReady(true)

      let frames = 0
      let lastFpsStamp = performance.now()
      let lastFrameStamp = performance.now()

      const frame = (now) => {
        if (cancelled) return
        if (stateRef.current.benchActive) {
          frames = 0
          lastFpsStamp = now
          lastFrameStamp = now
          rafId = requestAnimationFrame(frame)
          return
        }
        const dt = Math.min(0.05, (now - lastFrameStamp) / 1000)
        lastFrameStamp = now
        const speedMult = Math.pow(stateRef.current.freqMult, 0.45)
        stateRef.current.timeTicks = (stateRef.current.timeTicks + Math.max(1, Math.round(dt * 120 * speedMult))) | 0
        if (stateRef.current.animate) {
          stateRef.current.angle += dt * 0.85 * speedMult
        }

        writeUniforms(device, uniformBuf, blitBuf)

        const encoder = device.createCommandEncoder()
        const cpass = encoder.beginComputePass()
        cpass.setPipeline(computePipeline)
        cpass.setBindGroup(0, computeBindGroup)
        cpass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8))
        cpass.end()

        const rpass = encoder.beginRenderPass({
          colorAttachments: [
            {
              view: context.getCurrentTexture().createView(),
              loadOp: 'clear',
              storeOp: 'store',
              clearValue: { r: 0.04, g: 0.06, b: 0.09, a: 1 },
            },
          ],
        })
        rpass.setPipeline(renderPipeline)
        rpass.setBindGroup(0, blitBindGroup)
        rpass.draw(3)
        rpass.end()

        device.queue.submit([encoder.finish()])

        frames++
        if (now - lastFpsStamp >= 500) {
          setLiveFps(Math.round((frames * 1000) / (now - lastFpsStamp)))
          frames = 0
          lastFpsStamp = now
        }

        rafId = requestAnimationFrame(frame)
      }

      rafId = requestAnimationFrame(frame)
    }

    init().catch((err) => {
      if (!cancelled) setGpuError(err?.message || String(err))
    })

    return () => {
      cancelled = true
      if (rafId) cancelAnimationFrame(rafId)
      if (gpuRef.current) {
        try {
          gpuRef.current.fbBuffer.destroy()
          gpuRef.current.uniformBuf.destroy()
          gpuRef.current.blitBuf.destroy()
        } catch {
          // Ignore cleanup errors
        }
        gpuRef.current = null
      }
    }
  }, [resolution, writeUniforms])

  // Uncapped GPU Throughput Benchmark (120 compute frames awaited on uncontested GPU queue)
  const runUncappedBenchmark = async () => {
    const gpu = gpuRef.current
    if (!gpu || benchRunning) return
    setBenchRunning(true)
    stateRef.current.benchActive = true
    const { device, computePipeline, computeBindGroup, uniformBuf, blitBuf, width, height } = gpu

    // Drain any in-flight live display frame before starting the benchmark
    await device.queue.onSubmittedWorkDone()
    writeUniforms(device, uniformBuf, blitBuf)

    const N_FRAMES = 120
    const wgX = Math.ceil(width / 8)
    const wgY = Math.ceil(height / 8)

    // Warmup
    const warm = device.createCommandEncoder()
    const wp = warm.beginComputePass()
    wp.setPipeline(computePipeline)
    wp.setBindGroup(0, computeBindGroup)
    wp.dispatchWorkgroups(wgX, wgY)
    wp.end()
    device.queue.submit([warm.finish()])
    await device.queue.onSubmittedWorkDone()

    const t0 = performance.now()
    const encoder = device.createCommandEncoder()
    for (let i = 0; i < N_FRAMES; i++) {
      const pass = encoder.beginComputePass()
      pass.setPipeline(computePipeline)
      pass.setBindGroup(0, computeBindGroup)
      pass.dispatchWorkgroups(wgX, wgY)
      pass.end()
    }
    device.queue.submit([encoder.finish()])
    await device.queue.onSubmittedWorkDone()
    const elapsedMs = performance.now() - t0

    const fps = (N_FRAMES * 1000) / elapsedMs
    const msPerFrame = elapsedMs / N_FRAMES
    const subSamples = stateRef.current.ssaa2x2 ? 4 : 1
    const raysPerPixel = (stateRef.current.enableRefl ? 3 : 2) * subSamples // primary + shadow (+ reflection) x SSAA
    const mraysPerSec = (width * height * raysPerPixel * fps) / 1e6

    setUncappedBench({
      resolution: `${width}×${height}`,
      fps: fps.toFixed(1),
      msPerFrame: msPerFrame.toFixed(2),
      mraysPerSec: mraysPerSec.toFixed(1),
    })
    stateRef.current.benchActive = false
    setBenchRunning(false)
  }

  // Left/right drag orbits yaw; up/down drag (and wheel) zooms in/out along the crane-up curve
  const onPointerDown = (e) => {
    dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e) => {
    if (!dragRef.current.active) return
    const dx = e.clientX - dragRef.current.lastX
    const dy = e.clientY - dragRef.current.lastY
    dragRef.current.lastX = e.clientX
    dragRef.current.lastY = e.clientY
    stateRef.current.yaw -= dx * 0.008
    stateRef.current.camDist = Math.max(2.1, Math.min(8.5, stateRef.current.camDist + dy * 0.02))
  }
  const onPointerUp = () => {
    dragRef.current.active = false
  }
  const onWheel = (e) => {
    e.preventDefault()
    stateRef.current.camDist = Math.max(2.1, Math.min(8.5, stateRef.current.camDist + e.deltaY * 0.005))
  }

  return (
    <div className="grt-shell">
      <div className="grt-header">
        <div>
          <h2>Golden Numerology WebGPU Raytracer</h2>
          <p className="grt-sub">
            100% pure-integer WGSL compute raytracer (ONE = F_18 = 2584, 2×2 integer SSAA, 3D Fresnel light orb, zero f32 ops in ray intersection, shadows, reflections, or gLog/gExp shading).
          </p>
        </div>
        <div className="grt-badges">
          <span className="grt-pill grt-pill-green">Display: {liveFps} FPS (VSync)</span>
          <span className="grt-pill grt-pill-gold">{resolution === '720p' ? '1280×720 (720p)' : '640×480 (480p)'}</span>
          <span className="grt-pill">0 f32 Ray Ops</span>
        </div>
      </div>

      <div className="grt-layout">
        <div className="grt-controls">
          <div className="grt-sec-title">Display &amp; Benchmark</div>
          <div className="grt-btn-row">
            <button
              type="button"
              className={`grt-btn ${resolution === '480p' ? 'active' : ''}`}
              onClick={() => { setResolution('480p'); setUncappedBench(null) }}
            >
              480p (640×480)
            </button>
            <button
              type="button"
              className={`grt-btn ${resolution === '720p' ? 'active' : ''}`}
              onClick={() => { setResolution('720p'); setUncappedBench(null) }}
            >
              720p (1280×720)
            </button>
          </div>

          <button
            type="button"
            className="grt-btn-primary"
            disabled={!gpuReady || benchRunning}
            onClick={runUncappedBenchmark}
          >
            {benchRunning ? 'Running 120 GPU Frames...' : 'Measure Uncapped GPU FPS (120 Frames)'}
          </button>

          {uncappedBench && (
            <div className="grt-bench-box">
              <div className="grt-row"><span>Resolution</span><strong>{uncappedBench.resolution}</strong></div>
              <div className="grt-row"><span>Uncapped GPU FPS</span><strong className="text-green">{uncappedBench.fps} FPS</strong></div>
              <div className="grt-row"><span>GPU Frame Time</span><strong>{uncappedBench.msPerFrame} ms</strong></div>
              <div className="grt-row"><span>Throughput</span><strong>{uncappedBench.mraysPerSec} MRays/s</strong></div>
            </div>
          )}

          <div className="grt-sec-title">View Mode</div>
          <div className="grt-btn-col">
            {[
              [0, 'Golden Shaded (gLog Spec + Shadows)'],
              [1, 'gLog Logarithmic Depth Bands'],
              [2, 'Integer Surface Normals (F_18)'],
            ].map(([m, lbl]) => (
              <button
                key={m}
                type="button"
                className={`grt-btn ${viewMode === m ? 'active' : ''}`}
                onClick={() => setViewMode(m)}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="grt-sec-title">
            gLog Specular Exponent: p = {specPower}
            {({ 1: ' (F_2)', 2: ' (F_3)', 3: ' (F_4)', 5: ' (F_5)', 8: ' (F_6)', 13: ' (F_7)', 21: ' (F_8)', 34: ' (F_9)', 55: ' (F_10)', 89: ' (F_11)', 144: ' (F_12)', 233: ' (F_13)', 377: ' (F_14)', 610: ' (F_15)' })[specPower] || ''}
          </div>
          <input
            type="range"
            className="grt-slider"
            min={1}
            max={610}
            step={1}
            value={specPower}
            onChange={(e) => setSpecPower(Number(e.target.value))}
          />
          <div className="grt-btn-row">
            {[3, 8, 21, 55, 144, 377, 610].map((p) => (
              <button
                key={p}
                type="button"
                className={`grt-btn ${specPower === p ? 'active' : ''}`}
                onClick={() => setSpecPower(p)}
              >
                {p}
              </button>
            ))}
          </div>

          <div className="grt-sec-title">
            gLog Band Resolution: R = {bandRes} (&phi;^(1/{bandRes}))
          </div>
          <input
            type="range"
            className="grt-slider"
            min={7}
            max={252}
            step={7}
            value={bandRes < 7 ? 7 : bandRes}
            onChange={(e) => setBandRes(Number(e.target.value))}
          />
          <div className="grt-btn-row">
            {[1, 7, 14, 21, 42, 84, 252].map((r) => (
              <button
                key={r}
                type="button"
                className={`grt-btn ${bandRes === r ? 'active' : ''}`}
                onClick={() => setBandRes(r)}
              >
                {r}
              </button>
            ))}
          </div>

          <div className="grt-sec-title">Scene Simulations (Pure i32/u32)</div>
          <label className="grt-check">
            <input type="checkbox" checked={enableWaves} onChange={(e) => setEnableWaves(e.target.checked)} />
            <span>Spiraling 2-Phase Ocean Waves</span>
          </label>
          <label className="grt-check">
            <input type="checkbox" checked={enableFire} onChange={(e) => setEnableFire(e.target.checked)} />
            <span>Moon Flames (Slipstream Waft)</span>
          </label>
          <label className="grt-check">
            <input type="checkbox" checked={enableFog} onChange={(e) => setEnableFog(e.target.checked)} />
            <span>Rolling Volumetric Fog &amp; Wisps</span>
          </label>

          <div className="grt-sec-title">
            Frequency Multiplier: {freqMult.toFixed(2)}× (Orbit {Math.pow(freqMult, 0.45).toFixed(2)}× &middot; Waves {Math.pow(freqMult, 1.45).toFixed(2)}×)
          </div>
          <input
            type="range"
            className="grt-slider"
            min={0.5}
            max={4.0}
            step={0.05}
            value={freqMult}
            onChange={(e) => setFreqMult(Number(e.target.value))}
          />
          <div className="grt-btn-row">
            {[0.5, 1, 2, 3, 4].map((m) => (
              <button
                key={m}
                type="button"
                className={`grt-btn ${Math.abs(freqMult - m) < 0.01 ? 'active' : ''}`}
                onClick={() => setFreqMult(m)}
              >
                {m}×
              </button>
            ))}
          </div>

          <div className="grt-sec-title">Pipeline Toggles</div>
          <label className="grt-check">
            <input type="checkbox" checked={ssaa2x2} onChange={(e) => setSsaa2x2(e.target.checked)} />
            <span>2×2 SSAA Anti-Aliasing (4 rays/px)</span>
          </label>
          <label className="grt-check">
            <input type="checkbox" checked={enableRefl} onChange={(e) => setEnableRefl(e.target.checked)} />
            <span>1-Bounce Mirror Reflection (kr = F_16 / F_18)</span>
          </label>
          <label className="grt-check">
            <input type="checkbox" checked={animate} onChange={(e) => setAnimate(e.target.checked)} />
            <span>Orbit Light &amp; Sapphire Satellite</span>
          </label>
        </div>

        <div className="grt-stage">
          {gpuError ? (
            <div className="grt-error">{gpuError}</div>
          ) : (
            <canvas
              ref={canvasRef}
              className="grt-canvas"
              style={{ aspectRatio: resolution === '720p' ? '16 / 9' : '4 / 3' }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onWheel={onWheel}
            />
          )}
          <div className="grt-caption">
            Drag left/right to orbit &middot; Drag up/down (or scroll) to zoom in/out with crane-up aim &middot; Pure i32/u32 WebGPU raytracing.
          </div>
        </div>
      </div>
    </div>
  )
}
