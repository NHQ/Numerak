import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import {
  WIRE_MODES,
  encodeManifoldWireFrame,
  decodeManifoldWireFrame,
  crc16Ccitt,
} from '../../../../codec/ManifoldTorusGloatWireCodec.js'
import {
  CHANNEL_LAYOUT,
  POLYHEDRAL_MODES,
  POLYHEDRAL_PRESET_NAMES,
  createPresetChannels,
  getPolyhedralModeInfo,
  evalShellFieldFk,
  ManifoldTorusGeneralEngine,
} from '../../../../engine/manifold_torus/ManifoldTorusGeneralEngine.js'
import {
  BUILTIN_REGRESSION_TARGETS,
  parseObjMesh,
  buildRegressionTargetFromMesh,
  buildRegressionTargetFromVoxelMatrix,
  createBuiltinRegressionTarget,
  ManifoldTorusS3Regressor,
  rankBestPolyhedralArchetypes,
  interpolateManifoldChannels40,
} from '../../../../engine/manifold_torus/ManifoldTorusS3Regressor.js'
import {
  bakeManifoldTorusToMesh,
  exportMeshToObj,
  exportMeshToGlb,
} from '../../../../engine/manifold_torus/ManifoldTorusMeshBaker.js'
import {
  buildCameraBasis,
  createWebGpuPolyhedraContext,
  renderCpuFallbackFrame,
} from './polyhedraGpuRenderer.js'

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))
const MAX_REGRESSION_ITERS = 90

const PRESET_CATALOG = [
  {
    family: 'Convex Platonic & Golden H₃',
    items: [
      { id: 'poly_tetrahedron', label: 'Tetrahedron', sub: '4 faces · simplex', color: '#f06b3d', key: '1' },
      { id: 'poly_cube', label: 'Hexahedron (Cube)', sub: '6 faces · cubic', color: '#3db8f5', key: '2' },
      { id: 'poly_octahedron', label: 'Octahedron', sub: '8 faces · dual', color: '#47e6ad', key: '3' },
      { id: 'poly_golden_dodecahedron', label: 'Golden Dodecahedron', sub: '12 faces · (b_φ, a_φ)', color: '#f5c238', key: '4' },
      { id: 'poly_golden_icosahedron', label: 'Golden Icosahedron', sub: '20 faces · H₃', color: '#c261f5', key: '5' },
    ],
  },
  {
    family: 'Space-Filling Cellular Polyhedra',
    items: [
      { id: 'poly_rhombic_dodecahedron', label: 'Rhombic Dodecahedron', sub: '12 rhombic faces', color: '#eb8a57', key: '6' },
      { id: 'poly_kelvin_cell', label: 'Kelvin Foam Cell', sub: '6 sq + 8 hex (√3/2)', color: '#38dce0', key: '7' },
    ],
  },
  {
    family: 'Concave Star Polyhedra (C∞ smin)',
    items: [
      { id: 'poly_stella_octangula', label: 'Stella Octangula', sub: '8-pt compound T₊ ∪ T₋', color: '#f5528f', key: '8' },
      { id: 'poly_stellated_dodecahedron', label: 'Stellated Dodecahedron', sub: '12-pt Kepler-Poinsot', color: '#fac742', key: '9' },
    ],
  },
  {
    family: '3D Polygon Prisms & Faceted Tori',
    items: [
      { id: 'poly_hex_prism', label: 'N-gon Polygon Prism', sub: 'Flat caps + twist', color: '#5ce070', key: '0' },
      { id: 'poly_star_pentagram_prism', label: 'Star-Polygon Prism', sub: 'Concave N-pt star', color: '#fa942e', key: '-' },
      { id: 'poly_hex_torus', label: 'Polygonal Torus', sub: 'N-ring × M-tube + Möbius', color: '#57c7fa', key: '=' },
    ],
  },
  {
    family: 'Classic Smooth Clifford Tori',
    items: [
      { id: 'calibration_coin', label: 'Calibration Coin', sub: '3-shell torus', color: '#f5c73d' },
      { id: 'clifford_seed', label: 'Clifford Seed', sub: 'H₄ Lucas carrier', color: '#42e08f' },
      { id: 'villarceau_shell', label: 'Villarceau Shell', sub: 'Braid + Cassini', color: '#db6be6' },
      { id: 'roots_and_shoots', label: 'Roots & Shoots', sub: '5-shell FH16', color: '#4dd675' },
    ],
  },
]

const PRESET_META_MAP = Object.fromEntries(
  PRESET_CATALOG.flatMap((g) => g.items).map((it) => [it.id, it]),
)

const FLAT_KEY_TO_PRESET = Object.fromEntries(
  PRESET_CATALOG.flatMap((g) => g.items)
    .filter((it) => it.key)
    .map((it) => [it.key, it.id]),
)

const MATERIAL_SWATCHES = [
  { name: 'Golden Ratio', rgb: [0.96, 0.76, 0.22] },
  { name: 'Sapphire', rgb: [0.24, 0.72, 0.96] },
  { name: 'Emerald', rgb: [0.26, 0.90, 0.62] },
  { name: 'Amethyst', rgb: [0.76, 0.38, 0.96] },
  { name: 'Rose Star', rgb: [0.96, 0.32, 0.56] },
  { name: 'Cyan Foam', rgb: [0.22, 0.86, 0.88] },
  { name: 'Amber Copper', rgb: [0.96, 0.54, 0.24] },
  { name: 'Pearl Ivory', rgb: [0.92, 0.94, 0.98] },
]

const RESOLUTIONS = {
  '360p': { width: 480, height: 360, label: '480×360' },
  '480p': { width: 640, height: 480, label: '640×480' },
  square: { width: 640, height: 640, label: '640×640' },
  '720p': { width: 1280, height: 720, label: '1280×720' },
}

const BAKE_RESOLUTIONS = [
  { res: 24, label: '24³ Fast' },
  { res: 32, label: '32³ Crisp' },
  { res: 44, label: '44³ Fine' },
]

const WIRE_MODE_OPTIONS = [
  { id: 'raw', label: 'Live Float64', code: null },
  { id: 'gloat16', label: 'RAW_GLOAT16 (84B)', code: WIRE_MODES.RAW_GLOAT16 },
  { id: 'fib16', label: 'FIB_GLOAT16_Δ', code: WIRE_MODES.FIBONACCI_GLOAT16_DELTA },
  { id: 'gloat8', label: 'RAW_GLOAT8 (44B)', code: WIRE_MODES.RAW_GLOAT8 },
]

function extractParamsFromChannels(presetId, ch) {
  const info = getPolyhedralModeInfo(ch)
  return {
    presetId,
    isPolyhedral: info.isPolyhedral,
    polyMode: info.polyMode,
    radius: Number((ch[CHANNEL_LAYOUT.CLIFFORD_B] || 0.65).toFixed(3)),
    blend: info.isPolyhedral ? info.polyBlend : 0.0,
    sharpness: info.isPolyhedral ? info.kappa : 48.0,
    sides: info.sides,
    tubeSides: info.tubeSides,
    aspectHeight: Number(info.aspectHeight.toFixed(2)),
    majorRadius: Number(info.majorRadius.toFixed(2)),
    twist: Number(info.twist.toFixed(2)),
    alpha4: Number((ch[CHANNEL_LAYOUT.ALPHA4] || 0).toFixed(3)),
    gamma4: Number((ch[CHANNEL_LAYOUT.GAMMA4] || 0).toFixed(3)),
    shellCount: Math.max(1, Math.round(ch[CHANNEL_LAYOUT.SHELL_COUNT] || 1)),
    shellSpacing: Number((ch[CHANNEL_LAYOUT.SHELL_SPACING] || 0.14).toFixed(3)),
    transmittance: Number((ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] || 0.74).toFixed(2)),
    aspectStretch: Number((ch[CHANNEL_LAYOUT.ASPECT_2] || 0).toFixed(2)),
    pisanoAmp: Number((ch[CHANNEL_LAYOUT.PISANO_0] || 0).toFixed(3)),
    chebAmp: Number((ch[CHANNEL_LAYOUT.CHEB_T3] || 0).toFixed(3)),
    cassiniAmp: Number((ch[CHANNEL_LAYOUT.CASSINI_0] || 0).toFixed(3)),
    fh16Coupling: Number((ch[CHANNEL_LAYOUT.FH16_COUPLING] || 0).toFixed(2)),
    albedo: [
      ch[CHANNEL_LAYOUT.ALBEDO_R] || 0.96,
      ch[CHANNEL_LAYOUT.ALBEDO_G] || 0.76,
      ch[CHANNEL_LAYOUT.ALBEDO_B] || 0.22,
    ],
  }
}

function applyParamPatchToChannels(prevCh, patch) {
  const ch = new Float64Array(prevCh)
  const info = getPolyhedralModeInfo(ch)

  if ('radius' in patch) ch[CHANNEL_LAYOUT.CLIFFORD_B] = patch.radius
  if ('alpha4' in patch) ch[CHANNEL_LAYOUT.ALPHA4] = patch.alpha4
  if ('gamma4' in patch) ch[CHANNEL_LAYOUT.GAMMA4] = patch.gamma4
  if ('shellCount' in patch) ch[CHANNEL_LAYOUT.SHELL_COUNT] = patch.shellCount
  if ('shellSpacing' in patch) ch[CHANNEL_LAYOUT.SHELL_SPACING] = patch.shellSpacing
  if ('transmittance' in patch) ch[CHANNEL_LAYOUT.MEMBRANE_TRANSMITTANCE] = patch.transmittance
  if ('albedo' in patch) {
    ch[CHANNEL_LAYOUT.ALBEDO_R] = patch.albedo[0]
    ch[CHANNEL_LAYOUT.ALBEDO_G] = patch.albedo[1]
    ch[CHANNEL_LAYOUT.ALBEDO_B] = patch.albedo[2]
  }
  if ('blend' in patch && info.isPolyhedral) {
    ch[CHANNEL_LAYOUT.PINCH_AMP] = Math.max(0.001, Math.min(1.0, patch.blend))
  }
  if ('sharpness' in patch && info.isPolyhedral) {
    ch[CHANNEL_LAYOUT.CUSP_SHARPNESS] = patch.sharpness
  }
  if ('sides' in patch) {
    ch[CHANNEL_LAYOUT.BRAID_TURNS] = patch.sides
  }
  if ('tubeSides' in patch && info.polyMode === POLYHEDRAL_MODES.POLYGONAL_TORUS) {
    ch[CHANNEL_LAYOUT.CUSP_SHAVER_AMP] = patch.tubeSides
  }
  if (
    'aspectHeight' in patch &&
    (info.polyMode === POLYHEDRAL_MODES.NGON_PRISM || info.polyMode === POLYHEDRAL_MODES.STAR_POLYGON_PRISM)
  ) {
    ch[CHANNEL_LAYOUT.CUSP_SHAVER_AMP] = patch.aspectHeight
  }
  if ('majorRadius' in patch && info.polyMode === POLYHEDRAL_MODES.POLYGONAL_TORUS) {
    ch[CHANNEL_LAYOUT.COLLAR_SEAM_RADIUS] = patch.majorRadius
  }
  if ('twist' in patch) {
    ch[CHANNEL_LAYOUT.BRAID_TWIST] =
      info.polyMode === POLYHEDRAL_MODES.POLYGONAL_TORUS ? Math.round(patch.twist) : patch.twist
  }
  if ('aspectStretch' in patch) {
    ch[CHANNEL_LAYOUT.ASPECT_2] = patch.aspectStretch
    if (info.isPolyhedral) ch[CHANNEL_LAYOUT.ASPECT_3] = patch.aspectStretch
  }
  if ('pisanoAmp' in patch) ch[CHANNEL_LAYOUT.PISANO_0] = patch.pisanoAmp
  if ('chebAmp' in patch) ch[CHANNEL_LAYOUT.CHEB_T3] = patch.chebAmp
  if ('cassiniAmp' in patch) ch[CHANNEL_LAYOUT.CASSINI_0] = patch.cassiniAmp
  if ('fh16Coupling' in patch) ch[CHANNEL_LAYOUT.FH16_COUPLING] = patch.fh16Coupling
  return ch
}

function flattenAllWaveChannels(prevCh) {
  const ch = new Float64Array(prevCh)
  for (let i = CHANNEL_LAYOUT.ASPECT_0; i <= CHANNEL_LAYOUT.ASPECT_7; i++) ch[i] = 0
  for (let i = CHANNEL_LAYOUT.PISANO_0; i <= CHANNEL_LAYOUT.PISANO_3; i++) ch[i] = 0
  ch[CHANNEL_LAYOUT.CHEB_T3] = 0
  ch[CHANNEL_LAYOUT.CHEB_T5] = 0
  ch[CHANNEL_LAYOUT.LUCAS_DYADIC_AMP] = 0
  ch[CHANNEL_LAYOUT.LUCAS_DYADIC_PHASE] = 0
  for (let i = CHANNEL_LAYOUT.CASSINI_0; i <= CHANNEL_LAYOUT.CASSINI_4; i++) ch[i] = 0
  ch[CHANNEL_LAYOUT.FH16_COUPLING] = 0
  return ch
}

function formatHexPreview(bytes, maxBytes = 42) {
  if (!bytes || bytes.length === 0) return ''
  const shown = Math.min(bytes.length, maxBytes)
  const parts = []
  for (let i = 0; i < shown; i++) {
    parts.push(bytes[i].toString(16).padStart(2, '0').toUpperCase())
  }
  return parts.join(' ') + (bytes.length > shown ? ` … (+${bytes.length - shown}B)` : '')
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

function LossSparkline({ history }) {
  if (!history || history.length < 2) {
    return (
      <div className="ps-sparkline-box">
        <div style={{ fontSize: '10.5px', color: 'var(--ps-muted)', textAlign: 'center', padding: '16px 0' }}>
          Click Start Regression or Step +25 to plot 40D loss convergence
        </div>
      </div>
    )
  }

  const w = 280
  const h = 54
  const pad = 5
  const minVal = Math.min(...history)
  const maxVal = Math.max(...history)
  const span = Math.max(1e-6, maxVal - minVal)

  const pts = history.map((v, i) => {
    const x = pad + (i / Math.max(1, history.length - 1)) * (w - pad * 2)
    const y = pad + (1 - (v - minVal) / span) * (h - pad * 2)
    return [x, y]
  })

  const polyLine = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const areaPath = `M ${pts[0][0].toFixed(1)} ${h - pad} L ${pts
    .map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(' L ')} L ${pts[pts.length - 1][0].toFixed(1)} ${h - pad} Z`
  const lastPt = pts[pts.length - 1]

  return (
    <div className="ps-sparkline-box">
      <svg className="ps-sparkline-svg" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-label="Regression loss curve">
        <defs>
          <linearGradient id="psLossGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4cd4f5" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#4cd4f5" stopOpacity="0.0" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill="url(#psLossGrad)" />
        <polyline fill="none" stroke="#4cd4f5" strokeWidth="1.8" points={polyLine} />
        <circle cx={lastPt[0]} cy={lastPt[1]} r="2.8" fill="#f4c454" />
      </svg>
    </div>
  )
}

export default function App() {
  const canvasRef = useRef(null)
  const gpuRef = useRef(null)
  const dragRef = useRef({ active: false, lastX: 0, lastY: 0 })
  const snapshotPendingRef = useRef(false)
  const fileInputRef = useRef(null)

  // Authoritative 40D channel vector (preserves all 40 regressed / sculpted channels!)
  const [presetId, setPresetId] = useState('poly_golden_dodecahedron')
  const [channels40, setChannels40] = useState(() => createPresetChannels('poly_golden_dodecahedron'))

  // Viewport & rendering engine state
  const [renderEngine, setRenderEngine] = useState('sdf') // 'sdf' | 'mesh'
  const [showWireframe, setShowWireframe] = useState(false)
  const [sceneMode, setSceneMode] = useState('single') // 'single' | 'carousel' | 'solar'
  const [resolution, setResolution] = useState('480p')
  const [diaphanous, setDiaphanous] = useState(false)
  const [autoOrbit, setAutoOrbit] = useState(true)
  const [animateMorph, setAnimateMorph] = useState(false)
  const [animateH4, setAnimateH4] = useState(false)
  const [wireModeId, setWireModeId] = useState('fib16')
  const [activeTab, setActiveTab] = useState('shapes') // 'shapes' | 'regress' | 's3' | 'harmonics' | 'wire'
  const [isDragging, setIsDragging] = useState(false)
  const [backendStatus, setBackendStatus] = useState({ mode: 'init', message: null })
  const [liveFps, setLiveFps] = useState(0)
  const [copiedNotice, setCopiedNotice] = useState(false)

  // 40D S^3 Regression state
  const [targetId, setTargetId] = useState('voxel_heart_pod')
  const [activeTarget, setActiveTarget] = useState(() => createBuiltinRegressionTarget('voxel_heart_pod', 24))
  const [uploadError, setUploadError] = useState(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const [showTargetOverlay, setShowTargetOverlay] = useState(false)
  const [regOptions, setRegOptions] = useState({
    styleStrength: 0.22,
    allowMorph: false,
    allowH4: true,
    allowHarmonics: true,
  })
  const [isRegressing, setIsRegressing] = useState(false)
  const [regProgress, setRegProgress] = useState({
    iteration: 0,
    loss: null,
    surfaceRmse: null,
    iou: null,
    history: [],
  })
  const [archetypeRanking, setArchetypeRanking] = useState(null)

  // 40D Latent Morph Slots (Slot A <-> Slot B)
  const [slotA, setSlotA] = useState(() => ({
    label: 'Golden Dodecahedron',
    presetId: 'poly_golden_dodecahedron',
    channels40: createPresetChannels('poly_golden_dodecahedron'),
  }))
  const [slotB, setSlotB] = useState(() => ({
    label: 'Stella Octangula',
    presetId: 'poly_stella_octangula',
    channels40: createPresetChannels('poly_stella_octangula'),
  }))
  const [morphT, setMorphT] = useState(0)

  // Dual-Contouring Mesh Baker & Rigid-Body state
  const [bakeRes, setBakeRes] = useState(32)
  const [sharpQef, setSharpQef] = useState(true)
  const [bakedMesh, setBakedMesh] = useState(null)
  const [bakeStale, setBakeStale] = useState(true)

  const regressorRef = useRef(null)
  const isRegressingRef = useRef(false)
  const regUiCounterRef = useRef(0)
  const bakedMeshRef = useRef(null)
  const activeTargetRef = useRef(activeTarget)

  const camRef = useRef({
    yaw: 0.62,
    pitch: 0.42,
    dist: 3.65,
  })

  const params = useMemo(() => extractParamsFromChannels(presetId, channels40), [presetId, channels40])

  // Compute live 40D channels + real Pure-Gloat wire telemetry
  const wireReport = useMemo(() => {
    const rawCh = channels40
    const wireOpt = WIRE_MODE_OPTIONS.find((w) => w.id === wireModeId) || WIRE_MODE_OPTIONS[0]
    const fibBytes = encodeManifoldWireFrame(rawCh, WIRE_MODES.FIBONACCI_GLOAT16_DELTA)
    const gloat16Bytes = encodeManifoldWireFrame(rawCh, WIRE_MODES.RAW_GLOAT16)
    let activeBytes = fibBytes
    let effectiveCh = rawCh
    if (wireOpt.code !== null) {
      activeBytes = encodeManifoldWireFrame(rawCh, wireOpt.code)
      effectiveCh = decodeManifoldWireFrame(activeBytes).channels
    }
    const crc = crc16Ccitt(activeBytes.subarray(0, activeBytes.length - 2))
    const ratio = (160 / Math.max(1, activeBytes.length)).toFixed(2)
    return {
      rawCh,
      effectiveCh,
      activeBytes,
      fibLen: fibBytes.length,
      gloat16Len: gloat16Bytes.length,
      crcHex: `0x${crc.toString(16).padStart(4, '0').toUpperCase()}`,
      ratio,
      hexPreview: formatHexPreview(activeBytes, 44),
      wireLabel: wireOpt.label,
    }
  }, [channels40, wireModeId])

  // Live CPU Analytical Pullback Jacobian probe on the current specimen
  const probeReport = useMemo(() => {
    const ch = wireReport.effectiveCh
    const engine = new ManifoldTorusGeneralEngine(ch)
    const ro = [2.1, 1.4, 2.7]
    const aim = params.polyMode === POLYHEDRAL_MODES.POLYGONAL_TORUS ? [params.majorRadius, 0, 0] : [0, 0, 0]
    const rd = [aim[0] - ro[0], aim[1] - ro[1], aim[2] - ro[2]]
    const hit = engine.traceRay(ro, rd, ch, 96)
    if (!hit.hit || !hit.point) {
      return { hit: false }
    }
    const shell = evalShellFieldFk(hit.point[0], hit.point[1], hit.point[2], ch, 0)
    return {
      hit: true,
      point: hit.point.map((v) => v.toFixed(3)),
      normal: hit.normal.map((v) => v.toFixed(3)),
      residual: Math.abs(hit.value).toExponential(2),
      steps: hit.steps,
      qS3: shell.q.map((v) => v.toFixed(3)),
      lambda: shell.lambda.toFixed(3),
    }
  }, [wireReport.effectiveCh, params.polyMode, params.majorRadius])

  const liveRef = useRef({
    params,
    presetId,
    channels40,
    effectiveCh: wireReport.effectiveCh,
    renderEngine,
    showWireframe,
    showTargetOverlay,
    sceneMode,
    diaphanous,
    autoOrbit,
    animateMorph,
    animateH4,
    wireModeId,
    timeSec: 0,
  })

  // Sync React state into RAF ref
  useEffect(() => {
    liveRef.current.params = params
    liveRef.current.presetId = presetId
    liveRef.current.channels40 = channels40
    liveRef.current.effectiveCh = wireReport.effectiveCh
    liveRef.current.renderEngine = renderEngine
    liveRef.current.showWireframe = showWireframe
    liveRef.current.showTargetOverlay = showTargetOverlay
    liveRef.current.sceneMode = sceneMode
    liveRef.current.diaphanous = diaphanous
    liveRef.current.autoOrbit = autoOrbit
    liveRef.current.animateMorph = animateMorph
    liveRef.current.animateH4 = animateH4
    liveRef.current.wireModeId = wireModeId
  }, [
    params,
    presetId,
    channels40,
    wireReport.effectiveCh,
    renderEngine,
    showWireframe,
    showTargetOverlay,
    sceneMode,
    diaphanous,
    autoOrbit,
    animateMorph,
    animateH4,
    wireModeId,
  ])

  // Sync target point cloud to WebGPU whenever activeTarget changes
  useEffect(() => {
    activeTargetRef.current = activeTarget
    if (gpuRef.current && activeTarget?.surfacePoints) {
      gpuRef.current.uploadTargetPoints(activeTarget.surfacePoints)
    }
  }, [activeTarget])

  // Keep regressor options synchronized when paused or running
  useEffect(() => {
    if (regressorRef.current) {
      regressorRef.current.options.styleStrength = regOptions.styleStrength
      regressorRef.current.options.allowMorph = regOptions.allowMorph
      regressorRef.current.options.allowH4 = regOptions.allowH4
      regressorRef.current.options.allowHarmonics = regOptions.allowHarmonics
    }
  }, [regOptions])

  const stopRegression = useCallback((clearRegressor = false) => {
    isRegressingRef.current = false
    setIsRegressing(false)
    if (clearRegressor) {
      regressorRef.current = null
      setRegProgress({ iteration: 0, loss: null, surfaceRmse: null, iou: null, history: [] })
    }
  }, [])

  const bakeCurrentMesh = useCallback(
    (overrideCh = null, resOverride = null, qefOverride = null) => {
      const ch = overrideCh || liveRef.current.effectiveCh
      const gridRes = resOverride ?? bakeRes
      const useQef = qefOverride ?? sharpQef
      const baked = bakeManifoldTorusToMesh(ch, { gridRes, sharpQef: useQef })
      bakedMeshRef.current = baked
      setBakedMesh(baked)
      setBakeStale(false)
      if (gpuRef.current) {
        gpuRef.current.uploadBakedMesh(baked)
      }
      return baked
    },
    [bakeRes, sharpQef],
  )

  const switchRenderEngine = useCallback(
    (nextEngine) => {
      if (nextEngine === 'mesh') {
        stopRegression(false)
        setSceneMode('single')
        setRenderEngine('mesh')
        if (!bakedMeshRef.current || bakeStale) {
          bakeCurrentMesh()
        } else if (gpuRef.current) {
          gpuRef.current.uploadBakedMesh(bakedMeshRef.current)
        }
      } else {
        setRenderEngine('sdf')
      }
    },
    [bakeCurrentMesh, bakeStale, stopRegression],
  )

  const selectPreset = useCallback(
    (nextPresetId) => {
      stopRegression(true)
      const nextCh = createPresetChannels(nextPresetId)
      setPresetId(nextPresetId)
      setChannels40(nextCh)
      setBakeStale(true)
      if (renderEngine === 'mesh') {
        bakeCurrentMesh(nextCh)
      }
      if (sceneMode !== 'single') {
        setSceneMode('single')
        camRef.current.dist = 3.65
      }
    },
    [sceneMode, renderEngine, bakeCurrentMesh, stopRegression],
  )

  const changeSceneMode = useCallback((nextMode) => {
    setSceneMode(nextMode)
    if (nextMode !== 'single') {
      setRenderEngine('sdf')
    }
    if (nextMode === 'single') {
      camRef.current.dist = 3.65
      camRef.current.pitch = 0.42
    } else if (nextMode === 'carousel') {
      camRef.current.dist = 5.4
      camRef.current.pitch = 0.36
    } else {
      camRef.current.dist = 7.4
      camRef.current.pitch = 0.52
    }
  }, [])

  const resetCamera = useCallback(() => {
    camRef.current.yaw = 0.62
    camRef.current.pitch = sceneMode === 'solar' ? 0.52 : 0.42
    camRef.current.dist = sceneMode === 'solar' ? 7.4 : sceneMode === 'carousel' ? 5.4 : 3.65
  }, [sceneMode])

  const updateChannelsPatch = useCallback((patch) => {
    setChannels40((prev) => applyParamPatchToChannels(prev, patch))
    setBakeStale(true)
  }, [])

  const updateParam = useCallback(
    (key, value) => {
      updateChannelsPatch({ [key]: value })
    },
    [updateChannelsPatch],
  )

  // Regression controls
  const selectBuiltinTarget = useCallback(
    (id) => {
      stopRegression(true)
      setUploadError(null)
      setTargetId(id)
      const built = createBuiltinRegressionTarget(id, 24)
      setActiveTarget(built)
      setArchetypeRanking(null)
      setShowTargetOverlay(true)
    },
    [stopRegression],
  )

  const handleLoadTargetFile = useCallback(
    async (file) => {
      if (!file) return
      setUploadError(null)
      try {
        const text = await file.text()
        const lower = file.name.toLowerCase()
        let nextTarget = null
        if (lower.endsWith('.obj')) {
          const parsed = parseObjMesh(text, 0.96)
          nextTarget = buildRegressionTargetFromMesh(parsed, {
            name: file.name,
            surfaceCount: 192,
            volumeCount: 150,
          })
        } else if (lower.endsWith('.json')) {
          const parsed = JSON.parse(text)
          if (parsed && parsed.positions && parsed.indices) {
            nextTarget = buildRegressionTargetFromMesh(
              {
                positions: Float32Array.from(parsed.positions),
                indices: Uint32Array.from(parsed.indices),
              },
              { name: file.name, surfaceCount: 192, volumeCount: 150 },
            )
          } else {
            nextTarget = buildRegressionTargetFromVoxelMatrix(parsed, {
              name: file.name,
              surfaceCount: 192,
              volumeCount: 150,
            })
          }
        } else {
          throw new Error('Unsupported format. Drop a Wavefront .obj mesh or a 3D voxel .json file.')
        }
        stopRegression(true)
        setTargetId('custom')
        setActiveTarget(nextTarget)
        setArchetypeRanking(null)
        setShowTargetOverlay(true)
      } catch (err) {
        setUploadError(err?.message || 'Failed to parse uploaded 3D file.')
      }
    },
    [stopRegression],
  )

  const toggleLiveRegression = useCallback(() => {
    if (isRegressingRef.current) {
      isRegressingRef.current = false
      setIsRegressing(false)
      if (regressorRef.current) {
        const ch = regressorRef.current.getOutputChannels(false)
        setChannels40(ch)
        setBakeStale(true)
      }
      return
    }

    if (!activeTarget) return
    if (renderEngine !== 'sdf') setRenderEngine('sdf')
    if (sceneMode !== 'single') setSceneMode('single')
    setShowTargetOverlay(true)

    if (!regressorRef.current || regressorRef.current.iteration >= MAX_REGRESSION_ITERS) {
      regressorRef.current = new ManifoldTorusS3Regressor(activeTarget, channels40, regOptions)
      regUiCounterRef.current = 0
      const initMetrics = regressorRef.current.evaluateMetrics()
      setRegProgress({
        iteration: 0,
        loss: initMetrics.loss,
        surfaceRmse: initMetrics.surfaceRmse,
        iou: initMetrics.iou,
        history: [initMetrics.loss],
      })
    }
    isRegressingRef.current = true
    setIsRegressing(true)
  }, [activeTarget, channels40, regOptions, renderEngine, sceneMode])

  const runBatchRegressionSteps = useCallback(
    (steps = 25) => {
      if (!activeTarget) return
      isRegressingRef.current = false
      setIsRegressing(false)
      if (sceneMode !== 'single') setSceneMode('single')
      setShowTargetOverlay(true)

      if (!regressorRef.current) {
        regressorRef.current = new ManifoldTorusS3Regressor(activeTarget, channels40, regOptions)
      }
      const res = regressorRef.current.run(steps)
      const outCh = regressorRef.current.getOutputChannels(true)
      setChannels40(outCh)
      setBakeStale(true)
      setRegProgress({
        iteration: res.iteration,
        loss: res.loss,
        surfaceRmse: res.surfaceRmse,
        iou: res.iou,
        history: regressorRef.current.history.map((h) => h.loss),
      })
      if (renderEngine === 'mesh') {
        bakeCurrentMesh(outCh)
      }
    },
    [activeTarget, channels40, regOptions, renderEngine, sceneMode, bakeCurrentMesh],
  )

  const runAutoPickArchetype = useCallback(() => {
    if (!activeTarget) return
    stopRegression(true)
    setShowTargetOverlay(true)
    const ranked = rankBestPolyhedralArchetypes(activeTarget, {
      probeSteps: 10,
      ...regOptions,
    })
    setArchetypeRanking(ranked.slice(0, 4))
    if (ranked.length > 0) {
      const winner = ranked[0]
      setPresetId(winner.presetId)
      setChannels40(winner.channels)
      setBakeStale(true)
      setRegProgress({
        iteration: 10,
        loss: winner.loss,
        surfaceRmse: winner.surfaceRmse,
        iou: winner.iou,
        history: [winner.loss],
      })
      if (renderEngine === 'mesh') {
        bakeCurrentMesh(winner.channels)
      }
    }
  }, [activeTarget, regOptions, renderEngine, bakeCurrentMesh, stopRegression])

  const applyRankedArchetype = useCallback(
    (entry) => {
      stopRegression(true)
      setPresetId(entry.presetId)
      setChannels40(new Float64Array(entry.channels))
      setBakeStale(true)
      setRegProgress({
        iteration: 10,
        loss: entry.loss,
        surfaceRmse: entry.surfaceRmse,
        iou: entry.iou,
        history: [entry.loss],
      })
      if (renderEngine === 'mesh') {
        bakeCurrentMesh(entry.channels)
      }
    },
    [renderEngine, bakeCurrentMesh, stopRegression],
  )

  const handleMorphSlider = useCallback(
    (nextT) => {
      stopRegression(true)
      setMorphT(nextT)
      const blended = interpolateManifoldChannels40(slotA.channels40, slotB.channels40, nextT)
      setPresetId(nextT < 0.5 ? slotA.presetId : slotB.presetId)
      setChannels40(blended)
      setBakeStale(true)
    },
    [slotA, slotB, stopRegression],
  )

  const handleDownloadGlb = useCallback(() => {
    const mesh = !bakedMesh || bakeStale ? bakeCurrentMesh() : bakedMesh
    const glbBytes = exportMeshToGlb(mesh, { name: `numerak_${presetId}` })
    triggerBlobDownload(new Blob([glbBytes], { type: 'model/gltf-binary' }), `numerak_${presetId}.glb`)
  }, [bakedMesh, bakeStale, bakeCurrentMesh, presetId])

  const handleDownloadObj = useCallback(() => {
    const mesh = !bakedMesh || bakeStale ? bakeCurrentMesh() : bakedMesh
    const objText = exportMeshToObj(mesh, { name: `numerak_${presetId}` })
    triggerBlobDownload(new Blob([objText], { type: 'text/plain;charset=utf-8' }), `numerak_${presetId}.obj`)
  }, [bakedMesh, bakeStale, bakeCurrentMesh, presetId])

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = e.target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.code === 'Space') {
        e.preventDefault()
        setAutoOrbit((v) => !v)
      } else if (e.key === 'd' || e.key === 'D') {
        setDiaphanous((v) => !v)
      } else if (e.key === 'r' || e.key === 'R') {
        resetCamera()
      } else if (e.key === 'm' || e.key === 'M') {
        switchRenderEngine(renderEngine === 'sdf' ? 'mesh' : 'sdf')
      } else if (e.key === 'w' || e.key === 'W') {
        setShowWireframe((v) => !v)
      } else if (FLAT_KEY_TO_PRESET[e.key]) {
        selectPreset(FLAT_KEY_TO_PRESET[e.key])
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectPreset, resetCamera, switchRenderEngine, renderEngine])

  // Build scene instances for single / 5-carousel / 12-solar gallery
  const buildFrameInstances = useCallback((s, tSec) => {
    let primaryCh = s.effectiveCh
    if (s.animateMorph || s.animateH4) {
      const animRaw = new Float64Array(s.channels40)
      if (s.animateMorph && s.params.isPolyhedral) {
        animRaw[CHANNEL_LAYOUT.PINCH_AMP] = 0.5 + 0.495 * Math.sin(tSec * 1.15)
      }
      if (s.animateH4) {
        animRaw[CHANNEL_LAYOUT.ALPHA4] = 0.32 * Math.sin(tSec * 0.75)
        animRaw[CHANNEL_LAYOUT.GAMMA4] = 0.28 * Math.cos(tSec * 0.62)
      }
      const wireOpt = WIRE_MODE_OPTIONS.find((w) => w.id === s.wireModeId)
      primaryCh =
        wireOpt && wireOpt.code !== null
          ? decodeManifoldWireFrame(encodeManifoldWireFrame(animRaw, wireOpt.code)).channels
          : animRaw
    }

    if (s.sceneMode === 'single') {
      return [{ pos: [0, 0, 0], scale: 1.0, boundRadius: 2.15, channels: primaryCh }]
    }

    if (s.sceneMode === 'carousel') {
      const squad = [
        'poly_golden_dodecahedron',
        'poly_kelvin_cell',
        'poly_stella_octangula',
        'poly_star_pentagram_prism',
        'poly_hex_torus',
      ]
      return squad.map((pid, idx) => {
        const ang = (idx / squad.length) * Math.PI * 2 + tSec * 0.28
        const ch = createPresetChannels(pid)
        if (s.diaphanous) {
          ch[CHANNEL_LAYOUT.SHELL_COUNT] = 3.0
          ch[CHANNEL_LAYOUT.SHELL_SPACING] = pid === 'poly_hex_torus' ? 0.08 : 0.12
        }
        if (s.animateMorph) {
          ch[CHANNEL_LAYOUT.PINCH_AMP] = 0.5 + 0.495 * Math.sin(tSec * 1.15 + idx * 0.9)
        }
        if (s.animateH4) {
          ch[CHANNEL_LAYOUT.ALPHA4] = 0.22 * Math.sin(tSec * 0.7 + idx)
          ch[CHANNEL_LAYOUT.GAMMA4] = 0.18 * Math.cos(tSec * 0.6 + idx)
        }
        return {
          pos: [Math.cos(ang) * 1.85, Math.sin(tSec * 0.9 + idx * 1.2) * 0.22, Math.sin(ang) * 1.85],
          scale: 0.54,
          boundRadius: 2.0,
          channels: ch,
        }
      })
    }

    return POLYHEDRAL_PRESET_NAMES.map((pid, idx) => {
      const r = 0.95 + 0.85 * Math.sqrt(idx + 0.5)
      const ang = idx * GOLDEN_ANGLE + tSec * 0.14
      const ch = createPresetChannels(pid)
      if (s.diaphanous) {
        ch[CHANNEL_LAYOUT.SHELL_COUNT] = 2.0
        ch[CHANNEL_LAYOUT.SHELL_SPACING] = 0.10
      }
      if (s.animateMorph) {
        ch[CHANNEL_LAYOUT.PINCH_AMP] = 0.5 + 0.495 * Math.sin(tSec * 1.1 + idx * 0.55)
      }
      if (s.animateH4) {
        ch[CHANNEL_LAYOUT.ALPHA4] = 0.20 * Math.sin(tSec * 0.65 + idx * 0.6)
        ch[CHANNEL_LAYOUT.GAMMA4] = 0.16 * Math.cos(tSec * 0.55 + idx * 0.6)
      }
      return {
        pos: [Math.cos(ang) * r, ((idx % 3) - 1) * 0.45, Math.sin(ang) * r],
        scale: 0.44,
        boundRadius: 2.0,
        channels: ch,
      }
    })
  }, [])

  // Main WebGPU lifecycle + animation loop + live streaming regression
  useEffect(() => {
    let cancelled = false
    let rafId = 0
    const { width, height } = RESOLUTIONS[resolution] || RESOLUTIONS['480p']

    async function boot() {
      const canvas = canvasRef.current
      if (!canvas) return
      let gpu = null
      try {
        gpu = await createWebGpuPolyhedraContext(canvas, width, height, 16)
        if (cancelled) {
          gpu.dispose()
          return
        }
        gpuRef.current = gpu
        if (bakedMeshRef.current) {
          gpu.uploadBakedMesh(bakedMeshRef.current)
        }
        if (activeTargetRef.current?.surfacePoints) {
          gpu.uploadTargetPoints(activeTargetRef.current.surfacePoints)
        }
        setBackendStatus({ mode: 'webgpu', message: null })
      } catch (err) {
        if (cancelled) return
        gpuRef.current = null
        setBackendStatus({
          mode: 'cpu',
          message: `${err?.message || 'WebGPU unavailable'} — running live CPU S³ raymarch preview.`,
        })
      }

      let frames = 0
      let lastFpsStamp = performance.now()
      let lastStamp = performance.now()
      let lastCpuDraw = 0

      const tick = (now) => {
        if (cancelled) return
        const dt = Math.min(0.05, (now - lastStamp) / 1000)
        lastStamp = now
        const s = liveRef.current
        s.timeSec += dt

        // Live streaming 40D S^3 regression (2 Adam iterations per animation frame)
        if (isRegressingRef.current && regressorRef.current) {
          let snap = null
          for (let k = 0; k < 2; k++) {
            if (regressorRef.current.iteration >= MAX_REGRESSION_ITERS) break
            snap = regressorRef.current.step()
          }
          if (snap) {
            const finished = regressorRef.current.iteration >= MAX_REGRESSION_ITERS
            const outCh = regressorRef.current.getOutputChannels(finished)
            s.channels40 = outCh
            const wireOpt = WIRE_MODE_OPTIONS.find((w) => w.id === s.wireModeId)
            s.effectiveCh =
              wireOpt && wireOpt.code !== null
                ? decodeManifoldWireFrame(encodeManifoldWireFrame(outCh, wireOpt.code)).channels
                : outCh

            regUiCounterRef.current++
            if (finished || regUiCounterRef.current % 3 === 0) {
              setChannels40(new Float64Array(outCh))
              setRegProgress({
                iteration: snap.iteration,
                loss: snap.loss,
                surfaceRmse: snap.surfaceRmse,
                iou: snap.iou,
                history: regressorRef.current.history.map((h) => h.loss),
              })
              if (finished) {
                isRegressingRef.current = false
                setIsRegressing(false)
                setBakeStale(true)
              }
            }
          }
        }

        if (s.autoOrbit && !dragRef.current.active) {
          camRef.current.yaw += dt * (s.sceneMode === 'single' ? 0.42 : 0.24)
        }

        const camBasis = buildCameraBasis(
          camRef.current.yaw,
          camRef.current.pitch,
          camRef.current.dist,
          [0, 0, 0],
          42,
        )

        if (gpuRef.current) {
          const showOverlay = s.showTargetOverlay && s.sceneMode === 'single'
          if (s.renderEngine === 'mesh' && bakedMeshRef.current) {
            gpuRef.current.renderBakedMeshFrame({
              cameraBasis: camBasis,
              albedo: s.params.albedo,
              showWireframe: s.showWireframe,
              showTargetOverlay: showOverlay,
            })
          } else {
            const instances = buildFrameInstances(s, s.timeSec)
            gpuRef.current.renderFrame({
              cameraBasis: camBasis,
              instances,
              diaphanousMode: s.diaphanous ? 1 : 0,
              timeSec: s.timeSec,
              showTargetOverlay: showOverlay,
            })
          }

          if (snapshotPendingRef.current && canvasRef.current) {
            snapshotPendingRef.current = false
            try {
              const url = canvasRef.current.toDataURL('image/png')
              const a = document.createElement('a')
              a.href = url
              a.download = `numerak_${s.sceneMode === 'single' ? s.presetId : s.sceneMode}.png`
              a.click()
            } catch {
              // ignore snapshot errors on restricted canvases
            }
          }
        } else if (canvasRef.current && now - lastCpuDraw > 90) {
          lastCpuDraw = now
          const instances = buildFrameInstances(s, s.timeSec)
          renderCpuFallbackFrame(canvasRef.current, camBasis, instances[0].channels)
        }

        frames++
        if (now - lastFpsStamp >= 450) {
          setLiveFps(Math.round((frames * 1000) / (now - lastFpsStamp)))
          frames = 0
          lastFpsStamp = now
        }
        rafId = requestAnimationFrame(tick)
      }

      rafId = requestAnimationFrame(tick)
    }

    boot()

    return () => {
      cancelled = true
      if (rafId) cancelAnimationFrame(rafId)
      if (gpuRef.current) {
        gpuRef.current.dispose()
        gpuRef.current = null
      }
    }
  }, [resolution, buildFrameInstances])

  // Pointer orbit & wheel zoom handlers
  const handlePointerDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY }
    setIsDragging(true)
  }

  const handlePointerMove = (e) => {
    if (!dragRef.current.active) return
    const dx = e.clientX - dragRef.current.lastX
    const dy = e.clientY - dragRef.current.lastY
    dragRef.current.lastX = e.clientX
    dragRef.current.lastY = e.clientY
    camRef.current.yaw -= dx * 0.0085
    camRef.current.pitch = Math.max(-1.42, Math.min(1.42, camRef.current.pitch + dy * 0.0075))
  }

  const handlePointerUp = () => {
    dragRef.current.active = false
    setIsDragging(false)
  }

  const handleWheel = (e) => {
    e.preventDefault()
    const next = camRef.current.dist * Math.exp(e.deltaY * 0.0012)
    camRef.current.dist = Math.max(1.85, Math.min(12.5, next))
  }

  const triggerSnapshot = () => {
    if (gpuRef.current) {
      snapshotPendingRef.current = true
    } else if (canvasRef.current) {
      const url = canvasRef.current.toDataURL('image/png')
      const a = document.createElement('a')
      a.href = url
      a.download = `numerak_${presetId}.png`
      a.click()
    }
  }

  const copyChannelsJson = async () => {
    try {
      const payload = {
        preset: presetId,
        polyMode: params.polyMode,
        wireMode: wireModeId,
        wireBytes: wireReport.activeBytes.length,
        crc16: wireReport.crcHex,
        channels40: Array.from(wireReport.effectiveCh).map((v) => Number(v.toFixed(6))),
      }
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2))
      setCopiedNotice(true)
      setTimeout(() => setCopiedNotice(false), 1600)
    } catch {
      // clipboard unavailable
    }
  }

  const activePresetMeta = PRESET_META_MAP[presetId] || { label: presetId, sub: '40D S³ manifold' }

  const isPrismMode =
    params.polyMode === POLYHEDRAL_MODES.NGON_PRISM ||
    params.polyMode === POLYHEDRAL_MODES.STAR_POLYGON_PRISM
  const isPolyTorusMode = params.polyMode === POLYHEDRAL_MODES.POLYGONAL_TORUS

  return (
    <div className="poly-studio">
      {/* Top Studio Header */}
      <header className="ps-topbar">
        <div className="ps-title-group">
          <div className="ps-brand-mark">S³</div>
          <div>
            <h1 className="ps-title">S³ Polyhedral Manifold Studio</h1>
            <p className="ps-subtitle">
              40D S³ Polyhedra &amp; Mesh Regression · Dual-Contouring .GLB/.OBJ Baker · Hardware WebGPU Raster + 84B Wire
            </p>
          </div>
        </div>

        <div className="ps-toolbar">
          <div className="ps-segmented" role="group" aria-label="Render Mode">
            <button
              type="button"
              className="ps-seg-btn"
              aria-pressed={renderEngine === 'sdf'}
              onClick={() => switchRenderEngine('sdf')}
            >
              SDF Raymarch
            </button>
            <button
              type="button"
              className="ps-seg-btn"
              aria-pressed={renderEngine === 'mesh'}
              onClick={() => switchRenderEngine('mesh')}
            >
              Baked Mesh (Fast)
            </button>
          </div>

          {renderEngine === 'mesh' && (
            <button
              type="button"
              className={`ps-action-btn ${showWireframe ? 'is-on' : ''}`}
              onClick={() => setShowWireframe((v) => !v)}
            >
              {showWireframe ? 'Wire: ON' : 'Wire: OFF'}
            </button>
          )}

          <div className="ps-segmented" role="group" aria-label="Scene Layout">
            {[
              { id: 'single', label: 'Single' },
              { id: 'carousel', label: '5-Orbit' },
              { id: 'solar', label: '12-Gallery' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                className="ps-seg-btn"
                aria-pressed={sceneMode === m.id}
                onClick={() => changeSceneMode(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="ps-segmented" role="group" aria-label="Resolution">
            {Object.entries(RESOLUTIONS).map(([k, info]) => (
              <button
                key={k}
                type="button"
                className="ps-seg-btn"
                aria-pressed={resolution === k}
                onClick={() => setResolution(k)}
              >
                {info.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className={`ps-action-btn ${diaphanous ? 'is-on' : ''}`}
            onClick={() => {
              setDiaphanous((prev) => {
                const next = !prev
                if (next && params.shellCount < 2) {
                  updateChannelsPatch({ shellCount: 3, shellSpacing: params.polyMode === 12 ? 0.08 : 0.13 })
                }
                return next
              })
            }}
          >
            {diaphanous ? 'Diaphanous: ON' : 'Diaphanous: OFF'}
          </button>

          <button
            type="button"
            className={`ps-action-btn ${autoOrbit ? 'is-on' : ''}`}
            onClick={() => setAutoOrbit((v) => !v)}
          >
            {autoOrbit ? 'Orbiting' : 'Paused'}
          </button>

          <button type="button" className="ps-action-btn" onClick={triggerSnapshot}>
            PNG
          </button>
        </div>
      </header>

      {backendStatus.message && (
        <div className="ps-banner" role="status">
          {backendStatus.message}
        </div>
      )}

      {/* Main Split Stage + Control Rail */}
      <div className="ps-workspace">
        <div className="ps-stage-col">
          <div className="ps-canvas-wrap" onWheel={handleWheel} onDoubleClick={resetCamera}>
            <canvas
              ref={canvasRef}
              className={`ps-canvas ${isDragging ? 'dragging' : ''}`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            />

            <div className="ps-hud-top">
              <div className="ps-hud-pills">
                <span className={`ps-pill ${backendStatus.mode === 'webgpu' ? 'emerald' : 'gold'}`}>
                  <span className="ps-dot" />
                  {backendStatus.mode === 'webgpu'
                    ? renderEngine === 'mesh'
                      ? 'WebGPU Fast Raster'
                      : 'WebGPU SDF Compute'
                    : 'CPU Fallback'}
                </span>
                <span className="ps-pill gold">
                  {sceneMode === 'single'
                    ? activePresetMeta.label
                    : sceneMode === 'carousel'
                      ? '5-Polyhedra Orbital Carousel'
                      : '12-Polyhedra Fibonacci Gallery'}
                </span>
                {renderEngine === 'mesh' && bakedMesh && (
                  <span className="ps-pill cyan">
                    {bakedMesh.triangleCount.toLocaleString()} tris ·{' '}
                    {bakedMesh.watertight?.isWatertight ? 'Watertight' : 'Open'}
                  </span>
                )}
                {renderEngine === 'sdf' && sceneMode === 'single' && params.isPolyhedral && (
                  <span className="ps-pill cyan">
                    mode={params.polyMode} · κ={Math.round(params.sharpness)}
                  </span>
                )}
                {isRegressing && regProgress.iou !== null && (
                  <span className="ps-pill emerald">
                    Fit #{regProgress.iteration} · IoU {(regProgress.iou * 100).toFixed(0)}%
                  </span>
                )}
              </div>

              <div className="ps-hud-pills">
                <span className="ps-pill">{liveFps} FPS</span>
                <span className="ps-pill cyan">
                  {wireReport.activeBytes.length}B · {wireReport.crcHex}
                </span>
              </div>
            </div>

            <div className="ps-hud-bottom">
              <div className="ps-hint">
                Drag orbit · Scroll zoom · M toggles SDF/Mesh · W wireframe · 1–9,0,-,= polyhedra · Space pauses
              </div>
            </div>
          </div>

          {/* Live Scientific Telemetry Bar */}
          <div className="ps-telemetry-strip">
            <div className="ps-stat">
              <div className="ps-stat-label">Pure-Gloat Wire</div>
              <div className="ps-stat-val">
                {wireReport.activeBytes.length}B ({wireReport.ratio}× vs 160B f32)
              </div>
            </div>
            <div className="ps-stat">
              <div className="ps-stat-label">
                {renderEngine === 'mesh' && bakedMesh ? 'Baked Rigid-Body Mesh' : 'Halley Surface Hit'}
              </div>
              <div className="ps-stat-val">
                {renderEngine === 'mesh' && bakedMesh
                  ? `${bakedMesh.triangleCount.toLocaleString()} tris · V=${bakedMesh.rigidBody.volume.toFixed(2)}`
                  : probeReport.hit
                    ? `|F|=${probeReport.residual} (${probeReport.steps} steps)`
                    : 'Off-center ray'}
              </div>
            </div>
            <div className="ps-stat">
              <div className="ps-stat-label">
                {regProgress.iou !== null ? '40D Regression Fit' : 'Analytical Normal n̂'}
              </div>
              <div className="ps-stat-val">
                {regProgress.iou !== null
                  ? `IoU ${(regProgress.iou * 100).toFixed(1)}% · RMSE ${regProgress.surfaceRmse.toFixed(3)}`
                  : probeReport.hit
                    ? `(${probeReport.normal.join(', ')})`
                    : '—'}
              </div>
            </div>
            <div className="ps-stat">
              <div className="ps-stat-label">S³ Pullback q (λ={probeReport.hit ? probeReport.lambda : '—'})</div>
              <div className="ps-stat-val">
                {probeReport.hit ? `(${probeReport.qS3.slice(0, 3).join(', ')})` : '—'}
              </div>
            </div>
          </div>
        </div>

        {/* Docked Control Rail */}
        <aside className="ps-rail" aria-label="Manifold Controls">
          <div className="ps-tabs" role="tablist">
            {[
              { id: 'shapes', label: 'Shapes' },
              { id: 'regress', label: 'Regress' },
              { id: 's3', label: 'S³' },
              { id: 'harmonics', label: '40D' },
              { id: 'wire', label: 'Asset' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                className="ps-tab"
                aria-selected={activeTab === t.id}
                onClick={() => {
                  setActiveTab(t.id)
                  if (t.id === 'regress') setShowTargetOverlay(true)
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="ps-rail-body">
            {activeTab === 'shapes' && (
              <>
                <section className="ps-section">
                  <h2 className="ps-section-title">
                    Torus ↔ Polyhedron Homotopy
                    <span className="ps-section-tag">S³ Blend</span>
                  </h2>

                  {params.isPolyhedral && (
                    <>
                      <div className="ps-control">
                        <div className="ps-control-head">
                          <span className="ps-control-label">Polyhedral Morph (Torus → Polyhedron)</span>
                          <span className="ps-control-val">{(params.blend * 100).toFixed(0)}%</span>
                        </div>
                        <input
                          type="range"
                          className="ps-range"
                          min="0.001"
                          max="1"
                          step="0.005"
                          value={params.blend}
                          onChange={(e) => updateParam('blend', parseFloat(e.target.value))}
                        />
                      </div>

                      <div className="ps-toggle-row">
                        <span>Animate Torus ↔ Polyhedron Morph</span>
                        <button
                          type="button"
                          className="ps-switch"
                          aria-pressed={animateMorph}
                          onClick={() => setAnimateMorph((v) => !v)}
                        >
                          {animateMorph ? 'LIVE' : 'OFF'}
                        </button>
                      </div>

                      <div className="ps-control">
                        <div className="ps-control-head">
                          <span className="ps-control-label">Dihedral Edge Sharpness κ</span>
                          <span className="ps-control-val">{params.sharpness.toFixed(0)}</span>
                        </div>
                        <input
                          type="range"
                          className="ps-range"
                          min="4"
                          max="96"
                          step="1"
                          value={params.sharpness}
                          onChange={(e) => updateParam('sharpness', parseFloat(e.target.value))}
                        />
                      </div>
                    </>
                  )}

                  <div className="ps-control">
                    <div className="ps-control-head">
                      <span className="ps-control-label">Inradius / Tube Radius b₀</span>
                      <span className="ps-control-val">{params.radius.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      className="ps-range"
                      min="0.18"
                      max="1.05"
                      step="0.01"
                      value={params.radius}
                      onChange={(e) => updateParam('radius', parseFloat(e.target.value))}
                    />
                  </div>

                  {(isPrismMode || isPolyTorusMode) && (
                    <>
                      <div className="ps-control">
                        <div className="ps-control-head">
                          <span className="ps-control-label">
                            {isPolyTorusMode ? 'Toroidal Ring Sides N' : 'Polygon Sides / Star Tips N'}
                          </span>
                          <span className="ps-control-val">{params.sides}-gon</span>
                        </div>
                        <input
                          type="range"
                          className="ps-range"
                          min="3"
                          max={params.polyMode === POLYHEDRAL_MODES.STAR_POLYGON_PRISM ? 10 : 12}
                          step="1"
                          value={params.sides}
                          onChange={(e) => updateParam('sides', parseInt(e.target.value, 10))}
                        />
                      </div>

                      {isPolyTorusMode ? (
                        <>
                          <div className="ps-control">
                            <div className="ps-control-head">
                              <span className="ps-control-label">Poloidal Tube Section M</span>
                              <span className="ps-control-val">{params.tubeSides}-gon</span>
                            </div>
                            <input
                              type="range"
                              className="ps-range"
                              min="3"
                              max="8"
                              step="1"
                              value={params.tubeSides}
                              onChange={(e) => updateParam('tubeSides', parseInt(e.target.value, 10))}
                            />
                          </div>
                          <div className="ps-control">
                            <div className="ps-control-head">
                              <span className="ps-control-label">Major Ring Radius R</span>
                              <span className="ps-control-val">{params.majorRadius.toFixed(2)}</span>
                            </div>
                            <input
                              type="range"
                              className="ps-range"
                              min="0.45"
                              max="1.30"
                              step="0.01"
                              value={params.majorRadius}
                              onChange={(e) => updateParam('majorRadius', parseFloat(e.target.value))}
                            />
                          </div>
                          <div className="ps-control">
                            <div className="ps-control-head">
                              <span className="ps-control-label">Seamless Möbius Twist (k/M turns)</span>
                              <span className="ps-control-val">{Math.round(params.twist)}</span>
                            </div>
                            <input
                              type="range"
                              className="ps-range"
                              min="-3"
                              max="3"
                              step="1"
                              value={Math.round(params.twist)}
                              onChange={(e) => updateParam('twist', parseInt(e.target.value, 10))}
                            />
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="ps-control">
                            <div className="ps-control-head">
                              <span className="ps-control-label">Extrusion Aspect Height</span>
                              <span className="ps-control-val">{params.aspectHeight.toFixed(2)}</span>
                            </div>
                            <input
                              type="range"
                              className="ps-range"
                              min="0.25"
                              max="1.80"
                              step="0.02"
                              value={params.aspectHeight}
                              onChange={(e) => updateParam('aspectHeight', parseFloat(e.target.value))}
                            />
                          </div>
                          <div className="ps-control">
                            <div className="ps-control-head">
                              <span className="ps-control-label">Helical Prism Twist ω</span>
                              <span className="ps-control-val">{params.twist.toFixed(2)}</span>
                            </div>
                            <input
                              type="range"
                              className="ps-range"
                              min="-2.0"
                              max="2.0"
                              step="0.05"
                              value={params.twist}
                              onChange={(e) => updateParam('twist', parseFloat(e.target.value))}
                            />
                          </div>
                        </>
                      )}
                    </>
                  )}
                </section>

                <section className="ps-section">
                  <h2 className="ps-section-title">
                    Native S³ Geometry Families
                    <span className="ps-section-tag">12 Polyhedra + 4 Tori</span>
                  </h2>
                  {PRESET_CATALOG.map((group) => (
                    <React.Fragment key={group.family}>
                      <div className="ps-family-label">{group.family}</div>
                      <div className="ps-preset-grid">
                        {group.items.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            className={`ps-preset-btn ${presetId === item.id ? 'selected' : ''}`}
                            onClick={() => selectPreset(item.id)}
                          >
                            <span className="ps-swatch-mini" style={{ background: item.color }} />
                            <span className="ps-preset-meta">
                              <span className="ps-preset-name">{item.label}</span>
                              <span className="ps-preset-sub">{item.sub}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </React.Fragment>
                  ))}
                </section>
              </>
            )}

            {activeTab === 'regress' && (
              <>
                <section className="ps-section">
                  <h2 className="ps-section-title">
                    3D Mesh / Voxel Matrix Target
                    <span className="ps-section-tag">40D Style-Preserving Fit</span>
                  </h2>

                  <div className="ps-preset-grid">
                    {BUILTIN_REGRESSION_TARGETS.map((tgt) => (
                      <button
                        key={tgt.id}
                        type="button"
                        className={`ps-preset-btn ${targetId === tgt.id ? 'selected' : ''}`}
                        onClick={() => selectBuiltinTarget(tgt.id)}
                        title={tgt.description}
                      >
                        <span className="ps-preset-meta">
                          <span className="ps-preset-name">{tgt.label.replace(' (Voxel 24³)', '')}</span>
                          <span className="ps-preset-sub">24³ Voxel SDF</span>
                        </span>
                      </button>
                    ))}
                  </div>

                  <div
                    className={`ps-dropzone ${isDragOver ? 'is-dragover' : ''}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => fileInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click()
                    }}
                    onDragOver={(e) => {
                      e.preventDefault()
                      setIsDragOver(true)
                    }}
                    onDragLeave={() => setIsDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault()
                      setIsDragOver(false)
                      const f = e.dataTransfer?.files?.[0]
                      if (f) handleLoadTargetFile(f)
                    }}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".obj,.json"
                      style={{ display: 'none' }}
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) handleLoadTargetFile(f)
                        e.target.value = ''
                      }}
                    />
                    <strong style={{ color: 'var(--ps-cyan)' }}>Drop .OBJ Mesh or 3D Voxel .JSON</strong>
                    <div style={{ marginTop: '3px' }}>
                      Active: {activeTarget?.name} ({activeTarget?.surfacePoints?.length || 0} surf pts)
                    </div>
                  </div>

                  {uploadError && <div className="ps-error-inline">{uploadError}</div>}

                  <div className="ps-toggle-row">
                    <span>Show Cyan Target Silhouette Points</span>
                    <button
                      type="button"
                      className="ps-switch"
                      aria-pressed={showTargetOverlay}
                      onClick={() => setShowTargetOverlay((v) => !v)}
                    >
                      {showTargetOverlay ? 'ON' : 'OFF'}
                    </button>
                  </div>
                </section>

                <section className="ps-section">
                  <h2 className="ps-section-title">
                    Live 40D S³ Optimizer
                    <span className="ps-section-tag">Analytical ∇ + Adam</span>
                  </h2>

                  <div className="ps-control">
                    <div className="ps-control-head">
                      <span className="ps-control-label">Style Preservation Prior</span>
                      <span className="ps-control-val">{(regOptions.styleStrength * 100).toFixed(0)}%</span>
                    </div>
                    <input
                      type="range"
                      className="ps-range"
                      min="0"
                      max="1"
                      step="0.02"
                      value={regOptions.styleStrength}
                      onChange={(e) =>
                        setRegOptions((o) => ({ ...o, styleStrength: parseFloat(e.target.value) }))
                      }
                    />
                  </div>

                  <div className="ps-toggle-row">
                    <span>Optimize 40D Aspects &amp; Harmonics</span>
                    <button
                      type="button"
                      className="ps-switch"
                      aria-pressed={regOptions.allowHarmonics}
                      onClick={() => setRegOptions((o) => ({ ...o, allowHarmonics: !o.allowHarmonics }))}
                    >
                      {regOptions.allowHarmonics ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="ps-toggle-row">
                    <span>Allow 4D Hurwitz H₄ Conformal Warp</span>
                    <button
                      type="button"
                      className="ps-switch"
                      aria-pressed={regOptions.allowH4}
                      onClick={() => setRegOptions((o) => ({ ...o, allowH4: !o.allowH4 }))}
                    >
                      {regOptions.allowH4 ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="ps-toggle-row">
                    <span>Allow Torus ↔ Polyhedron Blend</span>
                    <button
                      type="button"
                      className="ps-switch"
                      aria-pressed={regOptions.allowMorph}
                      onClick={() => setRegOptions((o) => ({ ...o, allowMorph: !o.allowMorph }))}
                    >
                      {regOptions.allowMorph ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="ps-btn-row">
                    <button
                      type="button"
                      className={`ps-primary-btn ${isRegressing ? 'is-running' : ''}`}
                      onClick={toggleLiveRegression}
                    >
                      {isRegressing ? `Pause (#${regProgress.iteration})` : 'Start Live Fit'}
                    </button>
                    <button
                      type="button"
                      className="ps-action-btn"
                      onClick={() => runBatchRegressionSteps(25)}
                    >
                      Step +25
                    </button>
                  </div>

                  <div className="ps-btn-row">
                    <button type="button" className="ps-action-btn" onClick={runAutoPickArchetype}>
                      Auto-Pick Best Archetype (12×)
                    </button>
                    <button
                      type="button"
                      className="ps-action-btn"
                      style={{ flex: '0 0 auto' }}
                      onClick={() => selectPreset(presetId)}
                    >
                      Reset
                    </button>
                  </div>

                  <LossSparkline history={regProgress.history} />

                  <div className="ps-probe-grid">
                    <div className="ps-probe-cell">
                      <div className="ps-probe-k">Iter / Loss</div>
                      <div className="ps-probe-v">
                        #{regProgress.iteration} ·{' '}
                        {regProgress.loss !== null ? regProgress.loss.toFixed(4) : '—'}
                      </div>
                    </div>
                    <div className="ps-probe-cell">
                      <div className="ps-probe-k">IoU / Surf RMSE</div>
                      <div className="ps-probe-v">
                        {regProgress.iou !== null
                          ? `${(regProgress.iou * 100).toFixed(1)}% · ${regProgress.surfaceRmse.toFixed(3)}`
                          : '—'}
                      </div>
                    </div>
                  </div>

                  {archetypeRanking && archetypeRanking.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <div className="ps-family-label" style={{ marginBottom: '2px' }}>
                        Top Ranked S³ Archetypes (Click to Switch)
                      </div>
                      {archetypeRanking.map((r, i) => (
                        <button
                          key={r.presetId}
                          type="button"
                          className="ps-rank-row"
                          onClick={() => applyRankedArchetype(r)}
                        >
                          <span>
                            #{i + 1} {PRESET_META_MAP[r.presetId]?.label || r.presetId}
                          </span>
                          <span style={{ color: 'var(--ps-cyan)', fontFamily: 'ui-monospace, monospace' }}>
                            IoU {(r.iou * 100).toFixed(0)}% · L={r.loss.toFixed(3)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                <section className="ps-section">
                  <h2 className="ps-section-title">
                    40D Latent Asset Morph
                    <span className="ps-section-tag">84B ↔ 84B</span>
                  </h2>

                  <div className="ps-btn-row">
                    <button
                      type="button"
                      className="ps-action-btn"
                      onClick={() => {
                        setSlotA({
                          label: activePresetMeta.label,
                          presetId,
                          channels40: new Float64Array(channels40),
                        })
                        setMorphT(0)
                      }}
                    >
                      Save → Slot A
                    </button>
                    <button
                      type="button"
                      className="ps-action-btn"
                      onClick={() => {
                        setSlotB({
                          label: activePresetMeta.label,
                          presetId,
                          channels40: new Float64Array(channels40),
                        })
                        setMorphT(1)
                      }}
                    >
                      Save → Slot B
                    </button>
                  </div>

                  <div className="ps-control">
                    <div className="ps-control-head">
                      <span className="ps-control-label">
                        {slotA.label} ↔ {slotB.label}
                      </span>
                      <span className="ps-control-val">{(morphT * 100).toFixed(0)}%</span>
                    </div>
                    <input
                      type="range"
                      className="ps-range"
                      min="0"
                      max="1"
                      step="0.01"
                      value={morphT}
                      onChange={(e) => handleMorphSlider(parseFloat(e.target.value))}
                    />
                  </div>
                </section>
              </>
            )}

            {activeTab === 's3' && (
              <>
                <section className="ps-section">
                  <h2 className="ps-section-title">
                    Hurwitz H₄ SO(4) Isoclinic Rotor
                    <span className="ps-section-tag">4D S³ Rotation</span>
                  </h2>

                  <div className="ps-control">
                    <div className="ps-control-head">
                      <span className="ps-control-label">α₄ Left Isoclinic Angle</span>
                      <span className="ps-control-val">{params.alpha4.toFixed(3)} rad</span>
                    </div>
                    <input
                      type="range"
                      className="ps-range"
                      min="-1.2"
                      max="1.2"
                      step="0.01"
                      value={params.alpha4}
                      onChange={(e) => updateParam('alpha4', parseFloat(e.target.value))}
                    />
                  </div>

                  <div className="ps-control">
                    <div className="ps-control-head">
                      <span className="ps-control-label">γ₄ Right Isoclinic Angle</span>
                      <span className="ps-control-val">{params.gamma4.toFixed(3)} rad</span>
                    </div>
                    <input
                      type="range"
                      className="ps-range"
                      min="-1.2"
                      max="1.2"
                      step="0.01"
                      value={params.gamma4}
                      onChange={(e) => updateParam('gamma4', parseFloat(e.target.value))}
                    />
                  </div>

                  <div className="ps-toggle-row">
                    <span>Animate 4D Hurwitz H₄ Conformal Drift</span>
                    <button
                      type="button"
                      className="ps-switch"
                      aria-pressed={animateH4}
                      onClick={() => setAnimateH4((v) => !v)}
                    >
                      {animateH4 ? 'LIVE' : 'OFF'}
                    </button>
                  </div>

                  <button
                    type="button"
                    className="ps-action-btn"
                    onClick={() => updateChannelsPatch({ alpha4: 0, gamma4: 0 })}
                  >
                    Zero α₄, γ₄ (Exact Flat Euclidean Planes)
                  </button>
                </section>

                <section className="ps-section">
                  <h2 className="ps-section-title">
                    Inter-Manifold Negative Space &amp; Optics
                    <span className="ps-section-tag">Ω₀,₁ = F₀≥0 ∧ F₁≤0</span>
                  </h2>

                  <div className="ps-toggle-row">
                    <span>Diaphanous Positive Manifolds (UProb8)</span>
                    <button
                      type="button"
                      className="ps-switch"
                      aria-pressed={diaphanous}
                      onClick={() => setDiaphanous((v) => !v)}
                    >
                      {diaphanous ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="ps-control">
                    <div className="ps-control-head">
                      <span className="ps-control-label">Concentric Shell Count</span>
                      <span className="ps-control-val">{params.shellCount}</span>
                    </div>
                    <input
                      type="range"
                      className="ps-range"
                      min="1"
                      max="5"
                      step="1"
                      value={params.shellCount}
                      onChange={(e) => updateParam('shellCount', parseInt(e.target.value, 10))}
                    />
                  </div>

                  <div className="ps-control">
                    <div className="ps-control-head">
                      <span className="ps-control-label">Inter-Shell Spacing</span>
                      <span className="ps-control-val">{params.shellSpacing.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      className="ps-range"
                      min="0.03"
                      max="0.32"
                      step="0.01"
                      value={params.shellSpacing}
                      onChange={(e) => updateParam('shellSpacing', parseFloat(e.target.value))}
                    />
                  </div>

                  <div className="ps-control">
                    <div className="ps-control-head">
                      <span className="ps-control-label">Membrane Transmittance (UProb8)</span>
                      <span className="ps-control-val">{params.transmittance.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      className="ps-range"
                      min="0.58"
                      max="0.92"
                      step="0.01"
                      value={params.transmittance}
                      onChange={(e) => updateParam('transmittance', parseFloat(e.target.value))}
                    />
                  </div>
                </section>
              </>
            )}

            {activeTab === 'harmonics' && (
              <>
                <section className="ps-section">
                  <h2 className="ps-section-title">
                    40D Manifold Waveform Sculpting
                    <span className="ps-section-tag">1597/2584 Cap</span>
                  </h2>

                  <div className="ps-control">
                    <div className="ps-control-head">
                      <span className="ps-control-label">8-Aspect Vertical Stretch (S³)</span>
                      <span className="ps-control-val">{params.aspectStretch.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      className="ps-range"
                      min="-0.45"
                      max="0.45"
                      step="0.01"
                      value={params.aspectStretch}
                      onChange={(e) => updateParam('aspectStretch', parseFloat(e.target.value))}
                    />
                  </div>

                  <div className="ps-control">
                    <div className="ps-control-head">
                      <span className="ps-control-label">Pisano Folded Triangle Wave</span>
                      <span className="ps-control-val">{params.pisanoAmp.toFixed(3)}</span>
                    </div>
                    <input
                      type="range"
                      className="ps-range"
                      min="-0.20"
                      max="0.20"
                      step="0.005"
                      value={params.pisanoAmp}
                      onChange={(e) => updateParam('pisanoAmp', parseFloat(e.target.value))}
                    />
                  </div>

                  <div className="ps-control">
                    <div className="ps-control-head">
                      <span className="ps-control-label">Chebyshev T₃ Fluting</span>
                      <span className="ps-control-val">{params.chebAmp.toFixed(3)}</span>
                    </div>
                    <input
                      type="range"
                      className="ps-range"
                      min="-0.18"
                      max="0.18"
                      step="0.005"
                      value={params.chebAmp}
                      onChange={(e) => updateParam('chebAmp', parseFloat(e.target.value))}
                    />
                  </div>

                  <div className="ps-control">
                    <div className="ps-control-head">
                      <span className="ps-control-label">Cassini-47 Harmonic Warble</span>
                      <span className="ps-control-val">{params.cassiniAmp.toFixed(3)}</span>
                    </div>
                    <input
                      type="range"
                      className="ps-range"
                      min="-0.15"
                      max="0.15"
                      step="0.005"
                      value={params.cassiniAmp}
                      onChange={(e) => updateParam('cassiniAmp', parseFloat(e.target.value))}
                    />
                  </div>

                  <div className="ps-control">
                    <div className="ps-control-head">
                      <span className="ps-control-label">FH16 Botanical Horizon Tint</span>
                      <span className="ps-control-val">{params.fh16Coupling.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      className="ps-range"
                      min="0"
                      max="1"
                      step="0.02"
                      value={params.fh16Coupling}
                      onChange={(e) => updateParam('fh16Coupling', parseFloat(e.target.value))}
                    />
                  </div>

                  <button
                    type="button"
                    className="ps-action-btn"
                    onClick={() => {
                      setChannels40((prev) => flattenAllWaveChannels(prev))
                      setBakeStale(true)
                    }}
                  >
                    Flatten All 21 Wave Channels
                  </button>
                </section>

                <section className="ps-section">
                  <h2 className="ps-section-title">Mineral Albedo Swatches</h2>
                  <div className="ps-swatch-bar">
                    {MATERIAL_SWATCHES.map((sw) => (
                      <button
                        key={sw.name}
                        type="button"
                        title={sw.name}
                        className="ps-swatch-btn"
                        style={{
                          background: `rgb(${Math.round(sw.rgb[0] * 255)}, ${Math.round(sw.rgb[1] * 255)}, ${Math.round(sw.rgb[2] * 255)})`,
                        }}
                        onClick={() => updateParam('albedo', sw.rgb)}
                      />
                    ))}
                  </div>
                </section>
              </>
            )}

            {activeTab === 'wire' && (
              <>
                <section className="ps-section">
                  <h2 className="ps-section-title">
                    Dual-Contouring Mesh Baker &amp; Physics
                    <span className="ps-section-tag">QEF Sharp Edges</span>
                  </h2>

                  <div className="ps-segmented" style={{ width: '100%' }} role="group" aria-label="Bake Resolution">
                    {BAKE_RESOLUTIONS.map((opt) => (
                      <button
                        key={opt.res}
                        type="button"
                        className="ps-seg-btn"
                        style={{ flex: 1 }}
                        aria-pressed={bakeRes === opt.res}
                        onClick={() => {
                          setBakeRes(opt.res)
                          setBakeStale(true)
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="ps-toggle-row">
                    <span>QEF Sharp Edges (Analytical ∇F)</span>
                    <button
                      type="button"
                      className="ps-switch"
                      aria-pressed={sharpQef}
                      onClick={() => {
                        setSharpQef((v) => !v)
                        setBakeStale(true)
                      }}
                    >
                      {sharpQef ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="ps-btn-row">
                    <button
                      type="button"
                      className="ps-primary-btn"
                      onClick={() => bakeCurrentMesh()}
                    >
                      {bakedMesh && !bakeStale ? 'Re-Bake Mesh' : 'Bake Watertight Mesh'}
                    </button>
                    <button
                      type="button"
                      className={`ps-action-btn ${renderEngine === 'mesh' ? 'is-on' : ''}`}
                      onClick={() => switchRenderEngine(renderEngine === 'mesh' ? 'sdf' : 'mesh')}
                    >
                      {renderEngine === 'mesh' ? 'Back to SDF' : 'View Fast Raster'}
                    </button>
                  </div>

                  <div className="ps-btn-row">
                    <button type="button" className="ps-action-btn" onClick={handleDownloadGlb}>
                      Download .GLB (glTF 2.0)
                    </button>
                    <button type="button" className="ps-action-btn" onClick={handleDownloadObj}>
                      Download .OBJ
                    </button>
                  </div>

                  {bakedMesh && (
                    <div className="ps-probe-grid">
                      <div className="ps-probe-cell">
                        <div className="ps-probe-k">Triangles / Verts</div>
                        <div className="ps-probe-v">
                          {bakedMesh.triangleCount.toLocaleString()} / {bakedMesh.vertexCount.toLocaleString()}
                        </div>
                      </div>
                      <div className="ps-probe-cell">
                        <div className="ps-probe-k">Bake Time ({bakedMesh.gridRes}³)</div>
                        <div className="ps-probe-v">{bakedMesh.bakeMs.toFixed(1)} ms</div>
                      </div>
                      <div className="ps-probe-cell">
                        <div className="ps-probe-k">Topology / RMSE</div>
                        <div className="ps-probe-v">
                          {bakedMesh.watertight?.isWatertight ? 'Closed ✓' : `Open (${bakedMesh.watertight?.boundaryEdges})`} ·{' '}
                          {bakedMesh.surfaceRmse.toFixed(4)}
                        </div>
                      </div>
                      <div className="ps-probe-cell">
                        <div className="ps-probe-k">Rigid-Body Vol / Mass</div>
                        <div className="ps-probe-v">
                          V={bakedMesh.rigidBody.volume.toFixed(3)} · ρ=1
                        </div>
                      </div>
                      <div className="ps-probe-cell">
                        <div className="ps-probe-k">Center of Mass</div>
                        <div className="ps-probe-v">
                          {bakedMesh.rigidBody.centerOfMass.map((v) => v.toFixed(2)).join(', ')}
                        </div>
                      </div>
                      <div className="ps-probe-cell">
                        <div className="ps-probe-k">Inertia (Ixx, Iyy, Izz)</div>
                        <div className="ps-probe-v">
                          {bakedMesh.rigidBody.inertiaTensor.diagonal.map((v) => v.toFixed(2)).join(', ')}
                        </div>
                      </div>
                    </div>
                  )}
                </section>

                <section className="ps-section">
                  <h2 className="ps-section-title">
                    Pure-Gloat Wire Codec Round-Trip
                    <span className="ps-section-tag">Zero f32 Wire</span>
                  </h2>
                  <div className="ps-preset-grid">
                    {WIRE_MODE_OPTIONS.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        className={`ps-preset-btn ${wireModeId === w.id ? 'selected' : ''}`}
                        onClick={() => setWireModeId(w.id)}
                      >
                        <span className="ps-preset-meta">
                          <span className="ps-preset-name">{w.label}</span>
                          <span className="ps-preset-sub">
                            {w.id === 'raw' ? 'Unquantized' : 'Live encode→decode'}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="ps-probe-grid">
                    <div className="ps-probe-cell">
                      <div className="ps-probe-k">Active Wire Size</div>
                      <div className="ps-probe-v">{wireReport.activeBytes.length} bytes</div>
                    </div>
                    <div className="ps-probe-cell">
                      <div className="ps-probe-k">CRC16-CCITT</div>
                      <div className="ps-probe-v">{wireReport.crcHex}</div>
                    </div>
                    <div className="ps-probe-cell">
                      <div className="ps-probe-k">Fib Δ vs Gloat16</div>
                      <div className="ps-probe-v">
                        {wireReport.fibLen}B / {wireReport.gloat16Len}B
                      </div>
                    </div>
                    <div className="ps-probe-cell">
                      <div className="ps-probe-k">vs 160B f32 Dump</div>
                      <div className="ps-probe-v">{wireReport.ratio}× smaller</div>
                    </div>
                  </div>

                  <div className="ps-hex-box" aria-label="Encoded Pure-Gloat wire bytes">
                    {wireReport.hexPreview}
                  </div>

                  <div className="ps-btn-row">
                    <button type="button" className="ps-action-btn" onClick={copyChannelsJson}>
                      {copiedNotice ? 'Copied 40D JSON!' : 'Copy 40D JSON'}
                    </button>
                    <button
                      type="button"
                      className="ps-action-btn"
                      onClick={() => selectPreset(presetId)}
                    >
                      Reset Preset
                    </button>
                  </div>
                </section>

                <section className="ps-section">
                  <h2 className="ps-section-title">
                    Analytical Pullback Jacobian Probe
                    <span className="ps-section-tag">CPU Parity</span>
                  </h2>
                  <div className="ps-probe-grid">
                    <div className="ps-probe-cell">
                      <div className="ps-probe-k">Hit Point p ∈ ℝ³</div>
                      <div className="ps-probe-v">
                        {probeReport.hit ? probeReport.point.join(', ') : 'miss'}
                      </div>
                    </div>
                    <div className="ps-probe-cell">
                      <div className="ps-probe-k">Unit Normal n̂</div>
                      <div className="ps-probe-v">
                        {probeReport.hit ? probeReport.normal.join(', ') : '—'}
                      </div>
                    </div>
                    <div className="ps-probe-cell">
                      <div className="ps-probe-k">Pullback q ∈ S³</div>
                      <div className="ps-probe-v">
                        {probeReport.hit ? probeReport.qS3.join(', ') : '—'}
                      </div>
                    </div>
                    <div className="ps-probe-cell">
                      <div className="ps-probe-k">Halley Residual</div>
                      <div className="ps-probe-v">
                        {probeReport.hit ? `${probeReport.residual} (${probeReport.steps} st)` : '—'}
                      </div>
                    </div>
                  </div>
                </section>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
