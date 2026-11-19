import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { GoldenBoltzmann, FIB_I32 } from '../../../../deep_learning/GoldenBoltzmann.js'
import {
  fwhtFibonacciInt32,
  encodeFibonacciHadamardWaveform,
  buildMultiScaleReceptiveFields
} from '../../../../deep_learning/GoldenHadamard.js'
import {
  GOLDEN_KAN_KNOTS_X,
  OCTAVE_KAN_SPLINES_Y,
  evalGoldenKanSpline,
  goldenWindowSoftmax
} from '../../../../deep_learning/GoldenKAN.js'
import { createGolayClassCodebook } from '../../../../deep_learning/GoldenECC.js'
import { computeWeightlessSelfAttention } from '../../../../deep_learning/GoldenSelfAttention.js'
import { getCompactRealMnist, TRAIN_PER_CLASS, TEST_PER_CLASS } from '../../../shared/mnistCompactData.js'

const DRAW_SIZE = 280
const GRID_DIM = 28
const GRID_SIZE = 784
const WIN_LEN = 16

const GOLAY_BOOK = createGolayClassCodebook(10)
const RECEPTIVE_FIELDS = buildMultiScaleReceptiveFields(GRID_DIM)
const NUM_WINS = RECEPTIVE_FIELDS.length

// Precompute 14x14 pooled curvature receptive-field indices corresponding to each 28x28 window
const CURV_RF_INDICES = RECEPTIVE_FIELDS.map((rf) => {
  const set = new Set()
  for (let p = 0; p < rf.length; p++) {
    const idx = rf[p]
    const py = ((idx / GRID_DIM) | 0) >> 1
    const px = (idx % GRID_DIM) >> 1
    for (let ch = 0; ch < 4; ch++) {
      set.add(ch * 196 + py * 14 + px)
    }
  }
  return new Int32Array(Array.from(set).sort((a, b) => a - b))
})

const SUPPORTS_INTEREST_FOR = (
  typeof HTMLButtonElement !== 'undefined' &&
  'interestForElement' in HTMLButtonElement.prototype
)

const SUPPORTS_CSS_ANCHOR = (
  typeof document !== 'undefined' &&
  'anchorName' in document.documentElement.style
)

const SUPPORTS_POPOVER_HINT = (() => {
  if (typeof document === 'undefined') return false
  try {
    const el = document.createElement('div')
    el.setAttribute('popover', 'hint')
    return el.popover === 'hint'
  } catch {
    return false
  }
})()

const DEFAULT_TRAIN_PARAMS = {
  architecture: 'unified',       // 'unified' | 'classic'
  mergeMode: 'deconflicted_3136', // 'deconflicted_3136' | 'deconflicted_6272' | 'concat' | 'naive_sum'
  samplesPerClass: 500,          // 16 .. 500
  qkvActivation: 'relu_cone',    // 'none' | 'golden_softmax' | 'golden_sigmoid' | 'relu_cone' | 'kan_mexican_hat'
  useKan: true,                  // Golden-KAN outer univariate spline Phi(u)
  fibHadamardOrder: 4,           // k = 1 ([1,1]), 2 ([2,1]), 3 ([3,2]), 4 ([5,3])
  kanPasses: 3,                  // 1, 2, or 3 Octave KAN chord-peeling passes
  hiddenSize: 3136,              // Used for classic mode & pixel recall bus
  modesFibIdx: 3,                // F_3 = 2 (classic mode)
  quantumFibIdx: 19,             // F_19 = 4181
  inhibFibIdx: 8,                // F_8 = 21
  cdEpochs: 0,                   // 0, 1, 2 (classic mode)
  seed: 4000
}

/**
 * Standards-compliant Interest-Triggered / Top-Layer Help Tooltip (`?`).
 * Uses native `popover="hint"` + `interestfor` + CSS Anchor Positioning where available,
 * with WCAG 1.4.13 (Dismissible, Hoverable, Persistent) JS fallback for Safari & Firefox.
 */
function HelpTip({ id, title, children }) {
  const btnRef = useRef(null)
  const popRef = useRef(null)
  const hideTimerRef = useRef(null)
  const [jsPos, setJsPos] = useState(null)

  const clearHideTimer = () => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
  }

  const updateFallbackPosition = useCallback(() => {
    if (SUPPORTS_CSS_ANCHOR || !btnRef.current || !popRef.current) return
    const rect = btnRef.current.getBoundingClientRect()
    const popRect = popRef.current.getBoundingClientRect()
    const popW = popRect.width || 290
    const popH = popRect.height || 110
    const vw = window.innerWidth
    const vh = window.innerHeight

    let left = rect.left + rect.width / 2 - popW / 2
    left = Math.max(10, Math.min(vw - popW - 10, left))

    let top = rect.bottom + 7
    if (top + popH > vh - 10 && rect.top - popH - 7 > 8) {
      top = rect.top - popH - 7
    }
    setJsPos({ top: Math.round(top), left: Math.round(left) })
  }, [])

  const openTip = useCallback(() => {
    if (SUPPORTS_INTEREST_FOR) return
    clearHideTimer()
    const pop = popRef.current
    if (!pop) return
    try {
      if (!pop.matches(':popover-open')) {
        pop.showPopover()
      }
      requestAnimationFrame(updateFallbackPosition)
    } catch {
      // Ignore if not mounted
    }
  }, [updateFallbackPosition])

  const scheduleCloseTip = useCallback(() => {
    if (SUPPORTS_INTEREST_FOR) return
    clearHideTimer()
    hideTimerRef.current = setTimeout(() => {
      try {
        if (popRef.current?.matches(':popover-open')) {
          popRef.current.hidePopover()
        }
      } catch {
        // Ignore
      }
    }, 140)
  }, [])

  const closeImmediately = useCallback(() => {
    clearHideTimer()
    try {
      if (popRef.current?.matches(':popover-open')) {
        popRef.current.hidePopover()
      }
    } catch {
      // Ignore
    }
  }, [])

  useEffect(() => {
    if (SUPPORTS_INTEREST_FOR) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && popRef.current?.matches(':popover-open')) {
        e.stopPropagation()
        closeImmediately()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      clearHideTimer()
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [closeImmediately])

  const triggerProps = SUPPORTS_INTEREST_FOR
    ? { interestfor: id }
    : {
        'aria-describedby': id,
        onPointerEnter: openTip,
        onPointerLeave: scheduleCloseTip,
        onFocus: openTip,
        onBlur: scheduleCloseTip,
        onClick: (e) => {
          e.preventDefault()
          e.stopPropagation()
          openTip()
        }
      }

  const popoverAttr = SUPPORTS_POPOVER_HINT ? 'hint' : 'manual'
  const anchorStyle = { anchorName: `--${id}` }
  const popStyle = SUPPORTS_CSS_ANCHOR
    ? { positionAnchor: `--${id}` }
    : {
        positionAnchor: `--${id}`,
        ...(jsPos ? { top: `${jsPos.top}px`, left: `${jsPos.left}px` } : {})
      }

  return (
    <span className="gbm-help-wrap">
      <button
        ref={btnRef}
        type="button"
        className="gbm-help-btn"
        style={anchorStyle}
        aria-label={`Help: ${title}`}
        {...triggerProps}
      >
        ?
      </button>
      <div
        ref={popRef}
        id={id}
        popover={popoverAttr}
        className={`gbm-help-popover ${SUPPORTS_CSS_ANCHOR ? '' : 'gbm-js-positioned'}`}
        style={popStyle}
        onPointerEnter={SUPPORTS_INTEREST_FOR ? undefined : clearHideTimer}
        onPointerLeave={SUPPORTS_INTEREST_FOR ? undefined : scheduleCloseTip}
      >
        <span className="gbm-help-title">{title}</span>
        <div>{children}</div>
      </div>
    </span>
  )
}

/**
 * Pools the 4x(28x28) Q=K=V curvature planes into 4x(14x14) = 784 compact binary features.
 */
function extractPooledCurvature784(img28, activation) {
  const { featureBits, magMap } = computeWeightlessSelfAttention(img28, {
    activation,
    passes: 1
  })
  const pooled = new Uint8Array(GRID_SIZE)
  for (let ch = 0; ch < 4; ch++) {
    const srcOff = ch * GRID_SIZE
    const dstOff = ch * 196
    for (let py = 0; py < 14; py++) {
      for (let px = 0; px < 14; px++) {
        const y = py * 2
        const x = px * 2
        pooled[dstOff + py * 14 + px] = (
          featureBits[srcOff + y * GRID_DIM + x] |
          featureBits[srcOff + y * GRID_DIM + x + 1] |
          featureBits[srcOff + (y + 1) * GRID_DIM + x] |
          featureBits[srcOff + (y + 1) * GRID_DIM + x + 1]
        )
      }
    }
  }
  return { pooled, magMap }
}

/**
 * Converts the 280x280 user drawing canvas into a pure binary 28x28 Uint8Array(784).
 */
function extractBinary28x28(drawCanvas, autoCenter = true) {
  const ctx = drawCanvas.getContext('2d', { willReadFrequently: true })
  const { data } = ctx.getImageData(0, 0, DRAW_SIZE, DRAW_SIZE)

  let minX = DRAW_SIZE, minY = DRAW_SIZE, maxX = -1, maxY = -1
  const lum = new Uint8Array(DRAW_SIZE * DRAW_SIZE)
  for (let y = 0; y < DRAW_SIZE; y++) {
    for (let x = 0; x < DRAW_SIZE; x++) {
      const idx = (y * DRAW_SIZE + x) * 4
      const v = Math.max(0, data[idx + 1] - 16)
      lum[y * DRAW_SIZE + x] = v
      if (v > 32) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }

  const out = new Uint8Array(GRID_SIZE)
  if (maxX < minX || maxY < minY) {
    return { binary: out, inkCount: 0 }
  }

  if (!autoCenter) {
    let inkCount = 0
    for (let gy = 0; gy < GRID_DIM; gy++) {
      for (let gx = 0; gx < GRID_DIM; gx++) {
        let sum = 0
        for (let sy = 0; sy < 10; sy++) {
          const row = (gy * 10 + sy) * DRAW_SIZE + gx * 10
          for (let sx = 0; sx < 10; sx++) sum += lum[row + sx]
        }
        const bit = sum >= 100 * 65 ? 1 : 0
        out[gy * GRID_DIM + gx] = bit
        inkCount += bit
      }
    }
    return { binary: out, inkCount }
  }

  const bw = maxX - minX + 1
  const bh = maxY - minY + 1
  const boxSide = Math.max(bw, bh, 28)
  const padX = ((boxSide - bw) / 2) | 0
  const padY = ((boxSide - bh) / 2) | 0
  const cropX0 = minX - padX
  const cropY0 = minY - padY

  const temp28 = new Int32Array(GRID_SIZE)
  let massSum = 0
  let massX = 0
  let massY = 0

  for (let ty = 0; ty < 20; ty++) {
    const srcY0 = cropY0 + ((ty * boxSide) / 20) | 0
    const srcY1 = Math.max(srcY0 + 1, cropY0 + (((ty + 1) * boxSide) / 20) | 0)
    for (let tx = 0; tx < 20; tx++) {
      const srcX0 = cropX0 + ((tx * boxSide) / 20) | 0
      const srcX1 = Math.max(srcX0 + 1, cropX0 + (((tx + 1) * boxSide) / 20) | 0)
      let sum = 0
      let count = 0
      for (let y = srcY0; y < srcY1; y++) {
        for (let x = srcX0; x < srcX1; x++) {
          count++
          if (x >= 0 && x < DRAW_SIZE && y >= 0 && y < DRAW_SIZE) {
            sum += lum[y * DRAW_SIZE + x]
          }
        }
      }
      const avg = count > 0 ? ((sum / count) | 0) : 0
      const gx = tx + 4
      const gy = ty + 4
      temp28[gy * GRID_DIM + gx] = avg
      massSum += avg
      massX += avg * gx
      massY += avg * gy
    }
  }

  let shiftX = 0
  let shiftY = 0
  if (massSum > 0) {
    const cx = Math.round(massX / massSum)
    const cy = Math.round(massY / massSum)
    shiftX = Math.max(-4, Math.min(4, 14 - cx))
    shiftY = Math.max(-4, Math.min(4, 14 - cy))
  }

  let inkCount = 0
  for (let gy = 0; gy < GRID_DIM; gy++) {
    for (let gx = 0; gx < GRID_DIM; gx++) {
      const sy = gy - shiftY
      const sx = gx - shiftX
      const val = (sx >= 0 && sx < GRID_DIM && sy >= 0 && sy < GRID_DIM)
        ? temp28[sy * GRID_DIM + sx]
        : 0
      const bit = val >= 72 ? 1 : 0
      out[gy * GRID_DIM + gx] = bit
      inkCount += bit
    }
  }

  return { binary: out, inkCount }
}

function paintBinary28Canvas(canvas, binary, fgHex = '#f2cc60') {
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#05080f'
  ctx.fillRect(0, 0, GRID_DIM, GRID_DIM)
  ctx.fillStyle = fgHex
  for (let y = 0; y < GRID_DIM; y++) {
    for (let x = 0; x < GRID_DIM; x++) {
      if (binary[y * GRID_DIM + x] > 0) {
        ctx.fillRect(x, y, 1, 1)
      }
    }
  }
}

function paintCurvature28Canvas(canvas, binary, magMap) {
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#05080f'
  ctx.fillRect(0, 0, GRID_DIM, GRID_DIM)

  const activeMags = []
  for (let i = 0; i < GRID_SIZE; i++) {
    if (binary[i] > 0) activeMags.push(magMap[i])
  }
  if (activeMags.length === 0) return
  activeMags.sort((a, b) => b - a)
  const hotThresh = Math.max(18, activeMags[Math.min(activeMags.length - 1, ((activeMags.length * 35) / 100) | 0)])

  for (let y = 0; y < GRID_DIM; y++) {
    for (let x = 0; x < GRID_DIM; x++) {
      const idx = y * GRID_DIM + x
      if (binary[idx] > 0) {
        ctx.fillStyle = magMap[idx] >= hotThresh ? '#f2cc60' : '#1f2937'
        ctx.fillRect(x, y, 1, 1)
      }
    }
  }
}

function computeIoU(pred, target) {
  let inter = 0
  let union = 0
  let match = 0
  for (let i = 0; i < GRID_SIZE; i++) {
    const p = pred[i] > 0 ? 1 : 0
    const t = target[i] > 0 ? 1 : 0
    if (p === t) match++
    if (p && t) inter++
    if (p || t) union++
  }
  return {
    iou: union > 0 ? inter / union : 1,
    pixelAcc: match / GRID_SIZE
  }
}

function corruptDigit(cleanImg, { flipPercent = 8, occludeBand = false, seed = 144 } = {}) {
  const out = new Uint8Array(cleanImg)
  let state = (seed | 0) || 1
  for (let i = 0; i < GRID_SIZE; i++) {
    state = (state + 0x9E3779B9) | 0
    let z = state
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b)
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35)
    const u = (z ^ (z >>> 16)) >>> 0
    if ((u % 100) < flipPercent) out[i] ^= 1
  }
  if (occludeBand) {
    for (let r = 12; r <= 14; r++) {
      for (let c = 0; c < GRID_DIM; c++) out[r * GRID_DIM + c] = 0
    }
  }
  return out
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(resolve))
}

function gcdInt(a, b) {
  return b === 0 ? a : gcdInt(b, a % b)
}

function coprimeFibStep(mod) {
  if (mod <= 1) return 1
  for (let cand = FIB_I32[11]; cand >= 1; cand--) {
    const s = cand % mod
    if (s > 0 && gcdInt(s, mod) === 1) return s
  }
  return 1
}

/**
 * Trains one compact Multi-Receptive-Field Unified Specialist with deterministic uncoordinated
 * Golden-Weyl carrier column slots (`rawCol`), supporting both Fixed-Width Deconflicted Coalescing
 * (`[H = 3136 / 6272]`), Naive Sum (`W_0 + ... + W_9`), and Unbounded Concatenation (`[W_0 || ... || W_9]`).
 */
function trainUnifiedSpecialistTrack(classId, slice, p) {
  const kOrd = p.fibHadamardOrder
  const wave16 = encodeFibonacciHadamardWaveform(classId + 1, WIN_LEN, kOrd)
  const waveScale = kOrd === 1 ? FIB_I32[10] : 1
  const ecc24 = GOLAY_BOOK.encodeClass(classId)

  const quantumPos = FIB_I32[p.quantumFibIdx]
  const inhibBase = FIB_I32[p.inhibFibIdx]
  const hasCurv = p.qkvActivation !== 'none'
  const carrierBankW = p.mergeMode === 'deconflicted_6272' ? 1568 : 784

  const curvList = hasCurv
    ? slice.map((img) => extractPooledCurvature784(img, p.qkvActivation).pooled)
    : null

  const banks = new Array(NUM_WINS)
  for (let w = 0; w < NUM_WINS; w++) {
    const rf = RECEPTIVE_FIELDS[w]
    const cRf = CURV_RF_INDICES[w]
    const wNegPx = Math.max(13, ((inhibBase * GRID_SIZE) / rf.length) | 0)
    const wNegCurv = FIB_I32[6] // 8
    const cols = []

    let rngState = ((p.seed | 0) + classId * FIB_I32[12] + w * 987) | 0
    const claimedLocal = new Uint8Array(carrierBankW)

    for (let b = 0; b < slice.length; b++) {
      const img = slice[b]
      let inkPx = 0
      for (let i = 0; i < rf.length; i++) if (img[rf[i]] > 0) inkPx++
      if (inkPx < 5) continue

      rngState = (rngState + 0x9E3779B9) | 0
      let z = rngState
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b)
      let rawCol = (z >>> 0) % carrierBankW
      for (let t = 0; t < carrierBankW; t++) {
        const cand = (rawCol + t * 89) % carrierBankW
        if (!claimedLocal[cand]) {
          rawCol = cand
          claimedLocal[cand] = 1
          break
        }
      }

      const patchW = new Int16Array(rf.length)
      const wPosPx = (quantumPos / inkPx) | 0
      for (let i = 0; i < rf.length; i++) {
        patchW[i] = img[rf[i]] > 0 ? wPosPx : -wNegPx
      }

      let curvW = null
      if (hasCurv) {
        const curv = curvList[b]
        let inkCurv = 0
        for (let i = 0; i < cRf.length; i++) if (curv[cRf[i]] > 0) inkCurv++
        const wPosCurv = inkCurv >= 3 ? ((FIB_I32[17] / inkCurv) | 0) : 0
        curvW = new Int16Array(cRf.length)
        for (let i = 0; i < cRf.length; i++) {
          curvW[i] = curv[cRf[i]] > 0 ? wPosCurv : -wNegCurv
        }
      }

      cols.push({ rawCol, patchW, curvW })
    }
    banks[w] = { cols, wave16, waveScale, ecc24 }
  }

  return { classId, banks }
}

/**
 * Compiles 10 specialist tracks into a SINGLE fixed-width `[V x H]` Unified Bus (`bankW = H / 4`):
 *  - `'deconflicted_3136'` / `'deconflicted_6272'`:
 *     1. Even Weyl Relocation (`0, 2, 4, ...`)
 *     2. Rival-Class Odd Packing (`1, 3, 5, ...` placed strictly between different classes)
 *     3. Quantum-Conserved Prototype Coalescing (re-normalizing BOTH `patchW` and `curvW`!)
 *  - `'naive_sum'`: Unrepaired elementwise column addition (`W_0 + ... + W_9`) at `rawCol % 784`.
 */
function buildFixedUnifiedBus(unifiedTracks, p, trackGains = null) {
  const mergeMode = p.mergeMode || 'deconflicted_3136'
  if (mergeMode === 'concat') return null

  const totalH = mergeMode === 'deconflicted_6272' ? 6272 : 3136
  const bankW = (totalH / NUM_WINS) | 0
  const hasCurv = p.qkvActivation !== 'none'
  const quantumPos = FIB_I32[p.quantumFibIdx]
  const inhibBase = FIB_I32[p.inhibFibIdx]
  const compiledBanks = new Array(NUM_WINS)
  let totalBytes = 0

  for (let w = 0; w < NUM_WINS; w++) {
    const rf = RECEPTIVE_FIELDS[w]
    const cRf = CURV_RF_INDICES[w]
    const pLen = rf.length
    const cLen = cRf.length
    const wNegPx = Math.max(13, ((inhibBase * GRID_SIZE) / pLen) | 0)
    const wNegCurv = FIB_I32[6]

    const slotPatch = new Int16Array(pLen * bankW)
    const slotCurv = hasCurv ? new Int16Array(cLen * bankW) : null
    const slotWave = new Int16Array(WIN_LEN * bankW)
    const slotEcc = new Int16Array(24 * bankW)
    const slotCount = new Int16Array(bankW)
    const slotOwner = new Int16Array(bankW).fill(-1)

    totalBytes += slotPatch.byteLength + (slotCurv ? slotCurv.byteLength : 0) + slotWave.byteLength + slotEcc.byteLength

    if (mergeMode === 'naive_sum') {
      const accumPatch = new Int32Array(pLen * bankW)
      const accumCurv = hasCurv ? new Int32Array(cLen * bankW) : null
      const accumWave = new Int32Array(WIN_LEN * bankW)
      const accumEcc = new Int32Array(24 * bankW)

      for (let c = 0; c < 10; c++) {
        const gain = trackGains ? (trackGains[c] | 0) : 1
        if (gain <= 0) continue
        const bank = unifiedTracks[c].banks[w]
        for (const col of bank.cols) {
          const jj = col.rawCol % bankW
          slotCount[jj] = 1
          slotOwner[jj] = slotOwner[jj] === -1 ? c : -2
          for (let i = 0; i < pLen; i++) accumPatch[i * bankW + jj] += col.patchW[i] * gain
          if (hasCurv && col.curvW) {
            for (let i = 0; i < cLen; i++) accumCurv[i * bankW + jj] += col.curvW[i] * gain
          }
          for (let t = 0; t < WIN_LEN; t++) {
            accumWave[t * bankW + jj] += bank.wave16[t] * bank.waveScale * gain
          }
          for (let e = 0; e < 24; e++) {
            accumEcc[e * bankW + jj] += (bank.ecc24[e] > 0 ? 55 : -55) * gain
          }
        }
      }

      const clamp16 = (v) => Math.max(-32767, Math.min(32767, v))
      for (let idx = 0; idx < accumPatch.length; idx++) slotPatch[idx] = clamp16(accumPatch[idx])
      if (hasCurv) {
        for (let idx = 0; idx < accumCurv.length; idx++) slotCurv[idx] = clamp16(accumCurv[idx])
      }
      for (let idx = 0; idx < accumWave.length; idx++) slotWave[idx] = clamp16(accumWave[idx])
      for (let idx = 0; idx < accumEcc.length; idx++) slotEcc[idx] = clamp16(accumEcc[idx])

      compiledBanks[w] = { bankW, slotPatch, slotCurv, slotWave, slotEcc, slotCount, slotOwner }
      continue
    }

    // Deconflicted Fixed-Width Bus (Even Weyl -> Rival Odd -> Quantum-Conserved Prototype Coalescing)
    const accumPatch = new Int32Array(pLen * bankW)
    const accumCurv = hasCurv ? new Int32Array(cLen * bankW) : null
    const accumWave = new Int32Array(WIN_LEN * bankW)
    const accumEcc = new Int32Array(24 * bankW)

    const halfSlots = (bankW / 2) | 0
    const stepHalf = coprimeFibStep(halfSlots)
    const interleaved = []
    let maxL = 0
    for (let c = 0; c < 10; c++) {
      if (unifiedTracks[c].banks[w].cols.length > maxL) {
        maxL = unifiedTracks[c].banks[w].cols.length
      }
    }
    for (let idx = 0; idx < maxL; idx++) {
      for (let c = 0; c < 10; c++) {
        const cols = unifiedTracks[c].banks[w].cols
        if (idx < cols.length) {
          interleaved.push({ c, bank: unifiedTracks[c].banks[w], col: cols[idx] })
        }
      }
    }

    let occupied = 0
    for (let m = 0; m < interleaved.length; m++) {
      const { c, bank, col } = interleaved[m]
      let targetJ = -1

      if (occupied < halfSlots) {
        let s = ((col.rawCol >> 1) + c * stepHalf) % halfSlots
        while (slotCount[s << 1] > 0) s = (s + stepHalf) % halfSlots
        targetJ = s << 1
        occupied++
        slotOwner[targetJ] = c
      } else if (occupied < bankW) {
        let s = ((col.rawCol >> 1) + (c + 5) * stepHalf) % halfSlots
        let fallback = -1
        for (let pr = 0; pr < halfSlots; pr++) {
          const oddJ = (s << 1) + 1
          if (oddJ < bankW && slotCount[oddJ] === 0) {
            if (fallback < 0) fallback = oddJ
            const lCls = slotOwner[oddJ - 1]
            const rCls = oddJ + 1 < bankW ? slotOwner[oddJ + 1] : -1
            if (lCls !== c && rCls !== c) {
              targetJ = oddJ
              break
            }
          }
          s = (s + stepHalf) % halfSlots
        }
        if (targetJ < 0) targetJ = fallback
        occupied++
        slotOwner[targetJ] = c
      } else {
        let bestDot = -2147483648
        targetJ = 0
        for (let jj = 0; jj < bankW; jj++) {
          const cnt = slotCount[jj]
          if (cnt === 0 || slotOwner[jj] !== c) continue
          let dot = 0
          for (let i = 0; i < pLen; i++) {
            dot += Math.imul(col.patchW[i], (accumPatch[i * bankW + jj] / cnt) | 0)
          }
          if (hasCurv && col.curvW) {
            for (let i = 0; i < cLen; i++) {
              dot += Math.imul(col.curvW[i], (accumCurv[i * bankW + jj] / cnt) | 0)
            }
          }
          if (dot > bestDot) {
            bestDot = dot
            targetJ = jj
          }
        }
      }

      slotCount[targetJ]++
      for (let i = 0; i < pLen; i++) accumPatch[i * bankW + targetJ] += col.patchW[i]
      if (hasCurv && col.curvW) {
        for (let i = 0; i < cLen; i++) accumCurv[i * bankW + targetJ] += col.curvW[i]
      }
      for (let t = 0; t < WIN_LEN; t++) {
        accumWave[t * bankW + targetJ] += bank.wave16[t] * bank.waveScale
      }
      for (let e = 0; e < 24; e++) {
        accumEcc[e * bankW + targetJ] += bank.ecc24[e] > 0 ? 55 : -55
      }
    }

    for (let jj = 0; jj < bankW; jj++) {
      const cnt = slotCount[jj]
      if (cnt === 0) continue

      if (cnt === 1) {
        for (let i = 0; i < pLen; i++) slotPatch[i * bankW + jj] = accumPatch[i * bankW + jj]
        if (hasCurv) {
          for (let i = 0; i < cLen; i++) slotCurv[i * bankW + jj] = accumCurv[i * bankW + jj]
        }
        for (let t = 0; t < WIN_LEN; t++) slotWave[t * bankW + jj] = accumWave[t * bankW + jj]
        for (let e = 0; e < 24; e++) slotEcc[e * bankW + jj] = accumEcc[e * bankW + jj]
      } else {
        let posPx = 0
        for (let i = 0; i < pLen; i++) {
          const avg = (accumPatch[i * bankW + jj] / cnt) | 0
          if (avg > 0) posPx += avg
        }
        for (let i = 0; i < pLen; i++) {
          const avg = (accumPatch[i * bankW + jj] / cnt) | 0
          slotPatch[i * bankW + jj] = (avg > 0 && posPx > 0)
            ? Math.max(1, ((avg * quantumPos) / posPx) | 0)
            : (avg < 0 ? Math.max(-wNegPx, avg) : -((wNegPx >> 1) || 1))
        }

        if (hasCurv) {
          let posC = 0
          for (let i = 0; i < cLen; i++) {
            const avg = (accumCurv[i * bankW + jj] / cnt) | 0
            if (avg > 0) posC += avg
          }
          for (let i = 0; i < cLen; i++) {
            const avg = (accumCurv[i * bankW + jj] / cnt) | 0
            slotCurv[i * bankW + jj] = (avg > 0 && posC > 0)
              ? Math.max(1, ((avg * FIB_I32[17]) / posC) | 0)
              : (avg < 0 ? Math.max(-wNegCurv, avg) : -((wNegCurv >> 1) || 1))
          }
        }

        for (let t = 0; t < WIN_LEN; t++) slotWave[t * bankW + jj] = (accumWave[t * bankW + jj] / cnt) | 0
        for (let e = 0; e < 24; e++) slotEcc[e * bankW + jj] = (accumEcc[e * bankW + jj] / cnt) | 0
      }
    }

    compiledBanks[w] = { bankW, slotPatch, slotCurv, slotWave, slotEcc, slotCount, slotOwner }
  }

  return { mergeMode, totalH, banks: compiledBanks, totalBytes }
}

/**
 * Evaluates a compiled Fixed-Width `[V x H]` Unified Bus (`deconflicted_3136`, `deconflicted_6272`, or `naive_sum`).
 */
function evaluateFixedUnifiedBus(fixedBus, params, img28, trackGains = null) {
  const hasCurv = params.qkvActivation !== 'none'
  const curv784 = hasCurv ? extractPooledCurvature784(img28, params.qkvActivation).pooled : null
  const kOrd = params.fibHadamardOrder
  const preShift = kOrd >= 4 ? 7 : 0
  const numPasses = params.kanPasses || 1
  const modesPerPass = numPasses > 1 ? 3 : 7

  const classScores = new Int32Array(10)
  const eccAccum = new Int32Array(24)
  const activeRootIndices = []
  let activeBanks = 0

  for (let w = 0; w < NUM_WINS; w++) {
    const rf = RECEPTIVE_FIELDS[w]
    const cRf = CURV_RF_INDICES[w]
    const { bankW, slotPatch, slotCurv, slotWave, slotEcc, slotCount, slotOwner } = fixedBus.banks[w]

    const prob = new Int32Array(bankW)
    for (let i = 0; i < rf.length; i++) {
      if (img28[rf[i]] > 0) {
        const row = i * bankW
        for (let jj = 0; jj < bankW; jj++) prob[jj] += slotPatch[row + jj]
      }
    }
    if (hasCurv && slotCurv) {
      for (let i = 0; i < cRf.length; i++) {
        if (curv784[cRf[i]] > 0) {
          const row = i * bankW
          for (let jj = 0; jj < bankW; jj++) prob[jj] += slotCurv[row + jj]
        }
      }
    }

    // Apply live track mute mask for pure-owner deconflicted columns
    const activeColMask = new Uint8Array(bankW)
    let anyActive = false
    for (let jj = 0; jj < bankW; jj++) {
      if (slotCount[jj] > 0) {
        const owner = slotOwner[jj]
        const gain = (trackGains && owner >= 0) ? (trackGains[owner] | 0) : 1
        if (gain > 0) {
          prob[jj] = Math.imul(prob[jj], gain)
          activeColMask[jj] = 1
          anyActive = true
        }
      }
    }
    if (!anyActive) continue

    const usedAcrossPasses = new Uint8Array(bankW)
    const winSig = new Int32Array(WIN_LEN)
    let bankFired = false

    for (let pass = 0; pass < numPasses; pass++) {
      let maxP = 0
      for (let jj = 0; jj < bankW; jj++) {
        if (activeColMask[jj] && !usedAcrossPasses[jj] && prob[jj] > maxP) {
          maxP = prob[jj]
        }
      }
      if (maxP <= 0) break
      bankFired = true

      const gate = ((maxP * FIB_I32[11]) / FIB_I32[12]) | 0
      const cands = []
      for (let jj = 0; jj < bankW; jj++) {
        if (activeColMask[jj] && !usedAcrossPasses[jj] && prob[jj] >= gate) {
          cands.push(jj)
        }
      }
      cands.sort((a, b) => prob[b] - prob[a])

      const blocked = new Uint8Array(bankW)
      const knotsY = OCTAVE_KAN_SPLINES_Y[Math.min(pass, OCTAVE_KAN_SPLINES_Y.length - 1)]
      let taken = 0

      for (let k = 0; k < cands.length && taken < modesPerPass; k++) {
        const jj = cands[k]
        if (!blocked[jj]) {
          blocked[jj] = 1
          if (jj > 0) blocked[jj - 1] = 1
          if (jj + 1 < bankW) blocked[jj + 1] = 1
          usedAcrossPasses[jj] = 1
          taken++

          if (w === 0 && activeRootIndices.length < 8) {
            activeRootIndices.push(jj)
          }

          let modeGain = 1
          if (params.useKan) {
            const scaledU = hasCurv ? (((prob[jj] * FIB_I32[17]) / FIB_I32[18]) | 0) : prob[jj]
            modeGain = Math.max(1, evalGoldenKanSpline(scaledU, GOLDEN_KAN_KNOTS_X, knotsY))
          }

          for (let t = 0; t < WIN_LEN; t++) {
            winSig[t] = (winSig[t] + Math.imul(slotWave[t * bankW + jj], modeGain)) | 0
          }
          for (let e = 0; e < 24; e++) {
            eccAccum[e] = (eccAccum[e] + Math.imul(slotEcc[e * bankW + jj], modeGain)) | 0
          }
        }
      }
    }

    if (!bankFired) continue
    activeBanks++

    const winSpectrum = new Int32Array(WIN_LEN)
    if (!params.useKan) {
      for (let t = 0; t < WIN_LEN; t++) winSpectrum[t] = winSig[t] > 0 ? 1 : -1
    } else {
      for (let t = 0; t < WIN_LEN; t++) winSpectrum[t] = winSig[t] >> preShift
    }
    fwhtFibonacciInt32(winSpectrum, kOrd)

    const mags = new Int32Array(10)
    for (let c = 0; c < 10; c++) mags[c] = winSpectrum[c + 1]
    const soft = goldenWindowSoftmax(mags)
    for (let c = 0; c < 10; c++) classScores[c] = (classScores[c] + soft[c]) | 0
  }

  if (activeBanks === 0) {
    return {
      predictedDigit: null,
      scores: classScores,
      goodEnough: false,
      ecc: { ok: false, status: 'SILENT', errorsCorrected: 0, classId: -1 },
      rawEccBits: new Uint8Array(24),
      activeIndices: []
    }
  }

  const rawEccBits = Uint8Array.from(eccAccum, (v) => (v > 0 ? 1 : 0))
  const ecc = GOLAY_BOOK.decodeBits(rawEccBits)

  let hadBest = null
  let hadPeak = 0
  for (let c = 0; c < 10; c++) {
    const allowed = !trackGains || trackGains[c] > 0
    if (allowed && classScores[c] > hadPeak) {
      hadPeak = classScores[c]
      hadBest = c
    }
  }

  const eccAllowed = ecc.ok && (!trackGains || trackGains[ecc.classId] > 0)
  const goodEnough = eccAllowed && hadPeak > 0 && ecc.classId === hadBest
  const predictedDigit = eccAllowed ? ecc.classId : hadBest

  return {
    predictedDigit,
    scores: classScores,
    goodEnough,
    ecc,
    rawEccBits,
    activeIndices: activeRootIndices
  }
}

/**
 * Evaluates the Unified Single-Matrix Multi-RF + Fibonacci-Hadamard + Golay (24,12) ECC pack
 * across all currently unmuted tracks (`trackGains[c] > 0`), dispatching to either the compiled
 * Fixed-Width Bus (`deconflicted_3136`, `deconflicted_6272`, `naive_sum`) or Unbounded Concatenation (`concat`).
 */
function evaluateUnifiedPack(unifiedTracks, params, img28, trackGains = null, fixedBus = null) {
  if (fixedBus) {
    return evaluateFixedUnifiedBus(fixedBus, params, img28, trackGains)
  }

  const hasCurv = params.qkvActivation !== 'none'
  const curv784 = hasCurv ? extractPooledCurvature784(img28, params.qkvActivation).pooled : null
  const kOrd = params.fibHadamardOrder
  const preShift = kOrd >= 4 ? 7 : 0
  const numPasses = params.kanPasses || 1
  const modesPerPass = numPasses > 1 ? 3 : 7

  const classScores = new Int32Array(10)
  const eccAccum = new Int32Array(24)
  const activeRootIndices = []
  let activeBanks = 0

  for (let w = 0; w < NUM_WINS; w++) {
    const rf = RECEPTIVE_FIELDS[w]
    const cRf = CURV_RF_INDICES[w]

    const candidates = []
    let virtualCol = w * 12000
    for (let c = 0; c < 10; c++) {
      const gain = trackGains ? (trackGains[c] | 0) : 1
      if (gain <= 0) continue
      const bank = unifiedTracks[c].banks[w]
      const cols = bank.cols
      for (let idx = 0; idx < cols.length; idx++) {
        const col = cols[idx]
        let u = 0
        const pW = col.patchW
        for (let i = 0; i < rf.length; i++) {
          if (img28[rf[i]] > 0) u += pW[i]
        }
        if (hasCurv && col.curvW) {
          const cW = col.curvW
          for (let i = 0; i < cRf.length; i++) {
            if (curv784[cRf[i]] > 0) u += cW[i]
          }
        }
        candidates.push({
          u: Math.imul(u, gain),
          wave16: bank.wave16,
          waveScale: bank.waveScale,
          ecc24: bank.ecc24,
          virtualCol
        })
        virtualCol += 2
      }
    }

    if (candidates.length === 0) continue
    candidates.sort((a, b) => b.u - a.u)
    if (candidates[0].u <= 0) continue
    activeBanks++

    const winSig = new Int32Array(WIN_LEN)
    let offset = 0

    for (let pass = 0; pass < numPasses; pass++) {
      if (offset >= candidates.length) break
      const passMax = candidates[offset].u
      if (passMax <= 0) break
      const gate = ((passMax * FIB_I32[11]) / FIB_I32[12]) | 0
      const knotsY = OCTAVE_KAN_SPLINES_Y[Math.min(pass, OCTAVE_KAN_SPLINES_Y.length - 1)]

      let taken = 0
      while (offset < candidates.length && taken < modesPerPass) {
        const cand = candidates[offset]
        if (cand.u < gate) break
        offset++
        taken++

        if (w === 0 && activeRootIndices.length < 8) {
          activeRootIndices.push(cand.virtualCol)
        }

        let modeGain = 1
        if (params.useKan) {
          const scaledU = hasCurv
            ? (((cand.u * FIB_I32[17]) / FIB_I32[18]) | 0)
            : cand.u
          modeGain = Math.max(1, evalGoldenKanSpline(scaledU, GOLDEN_KAN_KNOTS_X, knotsY))
        }

        const wScale = cand.waveScale
        for (let t = 0; t < WIN_LEN; t++) {
          winSig[t] = (winSig[t] + Math.imul(Math.imul(cand.wave16[t], wScale), modeGain)) | 0
        }
        for (let e = 0; e < 24; e++) {
          eccAccum[e] = (eccAccum[e] + (cand.ecc24[e] > 0 ? modeGain * 55 : -modeGain * 55)) | 0
        }
      }
    }

    const winSpectrum = new Int32Array(WIN_LEN)
    if (!params.useKan) {
      for (let t = 0; t < WIN_LEN; t++) winSpectrum[t] = winSig[t] > 0 ? 1 : -1
    } else {
      for (let t = 0; t < WIN_LEN; t++) winSpectrum[t] = winSig[t] >> preShift
    }
    fwhtFibonacciInt32(winSpectrum, kOrd)

    const mags = new Int32Array(10)
    for (let c = 0; c < 10; c++) mags[c] = winSpectrum[c + 1]
    const soft = goldenWindowSoftmax(mags)
    for (let c = 0; c < 10; c++) classScores[c] = (classScores[c] + soft[c]) | 0
  }

  if (activeBanks === 0) {
    return {
      predictedDigit: null,
      scores: classScores,
      goodEnough: false,
      ecc: { ok: false, status: 'SILENT', errorsCorrected: 0, classId: -1 },
      rawEccBits: new Uint8Array(24),
      activeIndices: []
    }
  }

  const rawEccBits = Uint8Array.from(eccAccum, (v) => (v > 0 ? 1 : 0))
  const ecc = GOLAY_BOOK.decodeBits(rawEccBits)

  let hadBest = null
  let hadPeak = 0
  for (let c = 0; c < 10; c++) {
    const allowed = !trackGains || trackGains[c] > 0
    if (allowed && classScores[c] > hadPeak) {
      hadPeak = classScores[c]
      hadBest = c
    }
  }

  const eccAllowed = ecc.ok && (!trackGains || trackGains[ecc.classId] > 0)
  const goodEnough = eccAllowed && hadPeak > 0 && ecc.classId === hadBest
  const predictedDigit = eccAllowed ? ecc.classId : hadBest

  return {
    predictedDigit,
    scores: classScores,
    goodEnough,
    ecc,
    rawEccBits,
    activeIndices: activeRootIndices
  }
}

/**
 * Synchronous initial build on mount (`overrideSamples` defaults to 64 for instant first paint,
 * followed by a non-blocking async upgrade to the full 500/digit default configuration).
 */
function buildInitialBrainPack(trainBatches, testBatches, overrideSamples = 64) {
  const p = { ...DEFAULT_TRAIN_PARAMS, samplesPerClass: overrideSamples }
  const t0 = performance.now()

  const unifiedTracks = Array.from({ length: 10 }, (_, d) =>
    trainUnifiedSpecialistTrack(d, trainBatches[d].slice(0, p.samplesPerClass), p)
  )
  const fixedBus = buildFixedUnifiedBus(unifiedTracks, p, null)

  // Compact visual pixel-recall brains (`[784 x 3136]`) for the Master Attractor preview
  const visualBrains = Array.from({ length: 10 }, (_, d) => {
    const bm = new GoldenBoltzmann(GRID_SIZE, 3136, {
      seed: p.seed + d * FIB_I32[12],
      resonantModes: 2
    })
    bm.trainOneShot(trainBatches[d].slice(0, Math.min(96, p.samplesPerClass)), {
      quantumPos: FIB_I32[p.quantumFibIdx],
      inhibQuantum: FIB_I32[p.inhibFibIdx],
      modesPerSample: 1
    })
    return bm
  })

  const elapsedMs = Math.max(1, Math.round(performance.now() - t0))

  let correct = 0
  let total = 0
  let verCorrect = 0
  let verTotal = 0
  for (let d = 0; d < 10; d++) {
    for (const img of testBatches[d]) {
      const res = evaluateUnifiedPack(unifiedTracks, p, img, null, fixedBus)
      if (res.predictedDigit === d) correct++
      if (res.goodEnough) {
        verTotal++
        if (res.predictedDigit === d) verCorrect++
      }
      total++
    }
  }

  return {
    architecture: 'unified',
    unifiedTracks,
    fixedBus,
    brains: visualBrains,
    params: p,
    elapsedMs,
    testAccPct: ((correct / total) * 100).toFixed(1),
    verifiedAccPct: verTotal > 0 ? ((verCorrect / verTotal) * 100).toFixed(1) : '0.0'
  }
}

export default function App() {
  const drawCanvasRef = useRef(null)
  const inputMiniRef = useRef(null)
  const auxMiniRef = useRef(null)
  const dialogRef = useRef(null)
  const cancelTrainRef = useRef(false)
  const userAppliedRef = useRef(false)
  const pointerStateRef = useRef({ active: false, lastX: 0, lastY: 0, erasing: false })
  const sampleCycleRef = useRef(new Int32Array(10))

  const { trainBatches, testBatches } = useMemo(() => getCompactRealMnist(), [])

  const [activePack, setActivePack] = useState(() => buildInitialBrainPack(trainBatches, testBatches, 64))
  const [bootUpgrading, setBootUpgrading] = useState(true)

  const [brushRadius, setBrushRadius] = useState(10)
  const [toolMode, setToolMode] = useState('draw')
  const [autoCenter, setAutoCenter] = useState(true)
  const [auxPreviewMode, setAuxPreviewMode] = useState('curv') // 'curv' | 'recall'
  const [trackGains, setTrackGains] = useState(() => Array(10).fill(1))
  const [binaryInput, setBinaryInput] = useState(() => new Uint8Array(GRID_SIZE))
  const [inkCount, setInkCount] = useState(0)

  // Train Brains popup modal state initialized to verified optimal defaults (500/digit, ReLU Cone, 4181 quanta, 3-Pass KAN)
  const [draftParams, setDraftParams] = useState(() => ({ ...DEFAULT_TRAIN_PARAMS }))
  const [trainStatus, setTrainStatus] = useState({ running: false, pct: 0, stepText: '' })
  const [candidatePack, setCandidatePack] = useState(null)

  // Non-blocking mount upgrade to full 500/digit default brain pack
  useEffect(() => {
    let cancelled = false
    const upgradeDefaultPack = async () => {
      const p = { ...DEFAULT_TRAIN_PARAMS }
      const t0 = performance.now()
      const unifiedTracks = new Array(10)
      const visualBrains = new Array(10)
      const quantumPos = FIB_I32[p.quantumFibIdx]
      const inhibQuantum = FIB_I32[p.inhibFibIdx]

      for (let d = 0; d < 10; d++) {
        await nextFrame()
        if (cancelled || userAppliedRef.current) return
        const slice = trainBatches[d].slice(0, p.samplesPerClass)
        unifiedTracks[d] = trainUnifiedSpecialistTrack(d, slice, p)
        const vBm = new GoldenBoltzmann(GRID_SIZE, 3136, {
          seed: p.seed + d * FIB_I32[12],
          resonantModes: 2
        })
        vBm.trainOneShot(slice.slice(0, Math.min(96, p.samplesPerClass)), {
          quantumPos,
          inhibQuantum,
          modesPerSample: 1
        })
        visualBrains[d] = vBm
      }

      await nextFrame()
      if (cancelled || userAppliedRef.current) return
      const fixedBus = buildFixedUnifiedBus(unifiedTracks, p, null)

      await nextFrame()
      if (cancelled || userAppliedRef.current) return
      let correct = 0
      let total = 0
      let verCorrect = 0
      let verTotal = 0
      for (let d = 0; d < 10; d++) {
        for (const img of testBatches[d]) {
          const res = evaluateUnifiedPack(unifiedTracks, p, img, null, fixedBus)
          if (res.predictedDigit === d) correct++
          if (res.goodEnough) {
            verTotal++
            if (res.predictedDigit === d) verCorrect++
          }
          total++
        }
      }
      if (cancelled || userAppliedRef.current) return

      setActivePack({
        architecture: 'unified',
        unifiedTracks,
        fixedBus,
        brains: visualBrains,
        params: p,
        elapsedMs: Math.max(1, Math.round(performance.now() - t0)),
        testAccPct: ((correct / total) * 100).toFixed(1),
        verifiedAccPct: verTotal > 0 ? ((verCorrect / verTotal) * 100).toFixed(1) : '0.0'
      })
      setBootUpgrading(false)
    }

    upgradeDefaultPack()
    return () => {
      cancelled = true
    }
  }, [trainBatches, testBatches])

  // Safari fallback for <dialog closedby="any"> light-dismiss
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const onBackdropClick = (event) => {
        if (event.target !== dialog) return
        const rect = dialog.getBoundingClientRect()
        const inside = (
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width
        )
        if (!inside) {
          cancelTrainRef.current = true
          dialog.close()
        }
      }
      dialog.addEventListener('click', onBackdropClick)
      return () => dialog.removeEventListener('click', onBackdropClick)
    }
  }, [])

  const masterBM = useMemo(() => {
    if (activePack.params.mergeMode === 'naive_sum') {
      return GoldenBoltzmann.superpose(activePack.brains, trackGains)
    }
    return GoldenBoltzmann.superposeDeconflicted(activePack.brains, { trackGains })
  }, [activePack.brains, activePack.params.mergeMode, trackGains])

  const liveFixedBus = useMemo(() => {
    if (activePack.architecture !== 'unified' || !activePack.unifiedTracks) return null
    if (activePack.params.mergeMode === 'naive_sum') {
      const allActive = trackGains.every((g) => g > 0)
      return allActive
        ? activePack.fixedBus
        : buildFixedUnifiedBus(activePack.unifiedTracks, activePack.params, trackGains)
    }
    return activePack.fixedBus
  }, [activePack, trackGains])

  const clearCanvas = useCallback(() => {
    const canvas = drawCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#05080f'
    ctx.fillRect(0, 0, DRAW_SIZE, DRAW_SIZE)
    setBinaryInput(new Uint8Array(GRID_SIZE))
    setInkCount(0)
  }, [])

  const syncFromCanvas = useCallback((centerFlag = autoCenter) => {
    const canvas = drawCanvasRef.current
    if (!canvas) return
    const { binary, inkCount: cnt } = extractBinary28x28(canvas, centerFlag)
    setBinaryInput(binary)
    setInkCount(cnt)
  }, [autoCenter])

  const paintSampleOntoPad = useCallback((sample28) => {
    const canvas = drawCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#05080f'
    ctx.fillRect(0, 0, DRAW_SIZE, DRAW_SIZE)
    ctx.fillStyle = '#f8fafc'
    for (let y = 0; y < GRID_DIM; y++) {
      for (let x = 0; x < GRID_DIM; x++) {
        if (sample28[y * GRID_DIM + x] > 0) {
          ctx.beginPath()
          ctx.arc(x * 10 + 5, y * 10 + 5, 5.6, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }
    const copy = new Uint8Array(sample28)
    let cnt = 0
    for (let i = 0; i < GRID_SIZE; i++) cnt += copy[i]
    setBinaryInput(copy)
    setInkCount(cnt)
  }, [])

  useEffect(() => {
    if (testBatches?.[7]?.[0]) {
      paintSampleOntoPad(testBatches[7][0])
    } else {
      clearCanvas()
    }
  }, [testBatches, paintSampleOntoPad, clearCanvas])

  const handleToggleAutoCenter = (e) => {
    const next = e.target.checked
    setAutoCenter(next)
    syncFromCanvas(next)
  }

  const injectSaltPepperNoise = () => {
    const canvas = drawCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    const noisy = new Uint8Array(binaryInput)
    let state = (Date.now() | 0) || 144
    for (let i = 0; i < GRID_SIZE; i++) {
      state = (state + 0x9E3779B9) | 0
      let z = state
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b)
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35)
      const u = (z ^ (z >>> 16)) >>> 0
      if ((u % 100) < 12) {
        noisy[i] ^= 1
        const gx = i % GRID_DIM
        const gy = (i / GRID_DIM) | 0
        ctx.fillStyle = noisy[i] ? '#f8fafc' : '#05080f'
        ctx.fillRect(gx * 10 + 1, gy * 10 + 1, 8, 8)
      }
    }
    let cnt = 0
    for (let i = 0; i < GRID_SIZE; i++) cnt += noisy[i]
    setBinaryInput(noisy)
    setInkCount(cnt)
  }

  const getLocalCoords = (e) => {
    const rect = drawCanvasRef.current.getBoundingClientRect()
    return {
      x: (e.clientX - rect.left) * (DRAW_SIZE / rect.width),
      y: (e.clientY - rect.top) * (DRAW_SIZE / rect.height)
    }
  }

  const strokeSegment = (x0, y0, x1, y1, erasing) => {
    const canvas = drawCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    ctx.save()
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = brushRadius * 2
    ctx.strokeStyle = erasing ? '#05080f' : '#f8fafc'
    ctx.fillStyle = erasing ? '#05080f' : '#f8fafc'
    ctx.beginPath()
    ctx.moveTo(x0, y0)
    ctx.lineTo(x1, y1)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(x1, y1, brushRadius, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  const handlePointerDown = (e) => {
    e.preventDefault()
    const canvas = drawCanvasRef.current
    if (!canvas) return
    canvas.setPointerCapture(e.pointerId)
    const { x, y } = getLocalCoords(e)
    const erasing = toolMode === 'erase' || e.button === 2
    pointerStateRef.current = { active: true, lastX: x, lastY: y, erasing }
    strokeSegment(x, y, x, y, erasing)
    syncFromCanvas()
  }

  const handlePointerMove = (e) => {
    if (!pointerStateRef.current.active) return
    const { x, y } = getLocalCoords(e)
    const { lastX, lastY, erasing } = pointerStateRef.current
    strokeSegment(lastX, lastY, x, y, erasing)
    pointerStateRef.current.lastX = x
    pointerStateRef.current.lastY = y
    syncFromCanvas()
  }

  const handlePointerUp = (e) => {
    if (!pointerStateRef.current.active) return
    pointerStateRef.current.active = false
    try {
      drawCanvasRef.current?.releasePointerCapture(e.pointerId)
    } catch {
      // Ignore
    }
    syncFromCanvas()
  }

  const inference = useMemo(() => {
    if (inkCount === 0) {
      return {
        hasInk: false,
        predictedDigit: null,
        scores: new Int32Array(10),
        recon: new Uint8Array(GRID_SIZE),
        curvMagMap: new Int32Array(GRID_SIZE),
        activeIndices: [],
        zeckBits: 0,
        ecc: null,
        rawEccBits: null,
        goodEnough: false
      }
    }

    const curvAct = activePack.params.qkvActivation !== 'none'
      ? activePack.params.qkvActivation
      : 'golden_softmax'
    const curvMagMap = computeWeightlessSelfAttention(binaryInput, {
      activation: curvAct,
      passes: 1
    }).magMap

    const settled = masterBM.settle(binaryInput, 1)

    if (activePack.architecture === 'unified' && activePack.unifiedTracks) {
      const uni = evaluateUnifiedPack(
        activePack.unifiedTracks,
        activePack.params,
        binaryInput,
        trackGains,
        liveFixedBus
      )
      const gBig = GoldenBoltzmann.hiddenToBigInt(settled.hidden)
      const zeckBits = gBig > 0n ? gBig.toString(2).length : 0

      return {
        hasInk: true,
        predictedDigit: uni.predictedDigit,
        scores: uni.scores,
        recon: settled.result,
        curvMagMap,
        activeIndices: settled.activeIndices,
        zeckBits,
        ecc: uni.ecc,
        rawEccBits: uni.rawEccBits,
        goodEnough: uni.goodEnough
      }
    }

    const scores = new Int32Array(10)
    let bestDigit = null
    let bestScore = -2147483648
    for (let c = 0; c < 10; c++) {
      const s = activePack.brains[c].resonanceScore(binaryInput)
      scores[c] = s
      if (trackGains[c] > 0 && s > bestScore) {
        bestScore = s
        bestDigit = c
      }
    }

    const gBig = GoldenBoltzmann.hiddenToBigInt(settled.hidden)
    const zeckBits = gBig > 0n ? gBig.toString(2).length : 0

    return {
      hasInk: true,
      predictedDigit: bestDigit,
      scores,
      recon: settled.result,
      curvMagMap,
      activeIndices: settled.activeIndices,
      zeckBits,
      ecc: null,
      rawEccBits: null,
      goodEnough: false
    }
  }, [binaryInput, inkCount, activePack, masterBM, liveFixedBus, trackGains])

  useEffect(() => {
    paintBinary28Canvas(inputMiniRef.current, binaryInput, '#58a6ff')
    if (auxPreviewMode === 'curv') {
      paintCurvature28Canvas(auxMiniRef.current, binaryInput, inference.curvMagMap)
    } else {
      paintBinary28Canvas(auxMiniRef.current, inference.recon, '#7ee787')
    }
  }, [binaryInput, inference.recon, inference.curvMagMap, auxPreviewMode])

  const toggleTrackMute = (digit) => {
    setTrackGains((prev) => {
      const next = prev.slice()
      next[digit] = next[digit] > 0 ? 0 : 1
      return next
    })
  }

  const soloTrack = (digit) => {
    setTrackGains((prev) => {
      const isAlreadySolo = prev[digit] === 1 && prev.every((g, i) => (i === digit ? g === 1 : g === 0))
      if (isAlreadySolo) return Array(10).fill(1)
      return prev.map((_, i) => (i === digit ? 1 : 0))
    })
  }

  const barPercentages = useMemo(() => {
    if (!inference.hasInk) return Array(10).fill(0)
    let minS = Infinity
    let maxS = -Infinity
    for (let c = 0; c < 10; c++) {
      const s = inference.scores[c]
      if (s < minS) minS = s
      if (s > maxS) maxS = s
    }
    if (maxS === minS) return Array.from({ length: 10 }, (_, c) => (inference.scores[c] > 0 ? 100 : 0))
    const span = Math.max(1, maxS - minS)
    return Array.from({ length: 10 }, (_, c) => {
      if (activePack.architecture === 'unified' && inference.scores[c] <= 0) return 0
      return Math.max(4, Math.round(((inference.scores[c] - minS) / span) * 100))
    })
  }, [inference, activePack.architecture])

  // --- Train Brains Modal Handlers ---
  const openTrainModal = () => {
    cancelTrainRef.current = false
    setDraftParams(
      bootUpgrading
        ? { ...DEFAULT_TRAIN_PARAMS }
        : { ...activePack.params }
    )
    setCandidatePack(null)
    setTrainStatus({ running: false, pct: 0, stepText: '' })
    dialogRef.current?.showModal()
  }

  const closeTrainModal = () => {
    cancelTrainRef.current = true
    setTrainStatus({ running: false, pct: 0, stepText: '' })
    dialogRef.current?.close()
  }

  const runTrainAndBenchmark = async () => {
    cancelTrainRef.current = false
    setCandidatePack(null)
    const p = { ...draftParams }
    const modes = FIB_I32[p.modesFibIdx]
    const quantumPos = FIB_I32[p.quantumFibIdx]
    const inhibQuantum = FIB_I32[p.inhibFibIdx]

    setTrainStatus({ running: true, pct: 3, stepText: 'Preparing MNIST batches & carrier matrices...' })
    await nextFrame()

    const tStart = performance.now()

    if (p.architecture === 'unified') {
      const unifiedTracks = new Array(10)
      const visualBrains = new Array(10)

      for (let d = 0; d < 10; d++) {
        if (cancelTrainRef.current) return
        setTrainStatus({
          running: true,
          pct: 5 + d * 5,
          stepText: `Imprinting Unified Track [${d}] (${p.samplesPerClass} digits, Q=K=V=${p.qkvActivation})...`
        })
        await nextFrame()
        if (cancelTrainRef.current) return

        const slice = trainBatches[d].slice(0, p.samplesPerClass)
        unifiedTracks[d] = trainUnifiedSpecialistTrack(d, slice, p)

        const vBm = new GoldenBoltzmann(GRID_SIZE, 3136, {
          seed: (p.seed | 0) + d * FIB_I32[12],
          resonantModes: 2
        })
        vBm.trainOneShot(slice.slice(0, Math.min(96, p.samplesPerClass)), {
          quantumPos,
          inhibQuantum,
          modesPerSample: 1
        })
        visualBrains[d] = vBm
      }

      if (cancelTrainRef.current) return
      setTrainStatus({
        running: true,
        pct: 60,
        stepText: `Merging 10 specialist tracks (${p.mergeMode})...`
      })
      await nextFrame()
      if (cancelTrainRef.current) return

      const fixedBus = buildFixedUnifiedBus(unifiedTracks, p, null)

      setTrainStatus({
        running: true,
        pct: 72,
        stepText: `Benchmarking on ${TEST_PER_CLASS * 10} unseen t10k digits (Clean & Occluded+Noise)...`
      })
      await nextFrame()
      if (cancelTrainRef.current) return

      let unseenCorrect = 0
      let unseenTotal = 0
      let verifiedTotal = 0
      let verifiedCorrect = 0
      let eccRepairedSaves = 0
      let occludedHits = 0
      const perClassPct = new Array(10)

      for (let d = 0; d < 10; d++) {
        if (cancelTrainRef.current) return
        let cHit = 0
        const list = testBatches[d]
        for (let k = 0; k < list.length; k++) {
          const img = list[k]
          const res = evaluateUnifiedPack(unifiedTracks, p, img, null, fixedBus)
          if (res.predictedDigit === d) {
            cHit++
            unseenCorrect++
          }
          if (res.ecc?.status === 'CORRECTED' && res.ecc.classId === d) {
            eccRepairedSaves++
          }
          if (res.goodEnough) {
            verifiedTotal++
            if (res.predictedDigit === d) verifiedCorrect++
          }

          const occ = corruptDigit(img, { flipPercent: 8, occludeBand: true, seed: 300 + d * 31 + k })
          if (evaluateUnifiedPack(unifiedTracks, p, occ, null, fixedBus).predictedDigit === d) {
            occludedHits++
          }
          unseenTotal++
        }
        perClassPct[d] = Math.round((cHit / list.length) * 100)
        setTrainStatus({
          running: true,
          pct: 74 + Math.round(((d + 1) / 10) * 24),
          stepText: `Validating unseen class [${d}] (${cHit}/${list.length})...`
        })
        await nextFrame()
      }

      const elapsedMs = Math.max(1, Math.round(performance.now() - tStart))
      let totalActiveBytes = 0
      if (fixedBus) {
        totalActiveBytes = fixedBus.totalBytes
      } else {
        for (let c = 0; c < 10; c++) {
          for (let w = 0; w < NUM_WINS; w++) {
            for (const col of unifiedTracks[c].banks[w].cols) {
              totalActiveBytes += col.patchW.byteLength + (col.curvW ? col.curvW.byteLength : 0)
            }
          }
        }
      }
      const memMB = (totalActiveBytes / (1024 * 1024)).toFixed(1)
      const unseenPct = ((unseenCorrect / unseenTotal) * 100).toFixed(1)
      const verifiedPct = verifiedTotal > 0 ? ((verifiedCorrect / verifiedTotal) * 100).toFixed(1) : '0.0'
      const occludedPct = ((occludedHits / unseenTotal) * 100).toFixed(1)

      setCandidatePack({
        architecture: 'unified',
        unifiedTracks,
        fixedBus,
        brains: visualBrains,
        params: p,
        elapsedMs,
        testAccPct: unseenPct,
        verifiedAccPct: verifiedPct,
        report: {
          mode: 'unified',
          unseenCorrect,
          unseenTotal,
          unseenPct,
          verifiedCorrect,
          verifiedTotal,
          verifiedPct,
          occludedHits,
          occludedPct,
          eccRepairedSaves,
          perClassPct,
          elapsedMs,
          memMB
        }
      })
      setTrainStatus({ running: false, pct: 100, stepText: 'Complete' })
      return
    }

    // Classic 10 Separate Brains Mode
    const newBrains = new Array(10)
    for (let d = 0; d < 10; d++) {
      if (cancelTrainRef.current) return
      setTrainStatus({
        running: true,
        pct: 8 + d * 6,
        stepText: `Imprinting Specialist Brain [${d}] (${p.samplesPerClass} digits, H=${p.hiddenSize})...`
      })
      await nextFrame()
      if (cancelTrainRef.current) return

      const slice = trainBatches[d].slice(0, p.samplesPerClass)
      const bm = new GoldenBoltzmann(GRID_SIZE, p.hiddenSize, {
        seed: (p.seed | 0) + d * FIB_I32[12],
        resonantModes: modes
      })
      bm.trainOneShot(slice, {
        quantumPos,
        inhibQuantum,
        modesPerSample: modes
      })
      for (let ep = 0; ep < p.cdEpochs; ep++) {
        bm.trainCD(slice, { stepGain: FIB_I32[6], topK: modes })
      }
      newBrains[d] = bm
    }

    if (cancelTrainRef.current) return
    setTrainStatus({
      running: true,
      pct: 76,
      stepText: `Merging W_master (${p.mergeMode === 'naive_sum' ? 'Naive Sum' : 'Deconflicted'}) & benchmarking...`
    })
    await nextFrame()
    if (cancelTrainRef.current) return

    const testMaster = p.mergeMode === 'naive_sum'
      ? GoldenBoltzmann.superpose(newBrains)
      : GoldenBoltzmann.superposeDeconflicted(newBrains)
    let recallIoUSum = 0
    for (let d = 0; d < 10; d++) {
      const proto = trainBatches[d][0]
      const recon = testMaster.settle(proto, 1).result
      recallIoUSum += computeIoU(recon, proto).iou
    }

    let unseenCorrect = 0
    let unseenTotal = 0
    let occludedHits = 0
    const perClassPct = new Array(10)
    for (let d = 0; d < 10; d++) {
      let cHit = 0
      const list = testBatches[d]
      for (let k = 0; k < list.length; k++) {
        const img = list[k]
        if (GoldenBoltzmann.classify(newBrains, img).predictedClass === d) {
          cHit++
          unseenCorrect++
        }
        const occ = corruptDigit(img, { flipPercent: 8, occludeBand: true, seed: 300 + d * 31 + k })
        if (GoldenBoltzmann.classify(newBrains, occ).predictedClass === d) {
          occludedHits++
        }
        unseenTotal++
      }
      perClassPct[d] = Math.round((cHit / list.length) * 100)
    }

    const elapsedMs = Math.max(1, Math.round(performance.now() - tStart))
    const memMB = ((10 * GRID_SIZE * p.hiddenSize * 4) / (1024 * 1024)).toFixed(1)
    const unseenPct = ((unseenCorrect / unseenTotal) * 100).toFixed(1)

    setCandidatePack({
      architecture: 'classic',
      unifiedTracks: null,
      fixedBus: null,
      brains: newBrains,
      params: p,
      elapsedMs,
      testAccPct: unseenPct,
      verifiedAccPct: null,
      report: {
        mode: 'classic',
        unseenCorrect,
        unseenTotal,
        unseenPct,
        masterIoUPct: ((recallIoUSum / 10) * 100).toFixed(1),
        occludedHits,
        occludedPct: ((occludedHits / unseenTotal) * 100).toFixed(1),
        perClassPct,
        elapsedMs,
        memMB
      }
    })
    setTrainStatus({ running: false, pct: 100, stepText: 'Complete' })
  }

  const applyCandidateBrain = () => {
    if (!candidatePack) return
    userAppliedRef.current = true
    setBootUpgrading(false)
    setActivePack({
      architecture: candidatePack.architecture,
      unifiedTracks: candidatePack.unifiedTracks,
      fixedBus: candidatePack.fixedBus ?? null,
      brains: candidatePack.brains,
      params: candidatePack.params,
      elapsedMs: candidatePack.elapsedMs,
      testAccPct: candidatePack.testAccPct,
      verifiedAccPct: candidatePack.verifiedAccPct
    })
    dialogRef.current?.close()
  }

  const activeTrackCount = trackGains.filter((g) => g > 0).length
  const totalActiveSamples = activePack.params.samplesPerClass * 10
  const mergeBadgeText = activePack.params.mergeMode === 'naive_sum'
    ? 'Naive Sum'
    : activePack.params.mergeMode === 'concat'
      ? 'Concat Bus'
      : activePack.params.mergeMode === 'deconflicted_6272'
        ? 'Deconflicted H=6272'
        : 'Deconflicted H=3136'

  return (
    <div className="gbm-shell" onContextMenu={(e) => e.preventDefault()}>
      <div className="gbm-header">
        <div className="gbm-title-group">
          <h2>
            Golden Boltzmann Unified Classifier &middot; Hadamard + KAN + Golay ECC{' '}
            <HelpTip id="tip-main-overview" title="Pure-Integer Golden Boltzmann System">
              Classifies handwritten digits using <strong>100% discrete 32-bit integers</strong> (zero floats, zero{' '}
              <code>Math.exp</code>, zero backpropagation). Specialist digit matrices are imprinted in one shot and
              merged into <strong>one fixed-width unified matrix</strong> via Deconflicted Rival Packing and
              Quantum-Conserved Coalescing, operating in tandem with Golden <code>[5,3]</code> Fibonacci&ndash;Hadamard
              windows, 3-pass Octave Golden-KAN splines, weightless <code>Q=K=V=X</code> ReLU-cone curvature, and
              24-bit Golay <code>(24,12)</code> ECC.
            </HelpTip>
          </h2>
          <p className="gbm-subtitle">
            Draw any digit (0&ndash;9) &middot; Up to 500 MNIST samples/digit (5,000 total) &middot; Zero floats
          </p>
        </div>
        <div className="gbm-badges">
          <span className="gbm-pill gbm-pill-gold">
            {activePack.architecture === 'unified' ? mergeBadgeText : '10 Separate Brains'}:{' '}
            {bootUpgrading ? 'Loading 5,000 Digits...' : `${totalActiveSamples} Digits`} &middot; t10k {activePack.testAccPct}%
            {activePack.verifiedAccPct ? ` (ECC ${activePack.verifiedAccPct}%)` : ''}
          </span>
          <span className="gbm-pill">
            Tracks: {activeTrackCount}/10 &middot; {activePack.params.qkvActivation === 'none' ? 'Pixels' : `Q=K=V (${activePack.params.qkvActivation})`} &middot; k={activePack.params.fibHadamardOrder}
          </span>
        </div>
      </div>

      <div className="gbm-grid">
        {/* COLUMN 1: Interactive Drawing Canvas */}
        <div className="gbm-panel">
          <div className="gbm-panel-label">
            <span className="gbm-label-left">
              1. Draw Input Digit
              <HelpTip id="tip-draw-pad" title="Interactive 280x280 Drawing Pad">
                Left-drag to draw ink; right-drag (or click <strong>Erase</strong>) to erase. Strokes are quantized
                into a pure binary <code>28&times;28</code> (<code>784</code>-bit) grid on every pointer move.
              </HelpTip>
            </span>
            <span>{inkCount} / 784 px</span>
          </div>

          <div className="gbm-draw-wrap">
            <canvas
              ref={drawCanvasRef}
              width={DRAW_SIZE}
              height={DRAW_SIZE}
              className="gbm-draw-canvas"
              aria-label="Draw a handwritten digit from 0 to 9"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            />

            <div className="gbm-toolbar">
              <button
                type="button"
                className={`gbm-btn ${toolMode === 'draw' ? 'active' : ''}`}
                onClick={() => setToolMode('draw')}
              >
                Draw
              </button>
              <button
                type="button"
                className={`gbm-btn ${toolMode === 'erase' ? 'active' : ''}`}
                onClick={() => setToolMode('erase')}
              >
                Erase
              </button>
              <button
                type="button"
                className={`gbm-btn ${brushRadius === 7 ? 'active' : ''}`}
                onClick={() => setBrushRadius(7)}
                title="Thin stroke"
              >
                Thin
              </button>
              <button
                type="button"
                className={`gbm-btn ${brushRadius === 10 ? 'active' : ''}`}
                onClick={() => setBrushRadius(10)}
                title="Medium stroke"
              >
                Med
              </button>
              <button
                type="button"
                className="gbm-btn"
                onClick={injectSaltPepperNoise}
              >
                +12% Noise
              </button>
              <HelpTip id="tip-noise-btn" title="Golden Weyl Salt-and-Pepper Noise">
                Flips ~12% of all 784 pixels using the deterministic integer Golden Weyl sequence (
                <code>0x9E3779B9</code>). Demonstrates how the 4&times;16 receptive-field windows and 24-bit Golay{' '}
                <code>(24,12)</code> ECC repair corrupted bits.
              </HelpTip>
              <button
                type="button"
                className="gbm-btn gbm-btn-danger"
                onClick={clearCanvas}
              >
                Clear
              </button>
            </div>

            <div className="gbm-checkbox-row">
              <span className="gbm-label-left">
                <label htmlFor="gbm-autocenter-chk">
                  <input
                    id="gbm-autocenter-chk"
                    type="checkbox"
                    checked={autoCenter}
                    onChange={handleToggleAutoCenter}
                  />
                  Auto-Center (MNIST 20&times;20 CoM)
                </label>
                <HelpTip id="tip-autocenter" title="MNIST Bounding-Box & Center-of-Mass">
                  Real MNIST digits are size-normalized into a <code>20&times;20</code> box and shifted so their pixel
                  center-of-mass sits at <code>(14, 14)</code>. Uncheck this to test raw translation sensitivity when
                  drawing tiny or corner-shifted digits.
                </HelpTip>
              </span>
            </div>

            <div className="gbm-sample-strip">
              <div className="gbm-sample-caption">
                Or load an unseen real <code>t10k</code> MNIST test digit (click repeatedly to cycle 25 writers/digit):{' '}
                <HelpTip id="tip-t10k-strip" title="Held-Out Unseen t10k Test Digits">
                  Loads genuine human handwritten digits from the official MNIST <code>t10k</code> test set that were{' '}
                  <strong>never</strong> included in the 5,000-digit training pool. Clicking a digit button repeatedly
                  cycles through 25 different unseen writers.
                </HelpTip>
              </div>
              <div className="gbm-digit-btns">
                {Array.from({ length: 10 }, (_, d) => (
                  <button
                    key={d}
                    type="button"
                    className="gbm-digit-btn"
                    onClick={() => {
                      const list = testBatches[d]
                      const idx = sampleCycleRef.current[d] % list.length
                      sampleCycleRef.current[d] = idx + 1
                      paintSampleOntoPad(list[idx])
                    }}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* COLUMN 2: Prediction + Golay ECC Verifier + Curvature / Attractor Preview */}
        <div className="gbm-panel">
          <div className="gbm-panel-label">
            <span className="gbm-label-left">
              2. Readout &amp; ECC Verifier
              <HelpTip id="tip-readout-panel" title="Pattern-Completion Readout & Golay ECC">
                In <strong>Unified</strong> mode, <code>[Pixels || 000&hellip;0]</code> enters one unified matrix to
                reconstruct both a <code>4&times;16</code> Hadamard strip and a 24-bit Dodecahedral Golay{' '}
                <code>(24, 12, d=8)</code> codeword. The Golay syndrome LUT deterministically repairs up to 3 bit flips
                and flags ambiguous inputs when <code>&ge;4</code> bits conflict.
              </HelpTip>
            </span>
            <span>Int32</span>
          </div>

          <div className="gbm-prediction-card">
            <div className={`gbm-pred-digit ${inference.predictedDigit === null ? 'empty' : ''}`}>
              {inference.predictedDigit === null ? '–' : inference.predictedDigit}
            </div>
            <div className="gbm-pred-meta">
              <div className="gbm-pred-headline">
                {inference.predictedDigit === null
                  ? 'Draw a digit to classify'
                  : `Predicted Class: ${inference.predictedDigit}`}
              </div>
              <div className="gbm-pred-sub">
                {inference.predictedDigit === null
                  ? 'Waiting for foreground ink...'
                  : activePack.architecture === 'unified'
                    ? `Windowed FWHT Score: +${inference.scores[inference.predictedDigit]} Fib-votes`
                    : `Peak Resonance: ${inference.scores[inference.predictedDigit]} quanta`}
              </div>

              {inference.hasInk && activePack.architecture === 'unified' && inference.ecc && (
                <div>
                  {inference.goodEnough && inference.ecc.status === 'EXACT' && (
                    <span className="gbm-ecc-badge gbm-ecc-exact">
                      &#10003; Golay ECC Verified (0 bit flips)
                    </span>
                  )}
                  {inference.goodEnough && inference.ecc.status === 'CORRECTED' && (
                    <span className="gbm-ecc-badge gbm-ecc-repaired">
                      &#9889; Golay Repaired ({inference.ecc.errorsCorrected} bit{inference.ecc.errorsCorrected === 1 ? '' : 's'} fixed)
                    </span>
                  )}
                  {!inference.goodEnough && (
                    <span className="gbm-ecc-badge gbm-ecc-warn">
                      &#9888; Unverified ({inference.ecc.status === 'UNCORRECTABLE' ? '4+ bit flips' : 'Hadamard/ECC split'})
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="gbm-mini-pair">
            <div className="gbm-mini-box">
              <div className="gbm-mini-title">
                Quantized 28&times;28{' '}
                <HelpTip id="tip-quant-mini" title="Binary 28x28 Visible Vector">
                  Exact <code>784</code>-bit visible vector fed into the integer Boltzmann synapse rows (<code>1</code>{' '}
                  = ink, <code>0</code> = background).
                </HelpTip>
              </div>
              <canvas
                ref={inputMiniRef}
                width={GRID_DIM}
                height={GRID_DIM}
                className="gbm-mini-canvas"
              />
            </div>
            <div className="gbm-mini-box">
              <div className="gbm-mini-title" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <div className="gbm-mini-toggle-bar">
                  <button
                    type="button"
                    className={`gbm-mini-tab ${auxPreviewMode === 'curv' ? 'active' : ''}`}
                    onClick={() => setAuxPreviewMode('curv')}
                  >
                    Q=K=V |x&prime;&prime;|
                  </button>
                  <button
                    type="button"
                    className={`gbm-mini-tab ${auxPreviewMode === 'recall' ? 'active' : ''}`}
                    onClick={() => setAuxPreviewMode('recall')}
                  >
                    Recall
                  </button>
                </div>
                <HelpTip id="tip-aux-mini" title="Q=K=V Curvature vs. Master Attractor">
                  <strong>Q=K=V |x&prime;&prime;|</strong>: Parameter-free 4D integer torus self-attention (
                  <code>Attn(X) &minus; X</code>). Straight segments cancel 1st derivatives to exact <code>0</code>{' '}
                  (dark), isolating corners, bends, and stroke endpoints in gold.
                  <br />
                  <br />
                  <strong>Recall</strong>: Pixel reconstruction from the superposed visual attractor matrix{' '}
                  <i>W</i><sub>master</sub>.
                </HelpTip>
              </div>
              <canvas
                ref={auxMiniRef}
                width={GRID_DIM}
                height={GRID_DIM}
                className="gbm-mini-canvas"
              />
            </div>
          </div>

          <div className="gbm-zeck-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>
                <strong>Zeckendorf <i>G</i><sub>hidden</sub>:</strong>{' '}
                {inference.zeckBits > 0 ? `${inference.zeckBits.toLocaleString()} bits` : '0 bits'}
              </span>
              <HelpTip id="tip-zeck-box" title="Zeckendorf GoldenDorf & 24b Golay Codeword">
                Lateral inhibition enforces <code>h[j] &middot; h[j+1] = 0</code> (no two adjacent Fibonacci columns
                co-activate), representing every hidden state as a canonical Zeckendorf <code>GoldenDorf</code> integer{' '}
                <code>&Sigma; F_(j+2)</code>. Below it is the live 24-bit Golay <code>(24,12)</code> output codeword.
              </HelpTip>
            </div>
            {inference.rawEccBits ? (
              <div style={{ marginTop: 4 }}>
                24b Golay:{' '}
                <code style={{ color: inference.goodEnough ? '#7ee787' : '#ffa198', fontSize: '0.67rem' }}>
                  {Array.from(inference.rawEccBits).join('')}
                </code>
              </div>
            ) : (
              <div style={{ marginTop: 4 }}>
                Non-adjacent roots ({inference.activeIndices.length}):{' '}
                {inference.activeIndices.length > 0
                  ? inference.activeIndices.slice(0, 6).map((j) => `F_${j + 2}`).join(' + ')
                  : 'none'}
              </div>
            )}
          </div>
        </div>

        {/* COLUMN 3: 10-Track Bus Mix & Train Brains Trigger */}
        <div className="gbm-panel">
          <div className="gbm-panel-label">
            <span className="gbm-label-left">
              3. 10-Brain Bus Mix
              <HelpTip id="tip-bus-mix" title="Dynamic Arbitrary Brain Composition">
                Click <strong>ON / MUTE</strong> (or <strong>double-click to solo</strong>) to dynamically include or
                exclude individual digit tracks from the unified matrix in real time without retraining. Muted classes
                are masked out during FWHT and Golay decoding.
              </HelpTip>
            </span>
            <button
              type="button"
              className="gbm-btn"
              style={{ padding: '2px 7px', fontSize: '0.68rem' }}
              onClick={() => setTrackGains(Array(10).fill(1))}
            >
              Unmute All
            </button>
          </div>

          <div className="gbm-bars">
            {Array.from({ length: 10 }, (_, d) => {
              const isWinner = inference.predictedDigit === d
              const isMuted = trackGains[d] === 0
              const score = inference.scores[d]
              return (
                <div
                  key={d}
                  className={`gbm-bar-row ${isWinner ? 'winner' : ''} ${isMuted ? 'muted-row' : ''}`}
                >
                  <button
                    type="button"
                    className={`gbm-mute-btn ${isMuted ? 'muted' : ''}`}
                    onClick={() => toggleTrackMute(d)}
                    onDoubleClick={() => soloTrack(d)}
                    title="Click to mute/unmute track (double-click to solo)"
                  >
                    {isMuted ? 'MUTE' : 'ON'}
                  </button>
                  <span className="gbm-bar-digit">{d}</span>
                  <div className="gbm-bar-track">
                    <div
                      className="gbm-bar-fill"
                      style={{ width: `${inference.hasInk ? barPercentages[d] : 0}%` }}
                    />
                  </div>
                  <span className="gbm-bar-score">{inference.hasInk ? score : '0'}</span>
                </div>
              )
            })}
          </div>

          <p style={{ margin: '10px 0 0', fontSize: '0.71rem', color: '#8b949e', lineHeight: 1.45 }}>
            {activePack.architecture === 'unified' ? (
              <>
                Showing live <strong>4&times;16 Windowed Fibonacci-Softmax</strong> votes (max <code>136</code> ={' '}
                <code>4 &times; F_9</code>) from one unified brain. Double-click any <strong>ON</strong> button to solo.
              </>
            ) : (
              <>
                Showing integer resonance scores across 10 specialist <code>[784 &times; {activePack.params.hiddenSize}]</code>{' '}
                matrices. Toggling <strong>ON / MUTE</strong> live-updates <i>W</i><sub>master</sub>.
              </>
            )}
          </p>

          <div className="gbm-train-trigger-wrap">
            <button
              type="button"
              className="gbm-btn-train-open"
              onClick={openTrainModal}
            >
              &#9881; Train Brains&hellip; (Up to 500/Digit)
            </button>
          </div>

          <table className="gbm-sr-only">
            <caption>Integer classification scores across the 10 digit tracks</caption>
            <thead>
              <tr>
                <th scope="col">Digit Class</th>
                <th scope="col">Track State</th>
                <th scope="col">Score</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 10 }, (_, d) => (
                <tr key={d}>
                  <td>{d}</td>
                  <td>{trackGains[d] > 0 ? 'Active' : 'Muted'}</td>
                  <td>{inference.scores[d]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Native Top-Layer Training & Validation Studio Dialog */}
      <dialog
        ref={dialogRef}
        closedby="any"
        className="gbm-dialog"
        aria-labelledby="gbm-train-dialog-title"
      >
        <div className="gbm-dialog-inner">
          <div className="gbm-dialog-header">
            <div>
              <h3 id="gbm-train-dialog-title">Train &amp; Benchmark Golden Boltzmann Brains</h3>
              <p>
                Train on up to <strong>500 real MNIST digits/class (5,000 total)</strong>. Hover any{' '}
                <strong>?</strong> icon to see how each mathematical module affects unified inference and accuracy.
              </p>
            </div>
            <button
              type="button"
              className="gbm-close-x"
              onClick={closeTrainModal}
              aria-label="Close training dialog"
            >
              &times;
            </button>
          </div>

          <div className="gbm-param-grid">
            {/* 1. Brain Architecture */}
            <div className="gbm-field">
              <div className="gbm-field-head">
                <span className="gbm-label-left">
                  <label htmlFor="gbm-p-arch">Brain Architecture</label>
                  <HelpTip id="tip-p-arch" title="Unified Single Matrix vs. 10 Separate Brains">
                    <strong>Unified Multi-RF + Golay ECC</strong>: Composes all unmuted specialists into{' '}
                    <strong>one unified matrix</strong> with 4 spatial receptive fields, <code>4&times;16</code>{' '}
                    Hadamard readout, and 24-bit Golay <code>(24,12)</code> error correction (95.6% overall / 97.0%
                    ECC-verified under default parameters).
                    <br />
                    <br />
                    <strong>Classic 10 Separate Brains</strong>: Keeps 10 separate <code>[784&times;H]</code> matrices
                    queried individually, plus superposed <i>W</i><sub>master</sub>.
                  </HelpTip>
                </span>
                <span className="gbm-field-val">{draftParams.architecture === 'unified' ? '1 Unified' : '10 Separate'}</span>
              </div>
              <select
                id="gbm-p-arch"
                className="gbm-select"
                disabled={trainStatus.running}
                value={draftParams.architecture}
                onChange={(e) => setDraftParams((s) => ({ ...s, architecture: e.target.value }))}
              >
                <option value="unified">Unified Matrix (Multi-RF Hadamard + Golay ECC)</option>
                <option value="classic">Classic 10 Separate Brains + W_master</option>
              </select>
            </div>

            {/* 2. MNIST Samples / Class (up to 500) */}
            <div className="gbm-field">
              <div className="gbm-field-head">
                <span className="gbm-label-left">
                  <label htmlFor="gbm-p-samples">MNIST Samples / Digit</label>
                  <HelpTip id="tip-p-samples" title="1-Shot Training Pool Size (Up to 500 / Digit)">
                    Number of real handwritten MNIST training images imprinted per digit class (up to{' '}
                    <code>500 &times; 10 = 5,000</code> total digits). Larger pools capture broader slant, loop, and
                    stroke-width variance, raising unified accuracy from ~89% (96/digit) to{' '}
                    <strong>95.6% overall / 97.0% ECC-verified</strong> at 500/digit.
                  </HelpTip>
                </span>
                <span className="gbm-field-val">{draftParams.samplesPerClass * 10} total</span>
              </div>
              <select
                id="gbm-p-samples"
                className="gbm-select"
                disabled={trainStatus.running}
                value={draftParams.samplesPerClass}
                onChange={(e) => setDraftParams((s) => ({ ...s, samplesPerClass: Number(e.target.value) }))}
              >
                {[16, 32, 64, 96, 160, 250, 350, TRAIN_PER_CLASS].map((n) => (
                  <option key={n} value={n}>
                    {n} / digit ({n * 10} MNIST images)
                  </option>
                ))}
              </select>
            </div>

            {/* 2b. Column Collision Merge Strategy */}
            <div className="gbm-field" style={{ gridColumn: '1 / -1' }}>
              <div className="gbm-field-head">
                <span className="gbm-label-left">
                  <label htmlFor="gbm-p-merge">Column Collision Merge Strategy</label>
                  <HelpTip id="tip-p-merge" title="Post-Hoc Fixed-Width Column Collision Repair">
                    Controls how 10 independently trained specialist matrices combine into one unified bus:
                    <br />
                    <br />
                    &bull; <strong>Fixed Deconflicted + Coalesced</strong> (<code>superposeDeconflicted</code>):
                    Packs columns into even Zeckendorf slots first, places overflow onto odd slots between{' '}
                    <em>rival</em> classes, and merges excess samples into quantum-conserved prototypes—compressing{' '}
                    <code>5,000</code> digits into a fixed <code>3,136</code>-column matrix (~6.4&times; leaner) at up
                    to 95.6% accuracy.
                    <br />
                    &bull; <strong>Unbounded Concatenation</strong>: Appends all active columns side-by-side (zero collisions).
                    <br />
                    &bull; <strong>Naive Sum</strong> (<code>W_0 + &hellip; + W_9</code>): Leaves uncoordinated column
                    collisions un-repaired (~46.8% at 500/digit).
                  </HelpTip>
                </span>
                <span className="gbm-field-val">
                  {draftParams.mergeMode === 'naive_sum'
                    ? 'Raw Collisions'
                    : draftParams.mergeMode === 'concat'
                      ? 'Appended [W_0||..||W_9]'
                      : draftParams.mergeMode === 'deconflicted_6272'
                        ? 'Fixed H=6272'
                        : 'Fixed H=3136'}
                </span>
              </div>
              {draftParams.architecture === 'unified' ? (
                <select
                  id="gbm-p-merge"
                  className="gbm-select"
                  disabled={trainStatus.running}
                  value={draftParams.mergeMode}
                  onChange={(e) => setDraftParams((s) => ({ ...s, mergeMode: e.target.value }))}
                >
                  <option value="deconflicted_3136">
                    Fixed [H=3136] Deconflicted + Quantum-Conserved Coalescing (Recommended)
                  </option>
                  <option value="deconflicted_6272">
                    Fixed [H=6272] Wide Deconflicted + Quantum-Conserved Coalescing
                  </option>
                  <option value="concat">
                    Unbounded Active-Column Concatenation ([W_0 || &hellip; || W_9])
                  </option>
                  <option value="naive_sum">
                    Naive Elementwise Sum (W_0 + &hellip; + W_9, Unrepaired Collisions)
                  </option>
                </select>
              ) : (
                <select
                  id="gbm-p-merge"
                  className="gbm-select"
                  disabled={trainStatus.running}
                  value={draftParams.mergeMode === 'naive_sum' ? 'naive_sum' : 'deconflicted_3136'}
                  onChange={(e) => setDraftParams((s) => ({ ...s, mergeMode: e.target.value }))}
                >
                  <option value="deconflicted_3136">
                    Deconflicted W_master (superposeDeconflicted — Repairs Collisions)
                  </option>
                  <option value="naive_sum">
                    Naive Sum W_master (superpose — Raw Uncoordinated Collisions)
                  </option>
                </select>
              )}
            </div>

            {draftParams.architecture === 'unified' ? (
              <>
                {/* 3. Weightless Q=K=V=X Self-Attention */}
                <div className="gbm-field">
                  <div className="gbm-field-head">
                    <span className="gbm-label-left">
                      <label htmlFor="gbm-p-qkv">Weightless Q=K=V Curvature</label>
                      <HelpTip id="tip-p-qkv" title="Parameter-Free Self-Attention (Q = K = V = X)">
                        Lifts active ink pixels onto a constant-norm 4D integer torus and evaluates{' '}
                        <code>Attn(X) &minus; X</code> with <strong>zero learned weights</strong>. Straight segments
                        cancel to exact <code>0</code> while corners, bends, and endpoints produce nonzero curvature.
                        <br />
                        <br />
                        &bull; <strong>ReLU Cone</strong>: Finite-support local corner detector (95.6% overall / 97.0%
                        ECC-verified at 500/digit with 4181 quanta and 3-pass KAN).
                        <br />
                        &bull; <strong>Golden Softmax</strong> (<code>&phi;^-k</code>): Smooth exponential-decay kernel.
                        <br />
                        &bull; <strong>Golden Sigmoid / KAN</strong>: Wide rational tail or super-linear kernel.
                      </HelpTip>
                    </span>
                    <span className="gbm-field-val">{draftParams.qkvActivation === 'none' ? 'Off' : '2nd-Deriv'}</span>
                  </div>
                  <select
                    id="gbm-p-qkv"
                    className="gbm-select"
                    disabled={trainStatus.running}
                    value={draftParams.qkvActivation}
                    onChange={(e) => setDraftParams((s) => ({ ...s, qkvActivation: e.target.value }))}
                  >
                    <option value="relu_cone">ReLU Cone (Finite Radius Hinge, Recommended)</option>
                    <option value="golden_softmax">Golden Softmax (&phi;^-step)</option>
                    <option value="none">None (Raw Pixels Only)</option>
                    <option value="golden_sigmoid">Golden Sigmoid (Fibonacci Rational)</option>
                    <option value="kan_mexican_hat">KAN Spline Kernel (Super-Linear)</option>
                  </select>
                </div>

                {/* 4. Golden-KAN Outer Spline */}
                <div className="gbm-field">
                  <div className="gbm-field-head">
                    <span className="gbm-label-left">
                      <label htmlFor="gbm-p-kan">Golden-KAN Outer Spline</label>
                      <HelpTip id="tip-p-kan" title="Kolmogorov-Arnold Fibonacci Spline Phi(u)">
                        Passes each active hidden column&apos;s integer dot-product <code>u</code> through a convex
                        1D Fibonacci knot spline (<code>[0..2584] &rarr; [0..987]</code>). Attenuates weak cross-talk
                        overlaps (<code>u &lt; 900</code>) while super-linearly amplifying strong matches, forming a
                        discrete Dense Associative Memory.
                      </HelpTip>
                    </span>
                    <span className="gbm-field-val">{draftParams.useKan ? 'Active' : 'Flat 0/1'}</span>
                  </div>
                  <select
                    id="gbm-p-kan"
                    className="gbm-select"
                    disabled={trainStatus.running}
                    value={draftParams.useKan ? 'on' : 'off'}
                    onChange={(e) => setDraftParams((s) => ({ ...s, useKan: e.target.value === 'on' }))}
                  >
                    <option value="on">Enabled (Super-Linear Fibonacci Spline)</option>
                    <option value="off">Disabled (Flat Binary 0/1 Clipped Bits)</option>
                  </select>
                </div>

                {/* 5. Fibonacci-Hadamard Order k */}
                <div className="gbm-field">
                  <div className="gbm-field-head">
                    <span className="gbm-label-left">
                      <label htmlFor="gbm-p-fibh">Fibonacci&ndash;Hadamard Order</label>
                      <HelpTip id="tip-p-fibh" title="Exact Integer Golden Hadamard G_2^(k)">
                        Deforms the <code>2&times;2</code> Hadamard butterfly into{' '}
                        <code>[[F_(k+1), F_k], [F_k, &minus;F_(k+1)]]</code>. Because{' '}
                        <code>F_(k+1)&sup2; + F_k&sup2; = F_(2k+1)</code>, it remains an exact integer involution with
                        zero cross-talk. Order <code>k = 1</code> is classical <code>&plusmn;1</code> Hadamard;{' '}
                        <code>k = 2..4</code> imprints multi-level Pisot/Galois waveforms that resolve{' '}
                        <code>0/1</code> clipping ties.
                      </HelpTip>
                    </span>
                    <span className="gbm-field-val">
                      [{FIB_I32[draftParams.fibHadamardOrder + 1]}, {FIB_I32[draftParams.fibHadamardOrder]}]
                    </span>
                  </div>
                  <select
                    id="gbm-p-fibh"
                    className="gbm-select"
                    disabled={trainStatus.running}
                    value={draftParams.fibHadamardOrder}
                    onChange={(e) => setDraftParams((s) => ({ ...s, fibHadamardOrder: Number(e.target.value) }))}
                  >
                    <option value={1}>k = 1: Classical [1, 1; 1, &minus;1] (F_3 = 2)</option>
                    <option value={2}>k = 2: Golden [2, 1; 1, &minus;2] (F_5 = 5)</option>
                    <option value={3}>k = 3: Golden [3, 2; 2, &minus;3] (F_7 = 13)</option>
                    <option value={4}>k = 4: Golden [5, 3; 3, &minus;5] (F_9 = 34)</option>
                  </select>
                </div>

                {/* 6. Octave KAN Chord Peeling Passes */}
                <div className="gbm-field">
                  <div className="gbm-field-head">
                    <span className="gbm-label-left">
                      <label htmlFor="gbm-p-passes">Octave KAN Chord Passes</label>
                      <HelpTip id="tip-p-passes" title="Multi-Pass Disjoint Zeckendorf Chord Peeling">
                        Extracts <code>1, 2, or 3</code> disjoint Zeckendorf hidden chords from the{' '}
                        <strong>same weight matrix</strong> (zero additional weights) by masking prior active columns
                        and evaluating each chord through a <code>&phi;^-p</code> decayed Octave KAN spline. Improves
                        ECC-verified precision and occluded digit recovery.
                      </HelpTip>
                    </span>
                    <span className="gbm-field-val">{draftParams.kanPasses} pass{draftParams.kanPasses === 1 ? '' : 'es'}</span>
                  </div>
                  <select
                    id="gbm-p-passes"
                    className="gbm-select"
                    disabled={trainStatus.running}
                    value={draftParams.kanPasses}
                    onChange={(e) => setDraftParams((s) => ({ ...s, kanPasses: Number(e.target.value) }))}
                  >
                    <option value={1}>1 Pass (7-Mode Primary Chord)</option>
                    <option value={2}>2 Passes (6 Modes, &phi;^0 + &phi;^-1 Octaves)</option>
                    <option value={3}>3 Passes (9 Modes, &phi;^0 + &phi;^-1 + &phi;^-2)</option>
                  </select>
                </div>
              </>
            ) : (
              <>
                {/* Classic Mode Controls */}
                <div className="gbm-field">
                  <div className="gbm-field-head">
                    <span className="gbm-label-left">
                      <label htmlFor="gbm-p-hidden">Hidden Columns (H)</label>
                      <HelpTip id="tip-p-hidden" title="Hidden Bus Width & Collision Load">
                        Width of each <code>[784 &times; H]</code> matrix. When summing 10 brains into{' '}
                        <i>W</i><sub>master</sub>, keeping <code>10 &times; Samples &times; Modes &lt; H / 2</code>{' '}
                        prevents different digits from colliding on the same column and erasing strokes.
                      </HelpTip>
                    </span>
                    <span className="gbm-field-val">[784 &times; {draftParams.hiddenSize}]</span>
                  </div>
                  <select
                    id="gbm-p-hidden"
                    className="gbm-select"
                    disabled={trainStatus.running}
                    value={draftParams.hiddenSize}
                    onChange={(e) => setDraftParams((s) => ({ ...s, hiddenSize: Number(e.target.value) }))}
                  >
                    <option value={1568}>1568 (2&times; visible)</option>
                    <option value={3136}>3136 (4&times; boltzmann.js default)</option>
                    <option value={4704}>4704 (6&times; wide bus)</option>
                    <option value={6272}>6272 (8&times; ultra-wide bus)</option>
                  </select>
                </div>

                <div className="gbm-field">
                  <div className="gbm-field-head">
                    <span className="gbm-label-left">
                      <label htmlFor="gbm-p-modes">Zeckendorf Modes / Sample</label>
                      <HelpTip id="tip-p-modes" title="Non-Adjacent Fibonacci Chord Width">
                        Number of non-adjacent hidden columns (<code>h[j]&middot;h[j+1] = 0</code>) imprinted per
                        training image. Smaller values (<code>1&ndash;2</code>) keep <i>W</i><sub>master</sub> sparse
                        at high sample counts; larger chords (<code>5&ndash;8</code>) distribute each memory across
                        multiple columns.
                      </HelpTip>
                    </span>
                    <span className="gbm-field-val">F_{draftParams.modesFibIdx} = {FIB_I32[draftParams.modesFibIdx]}</span>
                  </div>
                  <select
                    id="gbm-p-modes"
                    className="gbm-select"
                    disabled={trainStatus.running}
                    value={draftParams.modesFibIdx}
                    onChange={(e) => setDraftParams((s) => ({ ...s, modesFibIdx: Number(e.target.value) }))}
                  >
                    {[2, 3, 4, 5, 6].map((fi) => (
                      <option key={fi} value={fi}>
                        F_{fi} = {FIB_I32[fi]} non-adjacent roots
                      </option>
                    ))}
                  </select>
                </div>

                <div className="gbm-field">
                  <div className="gbm-field-head">
                    <span className="gbm-label-left">
                      <label htmlFor="gbm-p-cd">Euclidean CD Refinement</label>
                      <HelpTip id="tip-p-cd" title="Lossless Integer Contrastive Divergence">
                        Optional contrastive-divergence passes (<code>pas &minus; nas</code>) after 1-shot imprinting.
                        Replaces float learning rates with exact Euclidean quotient-remainder integer accumulation.
                      </HelpTip>
                    </span>
                    <span className="gbm-field-val">{draftParams.cdEpochs === 0 ? 'Pure 1-Shot' : `${draftParams.cdEpochs} ep`}</span>
                  </div>
                  <select
                    id="gbm-p-cd"
                    className="gbm-select"
                    disabled={trainStatus.running}
                    value={draftParams.cdEpochs}
                    onChange={(e) => setDraftParams((s) => ({ ...s, cdEpochs: Number(e.target.value) }))}
                  >
                    <option value={0}>0 epochs (Pure 1-Shot Imprint)</option>
                    <option value={1}>1 epoch (+ Euclidean CD pass)</option>
                    <option value={2}>2 epochs (+ Euclidean CD passes)</option>
                  </select>
                </div>
              </>
            )}

            {/* Shared Physics Controls: Excitation Quantum & Background Inhibition */}
            <div className="gbm-field">
              <div className="gbm-field-head">
                <span className="gbm-label-left">
                  <label htmlFor="gbm-p-quantum">Excitation Quantum (+)</label>
                  <HelpTip id="tip-p-quantum" title="Conserved Fibonacci Excitation Mass">
                    Total positive synaptic mass divided across a digit&apos;s active ink pixels (
                    <code>w_pos = Quantum / ink</code>). Equalizes self-resonance between sparse digits such as{' '}
                    <code>1</code> (~45 px) and dense digits such as <code>8</code> (~130 px), eliminating ink-density
                    bias.
                  </HelpTip>
                </span>
                <span className="gbm-field-val">F_{draftParams.quantumFibIdx} = {FIB_I32[draftParams.quantumFibIdx]}</span>
              </div>
              <select
                id="gbm-p-quantum"
                className="gbm-select"
                disabled={trainStatus.running}
                value={draftParams.quantumFibIdx}
                onChange={(e) => setDraftParams((s) => ({ ...s, quantumFibIdx: Number(e.target.value) }))}
              >
                {[16, 17, 18, 19, 20].map((fi) => (
                  <option key={fi} value={fi}>
                    F_{fi} = {FIB_I32[fi]} quanta
                  </option>
                ))}
              </select>
            </div>

            <div className="gbm-field">
              <div className="gbm-field-head">
                <span className="gbm-label-left">
                  <label htmlFor="gbm-p-inhib">Background Inhibition (&minus;)</label>
                  <HelpTip id="tip-p-inhib" title="Differential Background Inhibition">
                    Negative integer penalty written onto non-ink background pixels (scaled per receptive field).
                    Penalizes candidate templates when input ink falls outside a stored digit&apos;s silhouette
                    (preventing a dense <code>8</code> from exciting a <code>1</code> or <code>3</code>).
                  </HelpTip>
                </span>
                <span className="gbm-field-val">&minus;F_{draftParams.inhibFibIdx} = &minus;{FIB_I32[draftParams.inhibFibIdx]}</span>
              </div>
              <select
                id="gbm-p-inhib"
                className="gbm-select"
                disabled={trainStatus.running}
                value={draftParams.inhibFibIdx}
                onChange={(e) => setDraftParams((s) => ({ ...s, inhibFibIdx: Number(e.target.value) }))}
              >
                {[6, 7, 8, 9, 10].map((fi) => (
                  <option key={fi} value={fi}>
                    &minus;F_{fi} = &minus;{FIB_I32[fi]} per bg pixel
                  </option>
                ))}
              </select>
            </div>

            <div className="gbm-field" style={{ gridColumn: '1 / -1' }}>
              <div className="gbm-field-head">
                <span className="gbm-label-left">
                  <label htmlFor="gbm-p-seed">Golden Weyl Carrier Seed</label>
                  <HelpTip id="tip-p-seed" title="Uncoordinated Golden Weyl Carrier Seed">
                    Initializes sparse balanced-ternary <code>&#123;&minus;1, 0, +1&#125;</code> carrier probes via the
                    32-bit Golden Ratio Weyl constant <code>0x9E3779B9</code> so specialist matrices trained separately
                    hash onto quasi-orthogonal hidden columns without central coordination.
                  </HelpTip>
                </span>
                <span className="gbm-field-val">0x9E3779B9</span>
              </div>
              <div className="gbm-seed-row">
                <input
                  id="gbm-p-seed"
                  type="number"
                  className="gbm-input"
                  disabled={trainStatus.running}
                  value={draftParams.seed}
                  onChange={(e) => setDraftParams((s) => ({ ...s, seed: Number(e.target.value) | 0 }))}
                />
                <button
                  type="button"
                  className="gbm-btn"
                  disabled={trainStatus.running}
                  onClick={() => setDraftParams((s) => ({ ...s, seed: ((Math.random() * 89999) | 0) + 1000 }))}
                >
                  Randomize Seed
                </button>
              </div>
            </div>
          </div>

          {trainStatus.running && (
            <div className="gbm-progress-box">
              <div className="gbm-progress-label">
                <span>{trainStatus.stepText}</span>
                <span>{trainStatus.pct}%</span>
              </div>
              <div className="gbm-progress-track">
                <div className="gbm-progress-fill" style={{ width: `${trainStatus.pct}%` }} />
              </div>
            </div>
          )}

          {candidatePack?.report && !trainStatus.running && (
            <div className="gbm-report-card">
              <div className="gbm-report-title">
                <span>
                  Validation Report ({candidatePack.report.elapsedMs} ms &middot; {candidatePack.report.memMB} MB active)
                </span>
                <span style={{ color: '#c9d1d9', fontWeight: 600 }}>
                  Current UI Brain: {activePack.testAccPct}%
                </span>
              </div>

              <div className="gbm-metrics-row">
                <div className="gbm-metric-cell">
                  <div className="gbm-metric-val" style={{ color: '#f2cc60' }}>
                    {candidatePack.report.unseenPct}%
                  </div>
                  <div className="gbm-metric-lbl">
                    Unseen t10k ({candidatePack.report.unseenCorrect}/{candidatePack.report.unseenTotal}){' '}
                    <HelpTip id="tip-m-unseen" title="Held-Out Unseen t10k Accuracy">
                      Overall classification accuracy across 250 real human handwritten test digits (25 per class) never
                      seen during training.
                    </HelpTip>
                  </div>
                </div>

                {candidatePack.report.mode === 'unified' ? (
                  <>
                    <div className="gbm-metric-cell">
                      <div className="gbm-metric-val" style={{ color: '#7ee787' }}>
                        {candidatePack.report.verifiedPct}%
                      </div>
                      <div className="gbm-metric-lbl">
                        ECC Verified ({candidatePack.report.verifiedCorrect}/{candidatePack.report.verifiedTotal}){' '}
                        <HelpTip id="tip-m-verified" title="Golay (24,12) + Hadamard Verified Precision">
                          Accuracy among test digits where the 24-bit Golay ECC syndrome decoded within{' '}
                          <code>0&ndash;3</code> bit flips <strong>and</strong> agreed with the 4&times;16 Hadamard
                          consensus. Inputs outside the correction radius are flagged unverified.
                        </HelpTip>
                      </div>
                    </div>

                    <div className="gbm-metric-cell">
                      <div className="gbm-metric-val" style={{ color: '#58a6ff' }}>
                        {candidatePack.report.occludedPct}%
                      </div>
                      <div className="gbm-metric-lbl">
                        Occluded + 8% Noise{' '}
                        <HelpTip id="tip-m-occ" title="Center-Band Occlusion + 8% Noise">
                          Unseen <code>t10k</code> accuracy after zeroing a 3-row horizontal band across the middle of
                          every digit and flipping 8% of all pixels. Measures structural robustness across the 4
                          multi-scale receptive fields.
                        </HelpTip>
                      </div>
                    </div>

                    <div className="gbm-metric-cell">
                      <div className="gbm-metric-val" style={{ color: '#d2a8ff' }}>
                        {candidatePack.report.eccRepairedSaves}
                      </div>
                      <div className="gbm-metric-lbl">
                        Golay Bit-Flip Saves{' '}
                        <HelpTip id="tip-m-saves" title="Live Algebraic Bit-Error Repairs">
                          Count of unseen test digits whose raw reconstructed 24-bit ECC slice sustained{' '}
                          <code>1&ndash;3</code> cross-talk bit flips that the Golay <code>(24,12)</code> syndrome LUT
                          repaired to the ground-truth class.
                        </HelpTip>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="gbm-metric-cell">
                      <div className="gbm-metric-val" style={{ color: '#7ee787' }}>
                        {candidatePack.report.masterIoUPct}%
                      </div>
                      <div className="gbm-metric-lbl">
                        10-Sum W_master IoU{' '}
                        <HelpTip id="tip-m-iou" title="Single Summed Matrix Pixel Recall IoU">
                          Intersection-over-Union of pixel reconstructions from <code>W_master</code>. Measures visual
                          reconstruction overlap rather than classification accuracy. High sample/mode counts increase
                          column collisions in fixed-width <code>W_master</code> unless deconflicted merging is enabled.
                        </HelpTip>
                      </div>
                    </div>

                    <div className="gbm-metric-cell" style={{ gridColumn: 'span 2' }}>
                      <div className="gbm-metric-val" style={{ color: '#58a6ff' }}>
                        {candidatePack.report.occludedPct}% ({candidatePack.report.occludedHits}/250)
                      </div>
                      <div className="gbm-metric-lbl">
                        Band-Occluded + 8% Salt-and-Pepper Noise
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div style={{ fontSize: '0.69rem', color: '#8b949e', marginBottom: 5 }}>
                Per-Digit Unseen <code>t10k</code> Accuracy ({TEST_PER_CLASS} unseen human samples/digit):
              </div>
              <div className="gbm-per-class-strip">
                {candidatePack.report.perClassPct.map((pct, d) => (
                  <div key={d} className="gbm-class-chip">
                    <strong>{d}</strong>
                    {pct}%
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="gbm-dialog-footer">
            <button
              type="button"
              className="gbm-btn"
              onClick={closeTrainModal}
            >
              Cancel
            </button>
            <button
              type="button"
              className="gbm-btn-primary"
              disabled={trainStatus.running}
              onClick={runTrainAndBenchmark}
            >
              {candidatePack ? '↻ Re-Train & Test' : '▶ Train & Test'}
            </button>
            <button
              type="button"
              className="gbm-btn-apply"
              disabled={trainStatus.running || !candidatePack}
              onClick={applyCandidateBrain}
            >
              ✓ Use Trained Brain in UI
            </button>
          </div>
        </div>
      </dialog>
    </div>
  )
}
