import React, { useMemo, useState, useRef, useEffect, useCallback } from 'react';
import RotaryDial from './components/RotaryDial.jsx';
import {
  TOWER_PRESETS,
  evaluateTowerV3
} from '../../../shared/towerAdicEngine.js';

const GOLD_STOPS = [
  [13, 19, 32],
  [27, 77, 137],
  [42, 157, 143],
  [233, 168, 59],
  [255, 243, 176]
];

const PHI_STOPS = [
  [14, 15, 30],
  [72, 46, 145],
  [148, 78, 196],
  [76, 194, 224],
  [245, 240, 255]
];

function sampleRampRGB(t, stops) {
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  const frac = scaled - idx;
  const a = stops[idx];
  const b = stops[idx + 1];
  return [
    Math.round(a[0] + (b[0] - a[0]) * frac),
    Math.round(a[1] + (b[1] - a[1]) * frac),
    Math.round(a[2] + (b[2] - a[2]) * frac)
  ];
}

function digitToRGB(digit, normalized, colorMode, adicKind) {
  if (digit === 0 || digit === '0') {
    return colorMode === 'hex' ? [0, 0, 0] : [12, 17, 28];
  }
  if (colorMode === 'hex') {
    // Direct 24-bit Hex proportional to digit / (base - 1)
    const raw = Math.max(0, Math.min(0xffffff, Math.round(normalized * 0xffffff)));
    return [(raw >> 16) & 0xff, (raw >> 8) & 0xff, raw & 0xff];
  }
  return sampleRampRGB(normalized, adicKind === 'phi' ? PHI_STOPS : GOLD_STOPS);
}

function rgbToHex(r, g, b) {
  return (
    '#' +
    [r, g, b]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

export default function App({ standalone = false }) {
  const [tower, setTower] = useState([24, 0, 0, 0]);
  const [focusedLevel, setFocusedLevel] = useState(0);
  const [adicKind, setAdicKind] = useState('g');
  const [baseIndex, setBaseIndex] = useState(4);
  const [numDigits, setNumDigits] = useState(96);
  const [lineLength, setLineLength] = useState(12);
  const [maxCellPx, setMaxCellPx] = useState(34);
  const [bypassPrefix, setBypassPrefix] = useState(true);
  const [colorMode, setColorMode] = useState('gold'); // 'gold' | 'hex'
  const [isFloating, setIsFloating] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [hudPos, setHudPos] = useState({ x: 20, y: 56 });
  const [showHelp, setShowHelp] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState(0);
  const [stageBox, setStageBox] = useState({ w: 1200, h: 560 });

  const scrollWrapRef = useRef(null);
  const canvasRef = useRef(null);
  const layoutMetaRef = useRef({ cellPx: 24, numCols: 8, colLen: 12 });
  const dragHudRef = useRef({ active: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  const minK = adicKind === 'phi' ? 2 : 3;
  const effectiveK = Math.max(minK, baseIndex);

  const analysis = useMemo(
    () =>
      evaluateTowerV3({
        tower,
        adicKind,
        baseIndex: effectiveK,
        numDigits,
        bypassPrefix
      }),
    [tower, adicKind, effectiveK, numDigits, bypassPrefix]
  );

  // Track stage container size so the canvas auto-scales down to 1px smoothly
  useEffect(() => {
    const el = scrollWrapRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 40) {
        setStageBox({
          w: Math.max(120, Math.floor(rect.width - 18)),
          h: Math.max(240, Math.floor(rect.height - 18))
        });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isFloating]);

  // Compute Japanese vertical (tategaki) grid geometry:
  // Each column runs Top-to-Bottom (colLen cells), and columns step Right-to-Left!
  const gridMetrics = useMemo(() => {
    const total = Math.max(1, analysis.v3Digits.length);
    const colLen = Math.max(1, lineLength);
    const numCols = Math.max(1, Math.ceil(total / colLen));
    const autoFit = Math.max(
      1,
      Math.floor(Math.min(stageBox.w / numCols, stageBox.h / colLen))
    );
    let cellPx = Math.max(1, Math.min(maxCellPx, autoFit));
    // Guard against browser 16384px 2D canvas dimension limit
    const maxDim = Math.max(numCols * cellPx, colLen * cellPx);
    if (maxDim > 16384) {
      cellPx = Math.max(1, Math.floor(16384 / Math.max(numCols, colLen)));
    }
    return { total, colLen, numCols, cellPx };
  }, [analysis.v3Digits.length, lineLength, stageBox.w, stageBox.h, maxCellPx]);

  // Draw Japanese Tategaki (Top-to-Bottom, Right-to-Left) Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { colLen, numCols, cellPx } = gridMetrics;
    layoutMetaRef.current = { cellPx, numCols, colLen };

    const digits = analysis.v3Digits;
    const cssW = numCols * cellPx;
    const cssH = colLen * cellPx;

    if (cellPx === 1) {
      // Ultra-fast 1px ImageData path
      canvas.width = numCols;
      canvas.height = colLen;
      canvas.style.width = `${numCols}px`;
      canvas.style.height = `${colLen}px`;
      const ctx = canvas.getContext('2d', { alpha: false });
      const img = ctx.createImageData(numCols, colLen);
      const buf32 = new Uint32Array(img.data.buffer);
      // Fill unused cells in the leftmost partial column with dark background
      buf32.fill(0xff100b08);

      for (let i = 0; i < digits.length; i++) {
        const colFromRight = Math.floor(i / colLen);
        const rowFromTop = i % colLen;
        const x = numCols - 1 - colFromRight;
        const y = rowFromTop;
        if (x < 0 || y >= colLen) continue;
        const item = digits[i];
        const [r, g, b] = digitToRGB(item.digit, item.normalized, colorMode, adicKind);
        // Little-endian ABGR packing
        buf32[y * numCols + x] = (255 << 24) | (b << 16) | (g << 8) | r;
      }
      ctx.putImageData(img, 0, 0);
      return;
    }

    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const dpr = Math.max(cssW * rawDpr, cssH * rawDpr) <= 16384 ? rawDpr : 1;
    canvas.width = Math.max(1, Math.round(cssW * dpr));
    canvas.height = Math.max(1, Math.round(cssH * dpr));
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#080b12';
    ctx.fillRect(0, 0, cssW, cssH);

    const gap = cellPx >= 9 ? 1 : 0;
    const tile = cellPx - gap;
    const drawLabels = cellPx >= 18;

    if (drawLabels) {
      const fontPx = Math.max(9, Math.min(14, Math.floor(cellPx * 0.36)));
      ctx.font = `700 ${fontPx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
    }

    for (let i = 0; i < digits.length; i++) {
      const colFromRight = Math.floor(i / colLen);
      const rowFromTop = i % colLen;
      const x = (numCols - 1 - colFromRight) * cellPx;
      const y = rowFromTop * cellPx;

      const item = digits[i];
      const [r, g, b] = digitToRGB(item.digit, item.normalized, colorMode, adicKind);
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fillRect(x, y, tile, tile);

      // Highlight top-right origin cell (first sequenced LSB digit)
      if (i === 0 && cellPx >= 6) {
        ctx.strokeStyle = '#3fb950';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x + 0.75, y + 0.75, tile - 1.5, tile - 1.5);
      }

      if (drawLabels) {
        const textStr = String(item.digit);
        // Only draw text if it reasonably fits inside the tile
        if (textStr.length <= Math.max(2, Math.floor(cellPx / 7))) {
          const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          ctx.fillStyle = lum > 0.56 ? '#080c14' : '#f0f6fc';
          ctx.fillText(textStr, x + tile / 2, y + tile / 2 + 0.5);
        }
      }
    }
  }, [analysis.v3Digits, gridMetrics, colorMode, adicKind]);

  const handleCanvasMove = useCallback(
    (e) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const { numCols, colLen } = layoutMetaRef.current;
      const relX = Math.max(0, Math.min(rect.width - 0.001, e.clientX - rect.left));
      const relY = Math.max(0, Math.min(rect.height - 0.001, e.clientY - rect.top));
      const screenCol = Math.floor((relX / rect.width) * numCols);
      const rowFromTop = Math.floor((relY / rect.height) * colLen);
      const colFromRight = numCols - 1 - screenCol;
      const idx = colFromRight * colLen + rowFromTop;
      if (idx >= 0 && idx < analysis.v3Digits.length) {
        setHoveredIdx(idx);
      }
    },
    [analysis.v3Digits.length]
  );

  // Draggable floating HUD header handlers
  const startHudDrag = (e) => {
    if (!isFloating) return;
    if (e.target.closest('button, select, input')) return;
    e.preventDefault();
    dragHudRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: hudPos.x,
      origY: hudPos.y
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const moveHudDrag = (e) => {
    const st = dragHudRef.current;
    if (!st.active) return;
    const nx = Math.max(6, Math.min(window.innerWidth - 140, st.origX + (e.clientX - st.startX)));
    const ny = Math.max(6, Math.min(window.innerHeight - 60, st.origY + (e.clientY - st.startY)));
    setHudPos({ x: nx, y: ny });
  };

  const endHudDrag = () => {
    dragHudRef.current.active = false;
  };

  const updateSquare = (idx, nextVal) => {
    setTower((prev) => {
      const copy = prev.slice();
      copy[idx] = nextVal;
      return copy;
    });
    setFocusedLevel(idx);
  };

  const addTowerLevel = () => {
    setTower((prev) => [...prev, 0]);
    setFocusedLevel(tower.length);
  };

  const removeTowerLevel = () => {
    if (tower.length <= 1) return;
    const nextLen = tower.length - 1;
    setTower((prev) => prev.slice(0, nextLen));
    setFocusedLevel((f) => Math.min(f, nextLen - 1));
  };

  const handleExampleSelect = (e) => {
    const chosen = TOWER_PRESETS.find((p) => p.id === e.target.value);
    if (!chosen) return;
    setTower(chosen.tower.slice());
    if (chosen.recommendedAdic) setAdicKind(chosen.recommendedAdic);
    if (chosen.recommendedK) setBaseIndex(chosen.recommendedK);
    setHoveredIdx(0);
  };

  const inspected =
    analysis.v3Digits[Math.min(hoveredIdx, analysis.v3Digits.length - 1)] ||
    analysis.v3Digits[0];

  const inspectedHex = useMemo(() => {
    if (!inspected) return '#000000';
    const [r, g, b] = digitToRGB(inspected.digit, inspected.normalized, colorMode, adicKind);
    return rgbToHex(r, g, b);
  }, [inspected, colorMode, adicKind]);

  const hasPrefixToSkip = analysis.v3Start > 0;

  return (
    <div className={`tower-v3-root ${standalone ? 'is-standalone' : ''}`}>
      <div className="tower-v3-shell">
        {/* Tightened Unified Control Deck (Dockable or Fixed Floating HUD) */}
        <section
          className={`tv-control-hud ${isFloating ? 'is-floating' : ''}`}
          style={isFloating ? { left: `${hudPos.x}px`, top: `${hudPos.y}px` } : undefined}
          aria-label="Tower Adic Controls"
        >
          <div
            className="tv-hud-topbar"
            onPointerDown={startHudDrag}
            onPointerMove={moveHudDrag}
            onPointerUp={endHudDrag}
            onPointerCancel={endHudDrag}
          >
            <div className="tv-topbar-left">
              <span className="tv-g-expr" title={analysis.nestedFormula}>
                {analysis.gNotation}
              </span>

              <span className="tv-stat-pill bits" title="Estimated Base-2 bit length of the Superpower Tower value">
                Base-2: {analysis.bitLengthLabel}
              </span>

              <button
                type="button"
                className={`tv-stat-pill skip-btn ${bypassPrefix && hasPrefixToSkip ? 'has-skip' : ''}`}
                onClick={() => setBypassPrefix((b) => !b)}
                title="Click to toggle skipping leading trailing-zeros (v₁) and fixed universal signature digits (v₂) when the tower lands on a base multiple"
              >
                {bypassPrefix
                  ? hasPrefixToSkip
                    ? `v₃ Skip ON: d_${analysis.v3Start} (${analysis.v1Zeros}z + ${analysis.v2SigLen}sig)`
                    : 'Start: d_0 (no prefix zeros)'
                  : `Raw LSB: d_0${hasPrefixToSkip ? ` (${analysis.v1Zeros}z avail)` : ''}`}
              </button>
            </div>

            <div className="tv-topbar-right">
              <select
                className="tv-example-select"
                defaultValue=""
                aria-label="Load example tower"
                onChange={handleExampleSelect}
              >
                <option value="" disabled>
                  Examples…
                </option>
                {TOWER_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} — {p.subtitle}
                  </option>
                ))}
              </select>

              <button
                type="button"
                className={`tv-mini-btn ${colorMode === 'hex' ? 'is-active' : ''}`}
                onClick={() => setColorMode((m) => (m === 'gold' ? 'hex' : 'gold'))}
                title="Toggle color model between Golden Linear Ramp and 24-bit Hex ÷ Base"
              >
                {colorMode === 'hex' ? 'Color: Hex÷B' : 'Color: Linear'}
              </button>

              <button
                type="button"
                className={`tv-mini-btn ${isFloating ? 'is-active' : ''}`}
                onClick={() => {
                  setIsFloating((f) => !f);
                  setIsCollapsed(false);
                }}
                title={isFloating ? 'Dock controls back above grid' : 'Pop out controls to hover over grid'}
              >
                {isFloating ? '⊟ Dock' : '⧉ Float'}
              </button>

              {isFloating && (
                <button
                  type="button"
                  className="tv-mini-btn"
                  onClick={() => setIsCollapsed((c) => !c)}
                  title={isCollapsed ? 'Expand controls' : 'Minimize floating controls'}
                >
                  {isCollapsed ? '▾' : '—'}
                </button>
              )}

              <button
                type="button"
                className="tv-mini-btn"
                aria-label="Help"
                onClick={() => setShowHelp((s) => !s)}
              >
                ?
              </button>

              {showHelp && (
                <div className="tv-help-popover" role="dialog" aria-label="Viewer guide">
                  <p>
                    <strong>Japanese Vertical Order:</strong> Digits start at the{' '}
                    <strong>top-right</strong> cell and run <strong>downward</strong> (top-to-bottom)
                    along each vertical line; subsequent lines step <strong>right-to-left</strong>.
                  </p>
                  <p>
                    <strong>Endless Rotary Dials:</strong> Every dial spins continuously 360&deg; with
                    no upper cap (hold <code>Shift</code> for 10&times; speed, or double-click any dial
                    number to type directly). As count or column height grows, cells shrink all the way
                    down to <code>1px</code> pixels.
                  </p>
                  <p>
                    <strong>Why <i>v</i><sub>1</sub> / <i>v</i><sub>2</sub> only appear on resonant towers:</strong>{' '}
                    Most arbitrary tower indices are not divisible by <i>k</i>, so their LSB stream has no
                    trailing zeros and starts immediately at <code>d_0</code>. When{' '}
                    <i>k</i> divides the top tower index (e.g. <code>G[24, 0, 0, 0]</code> in{' '}
                    <i>F</i><sub>4</sub> = 3), <i>v</i><sub>3</sub> mode automatically skips the{' '}
                    <i>v</i><sub>1</sub> zeros and <i>v</i><sub>2</sub> fixed signature digits.
                  </p>
                </div>
              )}
            </div>
          </div>

          {!isCollapsed && (
            <div className="tv-controls-main-row">
              {/* Tower Index Squares */}
              <div className="tv-squares-group" aria-label="Tower index squares">
                {tower.map((idxVal, level) => {
                  const isRoot = level === 0;
                  return (
                    <React.Fragment key={level}>
                      {level > 0 && <span className="tv-sq-arrow">&rarr;</span>}
                      <div
                        className={`tv-tower-square ${isRoot ? 'is-root' : ''} ${
                          focusedLevel === level ? 'is-focused' : ''
                        }`}
                        onClick={() => setFocusedLevel(level)}
                      >
                        <div className="tv-sq-top">
                          <span>t<sub>{level}</sub></span>
                          {!isRoot && idxVal !== 0 ? (
                            <button
                              type="button"
                              className="tv-sq-zero"
                              title="Reset offset to 0"
                              onClick={(e) => {
                                e.stopPropagation();
                                updateSquare(level, 0);
                              }}
                            >
                              0
                            </button>
                          ) : (
                            <span>{isRoot ? 'root' : 'off'}</span>
                          )}
                        </div>

                        <RotaryDial
                          compact
                          size={48}
                          value={idxVal}
                          min={isRoot ? 0 : -Infinity}
                          max={Infinity}
                          step={1}
                          degreesPerStep={12}
                          accent={isRoot ? '#f2cc60' : '#58a6ff'}
                          displayValue={isRoot ? idxVal : idxVal >= 0 ? `+${idxVal}` : `${idxVal}`}
                          onFocusDial={() => setFocusedLevel(level)}
                          onChange={(v) => updateSquare(level, v)}
                        />
                      </div>
                    </React.Fragment>
                  );
                })}

                <div className="tv-sq-stack-btns">
                  <button
                    type="button"
                    className="tv-mini-btn"
                    onClick={addTowerLevel}
                    title="Add tower square"
                  >
                    +Sq
                  </button>
                  <button
                    type="button"
                    className="tv-mini-btn"
                    onClick={removeTowerLevel}
                    disabled={tower.length <= 1}
                    title="Remove last tower square"
                  >
                    &minus;Sq
                  </button>
                </div>
              </div>

              {/* Endless Rotary Dials Cluster */}
              <div className="tv-dials-cluster">
                <div className="tv-adic-switch-stack" role="tablist" aria-label="Adic family">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={adicKind === 'g'}
                    className={`tv-mode-pill g ${adicKind === 'g' ? 'is-active' : ''}`}
                    onClick={() => setAdicKind('g')}
                  >
                    <i>G</i>-adic (<i>F</i><sub><i>k</i></sub>)
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={adicKind === 'phi'}
                    className={`tv-mode-pill phi ${adicKind === 'phi' ? 'is-active' : ''}`}
                    onClick={() => setAdicKind('phi')}
                  >
                    <i>&phi;</i>-adic (<i>L</i><sub><i>k</i></sub>)
                  </button>
                </div>

                <RotaryDial
                  size={54}
                  value={effectiveK}
                  min={minK}
                  max={Infinity}
                  step={1}
                  degreesPerStep={14}
                  accent={adicKind === 'phi' ? '#bc8cff' : '#f2cc60'}
                  label="Base"
                  displayValue={adicKind === 'phi' ? `L${effectiveK}` : `F${effectiveK}`}
                  sublabel={`B=${analysis.radixStr.length > 7 ? analysis.radixStr.slice(0, 6) + '…' : analysis.radixStr}`}
                  onChange={(nextK) => setBaseIndex(nextK)}
                />

                <RotaryDial
                  size={54}
                  value={numDigits}
                  min={1}
                  max={Infinity}
                  step={1}
                  degreesPerStep={6}
                  accent="#3fb950"
                  label="Digits"
                  displayValue={numDigits}
                  sublabel={`${analysis.elapsedMs.toFixed(1)}ms`}
                  onChange={(nextD) => setNumDigits(nextD)}
                />

                <RotaryDial
                  size={54}
                  value={lineLength}
                  min={1}
                  max={Infinity}
                  step={1}
                  degreesPerStep={10}
                  accent="#58a6ff"
                  label="Line (TTB)"
                  displayValue={lineLength}
                  sublabel={`${gridMetrics.numCols} cols`}
                  onChange={(nextH) => setLineLength(nextH)}
                />

                <RotaryDial
                  size={54}
                  value={maxCellPx}
                  min={1}
                  max={Infinity}
                  step={1}
                  degreesPerStep={11}
                  accent="#e3b341"
                  label="Max Px"
                  displayValue={`${gridMetrics.cellPx}px`}
                  sublabel={`cap ${maxCellPx}px`}
                  onChange={(nextPx) => setMaxCellPx(nextPx)}
                />
              </div>
            </div>
          )}
        </section>

        {/* Japanese Vertical (Top-to-Bottom per column, Right-to-Left across columns) Grid */}
        <section className="tv-canvas-stage-panel" aria-label="LSB Digit Matrix">
          <div className="tv-canvas-panel-bar">
            <span>
              {inspected ? (
                <>
                  d<sub>{inspected.placeIndex}</sub> = <strong>{inspected.digit}</strong> &middot;{' '}
                  {inspectedHex} &middot; col {Math.floor(inspected.offset / gridMetrics.colLen) + 1} from right, row{' '}
                  {(inspected.offset % gridMetrics.colLen) + 1} down
                </>
              ) : (
                '—'
              )}
            </span>
            <span>
              &darr; Top-to-Bottom ({gridMetrics.colLen}/line) &middot; &larr; Right-to-Left ({gridMetrics.numCols}{' '}
              {gridMetrics.numCols === 1 ? 'line' : 'lines'} @ {gridMetrics.cellPx}px)
            </span>
          </div>

          <div ref={scrollWrapRef} className="tv-canvas-scroll">
            <canvas
              ref={canvasRef}
              className="tv-tategaki-canvas"
              onPointerMove={handleCanvasMove}
              onClick={handleCanvasMove}
            />
          </div>
        </section>
      </div>
    </div>
  );
}
