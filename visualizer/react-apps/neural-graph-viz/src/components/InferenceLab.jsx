import React, { useRef, useEffect, useState, useCallback } from 'react'
import { FASHION_LABELS } from '../../../../shared/fashionCompactData.js'

const DIGIT_LABELS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']

export default function InferenceLab({
  config,
  drawGrid,
  onChangeDrawGrid,
  liveSnap,
  telemetry,
  history,
  runs,
  onPickSample,
  onRunSingleInfer
}) {
  const canvasRef = useRef(null)
  const paintingRef = useRef(0)
  const [showOverlay, setShowOverlay] = useState(true)
  const labels = config.dataset === 'fashion' ? FASHION_LABELS : DIGIT_LABELS

  // Render 28x28 grid (+ optional 2D deformable token overlay)
  useEffect(() => {
    const cvs = canvasRef.current
    if (!cvs) return
    const ctx = cvs.getContext('2d')
    const scale = 8 // 224x224 crisp canvas
    ctx.fillStyle = '#05080f'
    ctx.fillRect(0, 0, 28 * scale, 28 * scale)

    for (let y = 0; y < 28; y++) {
      for (let x = 0; x < 28; x++) {
        const v = drawGrid[y * 28 + x]
        if (v > 0) {
          const lum = v <= 1 ? 235 : Math.min(255, v)
          ctx.fillStyle = config.dataset === 'fashion'
            ? `rgb(${Math.round(lum * 0.72)}, ${Math.round(lum * 0.88)}, ${lum})`
            : `rgb(${lum}, ${Math.round(lum * 0.84)}, ${Math.round(lum * 0.38)})`
          ctx.fillRect(x * scale, y * scale, scale, scale)
        }
      }
    }

    // Subtle pixel grid
    ctx.strokeStyle = 'rgba(255,255,255,0.04)'
    ctx.lineWidth = 1
    for (let i = 1; i < 28; i++) {
      ctx.beginPath(); ctx.moveTo(i * scale, 0); ctx.lineTo(i * scale, 224); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(0, i * scale); ctx.lineTo(224, i * scale); ctx.stroke()
    }

    // Optional 2D Deformable 16-token centers + stride radius overlay
    if (showOverlay && config.arch === 'deform_2d' && telemetry?.geom) {
      for (const tok of telemetry.geom) {
        const px = (tok.cx + 0.5) * scale
        const py = (tok.cy + 0.5) * scale
        const rad = tok.stride * 1.6 * scale
        ctx.strokeStyle = tok.stride === 1 ? 'rgba(63,185,80,0.65)' : tok.stride === 3 ? 'rgba(188,140,255,0.6)' : 'rgba(88,166,255,0.45)'
        ctx.lineWidth = 1.2
        ctx.strokeRect(px - rad, py - rad, rad * 2, rad * 2)
        ctx.fillStyle = '#f2cc60'
        ctx.beginPath()
        ctx.arc(px, py, 2.5, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }, [drawGrid, config.dataset, config.arch, showOverlay, telemetry])

  const paintAt = useCallback((clientX, clientY, mode) => {
    const cvs = canvasRef.current
    if (!cvs) return
    const rect = cvs.getBoundingClientRect()
    const gx = Math.floor(((clientX - rect.left) / rect.width) * 28)
    const gy = Math.floor(((clientY - rect.top) / rect.height) * 28)
    if (gx < 0 || gx >= 28 || gy < 0 || gy >= 28) return

    const next = new Uint8Array(drawGrid)
    const ink = config.dataset === 'fashion' ? 224 : 1
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = gx + dx
        const y = gy + dy
        if (x >= 0 && x < 28 && y >= 0 && y < 28 && (dx === 0 || dy === 0)) {
          next[y * 28 + x] = mode > 0 ? ink : 0
        }
      }
    }
    onChangeDrawGrid(next)
  }, [drawGrid, config.dataset, onChangeDrawGrid])

  const maxAlign = liveSnap
    ? Math.max(1, ...Array.from(liveSnap.aligns).map((v) => Math.abs(v)))
    : 1

  // Build responsive SVG polyline points for training curve
  const chartW = 360
  const chartH = 126
  const makeLine = (key) => {
    if (!history || history.length === 0) return ''
    return history.map((pt, i) => {
      const x = history.length === 1 ? chartW * 0.5 : (i / (history.length - 1)) * (chartW - 28) + 14
      const y = chartH - 14 - (Math.max(0, Math.min(100, pt[key] || 0)) / 100) * (chartH - 26)
      return `${x.toFixed(1)},${y.toFixed(1)}`
    }).join(' ')
  }

  return (
    <div className="ng-lab-grid">
      {/* Column 1: Interactive 28x28 Drawing Pad & Sample Picker */}
      <div className="ng-lab-card">
        <div className="ng-lab-hdr">
          <span>Interactive 28x28 GPU Probe</span>
          <div className="ng-btn-inline">
            {config.arch === 'deform_2d' && (
              <button type="button" className={`ng-mini-btn ${showOverlay ? 'active' : ''}`} onClick={() => setShowOverlay((v) => !v)}>
                Tokens
              </button>
            )}
            <button type="button" className="ng-mini-btn" onClick={() => onChangeDrawGrid(new Uint8Array(784))}>Clear</button>
            <button type="button" className="ng-mini-btn" onClick={() => onPickSample(-1)}>Random</button>
          </div>
        </div>

        <div className="ng-draw-row">
          <canvas
            ref={canvasRef}
            width={224}
            height={224}
            className="ng-draw-canvas"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              paintingRef.current = e.button === 2 ? -1 : 1
              e.currentTarget.setPointerCapture(e.pointerId)
              paintAt(e.clientX, e.clientY, paintingRef.current)
            }}
            onPointerMove={(e) => {
              if (paintingRef.current !== 0) paintAt(e.clientX, e.clientY, paintingRef.current)
            }}
            onPointerUp={() => {
              if (paintingRef.current !== 0) {
                paintingRef.current = 0
                onRunSingleInfer()
              }
            }}
          />

          <div className="ng-probe-right">
            <div className="ng-sample-strip">
              {labels.map((lbl, c) => (
                <button
                  key={c}
                  type="button"
                  className={`ng-class-pick ${liveSnap?.predictedClass === c ? 'hit' : ''}`}
                  title={`Load real test sample for class ${lbl}`}
                  onClick={() => onPickSample(c)}
                >
                  {config.dataset === 'fashion' ? lbl.slice(0, 4) : lbl}
                </button>
              ))}
            </div>

            {liveSnap ? (
              <div className="ng-pred-summary">
                <div className="ng-pred-big">
                  <span className="ng-pred-cls">{labels[liveSnap.predictedClass]}</span>
                  <span className={`ng-ecc-badge st-${liveSnap.golayStatus.toLowerCase()}`}>
                    {liveSnap.golayStatus}
                    {liveSnap.errorsCorrected > 0 ? ` (${liveSnap.errorsCorrected}b)` : ''}
                  </span>
                </div>
                <div className="ng-ctrl-hint">GPU single-shot: {liveSnap.inferMs.toFixed(2)} ms</div>

                {/* 24-bit Golay Codeword Strip (hidden in Direct 10-Class mode) */}
                {!liveSnap.isDirect10 ? (
                  <div className="ng-golay-bits" title="24-bit Extended Binary Golay output codeword">
                    {Array.from(liveSnap.bits24).map((b, i) => (
                      <span key={i} className={`ng-gbit ${b ? 'on' : 'off'}`}>{b}</span>
                    ))}
                  </div>
                ) : (
                  <div className="ng-ctrl-hint">Direct 10-Class Integer Logits (Golay-24 bypassed)</div>
                )}

                {/* Top Class Alignments / Logits */}
                <div className="ng-align-bars">
                  {Array.from(liveSnap.aligns).map((val, c) => {
                    const pct = Math.max(0, Math.round(((val + maxAlign) * 50) / maxAlign))
                    return (
                      <div key={c} className={`ng-align-row ${liveSnap.predictedClass === c ? 'top' : ''}`}>
                        <span className="ng-al-lbl">{config.dataset === 'fashion' ? labels[c].slice(0, 6) : c}</span>
                        <div className="ng-al-track"><div className="ng-al-fill" style={{ width: `${pct}%` }} /></div>
                        <span className="ng-al-num">{val}</span>
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : (
              <div className="ng-empty-note">Train or click any class button to run live GPU inference.</div>
            )}
          </div>
        </div>
      </div>

      {/* Column 2: Live Epoch Curves + Multi-Run GPU Benchmark Scoreboard */}
      <div className="ng-lab-card">
        <div className="ng-lab-hdr">
          <span>GPU Training Curves & Experiment Scoreboard</span>
          <div className="ng-legend">
            <span className="lg-test">Test Acc</span>
            {config.outputHeadMode !== 'direct10' && <span className="lg-ecc">Golay ECC</span>}
            <span className="lg-val">Val Acc</span>
          </div>
        </div>

        <svg className="ng-chart-svg" viewBox={`0 0 ${chartW} ${chartH}`} preserveAspectRatio="none">
          {[25, 50, 75, 100].map((pct) => {
            const y = chartH - 14 - (pct / 100) * (chartH - 26)
            return (
              <g key={pct}>
                <line x1="14" y1={y} x2={chartW - 14} y2={y} stroke="#21262d" strokeWidth="1" />
                <text x="2" y={y + 3} fontSize="8" fill="#6e7681">{pct}</text>
              </g>
            )
          })}
          {history.length > 0 && (
            <>
              <polyline fill="none" stroke="#58a6ff" strokeWidth="1.8" strokeDasharray="3 2" points={makeLine('valAcc')} />
              {history.some((pt) => pt.eccAcc != null) && (
                <polyline fill="none" stroke="#3fb950" strokeWidth="2.2" points={makeLine('eccAcc')} />
              )}
              <polyline fill="none" stroke="#f2cc60" strokeWidth="2.4" points={makeLine('testAcc')} />
            </>
          )}
        </svg>

        <div className="ng-runs-wrap">
          <table className="ng-runs-table">
            <thead>
              <tr>
                <th>Model / Dataset</th>
                <th>Activations (H / A / O)</th>
                <th>B / Ep</th>
                <th>Test</th>
                <th>Head / ECC</th>
                <th>GPU Time</th>
              </tr>
            </thead>
            <tbody>
              {runs.length === 0 ? (
                <tr><td colSpan={6} className="ng-runs-empty">Click Train on GPU to log runs and compare architectures.</td></tr>
              ) : runs.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.archLabel}</strong> <span className="ng-run-ds">{r.dataset}</span></td>
                  <td className="ng-mono">{r.actSig}</td>
                  <td className="ng-mono">{r.batchSize}/{r.epochs}</td>
                  <td className="ng-mono ng-gold">{r.testAcc.toFixed(2)}%</td>
                  <td className="ng-mono ng-green">{r.eccAcc != null ? `${r.eccAcc.toFixed(2)}%` : 'Direct-10'}</td>
                  <td className="ng-mono">{r.gpuSec.toFixed(2)}s ({Math.round(r.throughput).toLocaleString()}/s)</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
