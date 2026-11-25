/**
 * Declarative Visual Node-Graph Schema v3 for Numerak Pure-Integer WebGPU Neural Models
 *
 * Compiles any model preset (`tape_1d`, `global_mlp`, `deform_2d`, `unified_bm`) with
 * 1..5 hidden layers, optional Torus Q=K=V input node, optional Pre-Deform KAN-QKV,
 * inter-layer GPU-backpropped KAN-QKV between every MLP layer, Linear (None) hidden
 * activations, and selectable Direct 10-Class vs Golay-24 ECC output heads.
 */

import { FIB_I32 } from '../../../../deep_learning/GoldenBoltzmann.js'

export const ACTIVATION_OPTIONS = [
  { id: 'relu_cone', label: 'ReLU Cone', short: 'ReLU', desc: 'Bounded Golden cone clamp(z, 0, F_k) / margin hinge' },
  { id: 'golden_softmax', label: 'Golden Softmax', short: 'G-Softmax', desc: 'Base-Phi Fibonacci decay F_{16-k} / Z' },
  { id: 'golden_sigmoid', label: 'Golden Sigmoid', short: 'G-Sigmoid', desc: 'Fibonacci rational 256*F_{10+k}/(F_{10+k}+F_{10-k})' }
]

export const HIDDEN_ACTIVATION_OPTIONS = [
  ...ACTIVATION_OPTIONS,
  { id: 'none', label: 'None (Linear)', short: 'None', desc: 'Signed linear pass-through clamp(z, -F_k, F_k) feeding downstream KAN-QKV' }
]

export const ARCH_PRESETS = [
  {
    id: 'global_mlp',
    label: 'Global MLP',
    badge: 'KAN-Former 1-5L',
    summary: 'Disjoint Dirty Dorf MLP (1-5 layers) with inter-layer GPU-backpropped 16-token KAN-QKV self-attention.'
  },
  {
    id: 'tape_1d',
    label: '1D Overlap Tape',
    badge: '3.8x Compressed',
    summary: 'Shared overlapping 1D Dirty Dorf tape with learnable integer offsets, inter-layer KAN-QKV, and 1-5 MLP layers.'
  },
  {
    id: 'deform_2d',
    label: '2D Deformable KAN-QKV',
    badge: '16 Spatial Tokens',
    summary: '16 learnable (cx, cy, stride) 2D patches with optional Pre-Deform dynamic KAN-QKV and 1-5 MLP FFN layers.'
  },
  {
    id: 'unified_bm',
    label: '1-Shot Boltzmann Bus',
    badge: 'Cached 1-Shot',
    summary: 'Zero-backprop deconflicted open-state Golden Boltzmann memory (cached imprint + GPU batch inference).'
  }
]

const LAYER_ACT_KEYS = [
  'hiddenActivation',
  'hiddenActivation2',
  'hiddenActivation3',
  'hiddenActivation4',
  'hiddenActivation5'
]

function getLayerWidths(config) {
  const H0 = config.arch === 'deform_2d' ? (16 * config.tokenChannels) : config.hiddenDim
  return [
    H0,
    config.hiddenDim2 || 192,
    config.hiddenDim3 || 128,
    config.hiddenDim4 || 96,
    config.hiddenDim5 || 64
  ]
}

export function buildVisualGraph(config, { meta = null, telemetry = null } = {}) {
  const isFashion = config.dataset === 'fashion'
  const isDirect10 = config.outputHeadMode === 'direct10'
  const numPlanes = 1 + (config.useCurvature ? 1 : 0) + (isFashion && config.useOctaveSeam ? 1 : 0)
  const inDim = numPlanes * 784
  const widths = getLayerWidths(config)
  const H0 = widths[0]
  const numLayers = config.arch === 'unified_bm' ? 1 : Math.max(1, Math.min(5, config.numLayers | 0))
  const topDim = widths[numLayers - 1]
  const marginVal = FIB_I32[config.targetMarginOrd] || 610
  const tauVal = FIB_I32[config.activationTauOrd] || 21
  const capInit = FIB_I32[config.reluCapOrd] || 233
  const liveCaps = telemetry?.layerCaps || null

  const nodes = []
  const edges = []

  // 1. Dataset Input Node
  nodes.push({
    id: 'input',
    title: isFashion ? 'Fashion-MNIST Input' : 'Digit MNIST Input',
    subtitle: `${config.maxTrainSamples.toLocaleString()} train | B=${config.batchSize}`,
    category: 'input',
    inspectorTab: 'training',
    x: 20,
    y: 36,
    width: 208,
    inputs: [],
    outputs: [{ id: 'raw', label: 'u8[28x28]' }],
    metrics: [
      { k: 'Planes', v: `${numPlanes} x 784` },
      { k: 'Epochs', v: `${config.epochs} ep` }
    ]
  })

  // 2. Optional Torus Q=K=V Feature Node (can be bypassed when unchecked)
  nodes.push({
    id: 'features',
    title: 'Torus Q=K=V Features',
    subtitle: config.useCurvature
      ? 'Active: 4D Curvature + Silhouette'
      : 'Bypassed: Raw Silhouette Only',
    category: config.useCurvature ? 'activation' : 'input',
    inspectorTab: config.useCurvature ? 'activations' : 'mlp',
    activationKey: config.useCurvature ? 'featureActivation' : null,
    x: 266,
    y: 36,
    width: 222,
    inputs: [{ id: 'raw', label: '28x28' }],
    outputs: [{ id: 'feat', label: `bit[${inDim}]` }],
    metrics: [
      { k: 'Dim', v: `${inDim} bits` },
      { k: 'Seam', v: (isFashion && config.useOctaveSeam) ? '3-Octave' : 'Off' }
    ]
  })
  edges.push({ id: 'e-in-feat', from: 'input', fromPort: 'raw', to: 'features', toPort: 'raw', kind: 'forward' })

  if (config.arch === 'unified_bm') {
    nodes.push({
      id: 'bm_bus',
      title: '1-Shot Boltzmann Bus',
      subtitle: `Cached Open State (H=${config.bmHiddenSize})`,
      category: 'weights',
      inspectorTab: 'mlp',
      x: 530,
      y: 36,
      width: 244,
      inputs: [{ id: 'feat', label: `bit[${inDim}]` }],
      outputs: [{ id: 'energy', label: 'i32[10]' }],
      metrics: [
        { k: 'Banks', v: '10 classes' },
        { k: 'Cells', v: meta ? meta.totalCells.toLocaleString() : `${(config.bmHiddenSize * 10).toLocaleString()}` }
      ]
    })
    edges.push({ id: 'e-feat-bm', from: 'features', fromPort: 'feat', to: 'bm_bus', toPort: 'feat', kind: 'forward' })

    nodes.push({
      id: 'golay_out',
      title: isDirect10 ? 'Direct 10-Class Readout' : 'Golay-24 ECC Readout',
      subtitle: isDirect10
        ? 'Direct 10-Class Energy Argmax'
        : (config.golayEccEnabled ? '(24, 12, d=8) Syndrome Decode' : 'Nearest Zone Argmax'),
      category: 'output',
      inspectorTab: 'activations',
      activationKey: 'outputActivation',
      x: 816,
      y: 36,
      width: 234,
      inputs: [{ id: 'in', label: isDirect10 ? 'i32[10]' : 'i32[24]' }],
      outputs: [{ id: 'cls', label: 'class[0..9]' }],
      metrics: [
        { k: 'Head', v: isDirect10 ? 'Direct-10' : (config.golayEccEnabled ? 'Golay ECC' : 'Argmax') },
        { k: 'Tau', v: `F_${config.activationTauOrd}=${tauVal}` }
      ]
    })
    edges.push({ id: 'e-bm-out', from: 'bm_bus', fromPort: 'energy', to: 'golay_out', toPort: 'in', kind: 'forward' })
    return { nodes, edges }
  }

  let prevId = 'features'
  let prevPort = 'feat'
  let row1X = 526

  // Optional Pre-Deform Dynamic KAN-QKV Spatial Attention Node (before 2D Deformable Patches)
  if (config.arch === 'deform_2d' && config.kanBeforeDeform) {
    nodes.push({
      id: 'pre_kan',
      title: 'Pre-Deform KAN-QKV',
      subtitle: 'Dynamic Per-Image (dx, dy) Routing',
      category: 'attention',
      inspectorTab: 'mlp',
      activationKey: 'attnActivation',
      x: row1X,
      y: 36,
      width: 224,
      inputs: [{ id: 'feat', label: `bit[${inDim}]` }],
      outputs: [{ id: 'dxy', label: 'dx,dy[16]' }],
      metrics: [
        { k: 'Offset', v: '+-4 px / img' },
        { k: 'Tau', v: `F_${config.activationTauOrd}=${tauVal}` }
      ]
    })
    edges.push({ id: 'e-feat-prekan', from: prevId, fromPort: prevPort, to: 'pre_kan', toPort: 'feat', kind: 'forward' })
    prevId = 'pre_kan'
    prevPort = 'dxy'
    row1X += 260
  }

  // 3. Layer 0 Stem Projection + Activation Node
  const l1Title = config.arch === 'tape_1d'
    ? 'L1: 1D Overlap Tape'
    : config.arch === 'deform_2d'
      ? 'L1: 2D Deformable Patches'
      : 'L1: Global Dirty Dorf'
  const l1Sub = config.arch === 'tape_1d'
    ? `stride=${config.tapeStride}${config.learnOffsets ? ' (learnable)' : ' (fixed)'}`
    : config.arch === 'deform_2d'
      ? `16x${config.tokenChannels} ch | tether ${config.maxCenterDisp >= 14 ? 'free' : `+-${config.maxCenterDisp}px`}`
      : `Disjoint ${inDim} -> ${H0}`

  nodes.push({
    id: 'layer1',
    title: l1Title,
    subtitle: l1Sub,
    category: 'weights',
    inspectorTab: 'weights',
    activationKey: 'hiddenActivation',
    allowNone: true,
    x: row1X,
    y: 36,
    width: 244,
    inputs: [{ id: 'in', label: prevPort === 'dxy' ? 'dx,dy + bits' : `bit[${inDim}]` }],
    outputs: [{ id: 'h0', label: `h1[${H0}]` }],
    metrics: [
      { k: 'Grammar', v: `${config.dirtySlots}L <= F_${config.maxWeightOrd}` },
      { k: 'Cap/Step', v: `ceil=${liveCaps ? liveCaps[0] : capInit} | F_${config.stepCapL1}=${FIB_I32[config.stepCapL1]}` },
      ...(config.arch === 'deform_2d' && telemetry?.stats
        ? [{ k: 'Shifts', v: `c:${telemetry.stats.centerShifts} s:${telemetry.stats.strideShifts}` }]
        : [{ k: 'Cells', v: meta ? meta.totalCells.toLocaleString() : 'ready' }])
    ]
  })
  edges.push({ id: 'e-stem', from: prevId, fromPort: prevPort, to: 'layer1', toPort: 'in', kind: 'forward' })
  prevId = 'layer1'
  prevPort = 'h0'

  const makeKanNode = (layerIdx, dim) => {
    const chPerTok = layerIdx === 0 && config.arch === 'deform_2d'
      ? config.tokenChannels
      : Math.max(1, (dim / 16) | 0)
    return {
      id: layerIdx === 0 ? 'kan_qkv' : `kan_qkv_${layerIdx}`,
      title: `KAN-QKV ${layerIdx + 1} Attention`,
      subtitle: '9-Knot GPU Backprop Splines (16x16)',
      category: 'attention',
      inspectorTab: 'activations',
      activationKey: 'attnActivation',
      width: 236,
      inputs: [{ id: 'h_in', label: `h${layerIdx + 1}[${dim}]` }],
      outputs: [{ id: 'h_attn', label: `attn${layerIdx + 1}[${dim}]` }],
      metrics: [
        { k: 'Tokens', v: `16 x ${chPerTok} ch` },
        { k: 'Div/Tau', v: `F_${config.gradDivKanOrd} | F_${config.activationTauOrd}=${tauVal}` }
      ]
    }
  }

  // Row 2+ pipeline: Interleaved [KAN-QKV_0 -> L2 -> KAN-QKV_1 -> L3 -> ...]
  const row2Nodes = []
  if (config.enableKanQkv) {
    row2Nodes.push(makeKanNode(0, H0))
  }

  for (let l = 1; l < numLayers; l++) {
    const stepCapL = config.stepCapTaper ? Math.max(2, config.stepCapL1 - l) : config.stepCapL1
    const capValL = liveCaps ? liveCaps[l] : capInit
    row2Nodes.push({
      id: `layer_mid_${l}`,
      title: `L${l + 1}: Hidden MLP`,
      subtitle: `Dirty Dorf ${widths[l - 1]} -> ${widths[l]}`,
      category: 'weights',
      inspectorTab: 'mlp',
      activationKey: LAYER_ACT_KEYS[l],
      allowNone: true,
      width: 238,
      inputs: [{ id: 'h_in', label: `h${l}[${widths[l - 1]}]` }],
      outputs: [{ id: 'h_out', label: `h${l + 1}[${widths[l]}]` }],
      metrics: [
        { k: 'Step Cap', v: `F_${stepCapL}=${FIB_I32[stepCapL]}` },
        { k: 'ReLU Cap', v: `${capValL}${config.learnReluCap ? ' (PACT)' : ''}` }
      ]
    })

    const isFinal = l === numLayers - 1
    if (config.enableKanQkv && ((!isFinal && config.kanBetweenLayers) || (isFinal && config.kanAfterFinal))) {
      row2Nodes.push(makeKanNode(l, widths[l]))
    }
  }

  // Output Head (Direct 10-Class vs Optional Golay-24 ECC)
  row2Nodes.push({
    id: 'golay_out',
    title: isDirect10 ? 'Direct 10-Class Head' : 'Golay-24 Output Head',
    subtitle: `Margin F_${config.targetMarginOrd}=${marginVal} | Div F_${config.gradDivL2Ord}`,
    category: 'output',
    inspectorTab: 'golden',
    activationKey: 'outputActivation',
    width: 238,
    inputs: [{ id: 'h_top', label: `i32[${topDim}]` }],
    outputs: [{ id: 'shot24', label: isDirect10 ? 'logits[10]' : 'golay[24]' }],
    metrics: [
      { k: 'Head', v: isDirect10 ? 'Direct-10' : (config.golayEccEnabled ? '(24,12,8)' : '24-Argmax') },
      { k: 'Cap L2', v: `F_${config.stepCapL2}=${FIB_I32[config.stepCapL2]}` }
    ]
  })

  const specL2 = telemetry?.spectral?.l2
  const specL1 = telemetry?.spectral?.l1
  const schedTag = config.scheduleMode === 'fwht_hybrid'
    ? 'Hybrid Combo'
    : config.scheduleMode === 'fwht_standalone'
      ? 'Standalone'
      : 'Fine-Tuner'
  row2Nodes.push({
    id: 'fwht_opt',
    title: 'FWHT-16 Spectral Optimizer',
    subtitle: config.enableFwhtSpectral
      ? `${schedTag} | +-F_${config.maxDeltaOrd}`
      : 'Bypassed (Manual Schedule)',
    category: 'spectral',
    inspectorTab: 'golden',
    width: 238,
    inputs: [{ id: 'grad', label: 'err2 + gX' }],
    outputs: [{ id: 'ctrl', label: 'deltaOrd + leaf' }],
    metrics: [
      { k: 'Out Coh', v: specL2 ? `${specL2.meanCohPct}% (d=${specL2.meanDelta >= 0 ? '+' : ''}${specL2.meanDelta})` : '16-pt FWHT' },
      { k: 'L1 Wig', v: specL1 ? `${specL1.wiggling}/${H0} leaf` : '16-batch window' }
    ]
  })

  // Lay out row 2+ cleanly (wrapping every 4 nodes)
  const perRow = 4
  row2Nodes.forEach((nd, idx) => {
    const rowIdx = Math.floor(idx / perRow)
    const colIdx = idx % perRow
    nd.x = 20 + colIdx * 264
    nd.y = 266 + rowIdx * 236
    nodes.push(nd)

    if (nd.id === 'fwht_opt') {
      edges.push({ id: 'e-out-spec', from: 'golay_out', fromPort: 'shot24', to: 'fwht_opt', toPort: 'grad', kind: 'spectral' })
      edges.push({ id: 'e-spec-l1', from: 'fwht_opt', fromPort: 'ctrl', to: 'layer1', toPort: 'in', kind: 'feedback' })
    } else {
      const inPort = nd.inputs[0].id
      edges.push({ id: `e-${prevId}-${nd.id}`, from: prevId, fromPort: prevPort, to: nd.id, toPort: inPort, kind: 'forward' })
      prevId = nd.id
      prevPort = nd.outputs[0].id
    }
  })

  return { nodes, edges }
}
