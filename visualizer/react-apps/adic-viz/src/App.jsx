import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  PRIME_BASES,
  FK_INDICES,
  computeScrubDataset
} from '../../../shared/adicAnalyzer.js';

const SUB_DIGITS = '₀₁₂₃₄₅₆₇₈₉';
const SUP_DIGITS = '⁰¹²³⁴⁵⁶⁷⁸⁹';

function toSub(val) {
  return String(val).replace(/[0-9+-]/g, ch => {
    if (ch === '+') return '₊';
    if (ch === '-') return '₋';
    return SUB_DIGITS[Number(ch)] ?? ch;
  });
}

function toSup(val) {
  return String(val).replace(/[0-9+-]/g, ch => {
    if (ch === '+') return '⁺';
    if (ch === '-') return '⁻';
    return SUP_DIGITS[Number(ch)] ?? ch;
  });
}

function formatPlainLabel(raw) {
  return String(raw)
    .replace(/_\{([^}]+)\}/g, (_, s) => toSub(s))
    .replace(/_([0-9]+)/g, (_, s) => toSub(s))
    .replace(/_φ/g, ' (φ)')
    .replace(/\^\(([^)]+)\)/g, (_, s) => toSup(s))
    .replace(/\^\{([^}]+)\}/g, (_, s) => toSup(s))
    .replace(/\^(-?[0-9]+)/g, (_, s) => toSup(s));
}

function formatMathHtml(raw) {
  const esc = String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return esc
    .replace(/_\{([^}]+)\}/g, '<sub>$1</sub>')
    .replace(/_([0-9a-zA-Zφ]+)/g, '<sub>$1</sub>')
    .replace(/\^\(([^)]+)\)/g, '<sup>$1</sup>')
    .replace(/\^\{([^}]+)\}/g, '<sup>$1</sup>')
    .replace(/\^(-?[0-9a-zA-Z]+)/g, '<sup>$1</sup>')
    .replace(/-([0-9F])/g, '−$1');
}

const HELP = {
  title:
    'Synchronized laboratory comparing classical <i>p</i>-adic (mod <i>p<sup>D</sup></i>), discrete Fibonacci <i>F<sub>k</sub></i>-adic (mod <i>F<sub>k</sub><sup>D</sup></i> with Factor-and-Project), actual Base-φ (β-expansion), and Zeckendorf Base Ordinal Sequences.',
  mode:
    'Selects the mathematical family swept by the scrubber: Rational ratios <i>a</i>/<i>b</i>, Integer sweeps, Fibonacci <i>F<sub>n</sub></i>, Lucas <i>L<sub>n</sub></i>, Golden/√5 convergents, or exact algebraic elements in ℚ(√5).',
  pBase:
    'Prime base <i>p</i> for ℤ<sub><i>p</i></sub>. Legendre (5/<i>p</i>) indicates whether <i>x</i>² − <i>x</i> − 1 splits (+1), stays inert (−1), or ramifies (0).',
  fkBase:
    'Fibonacci index <i>k</i> for ℤ<sub><i>F<sub>k</sub></i></sub> (<code>gAdic</code>). Composite bases use Factor-and-Project on shared denominator factors.',
  trackP:
    'Least-significant-first <i>p</i>-adic digits modulo <i>p<sup>D</sup></i>. Rationals become periodic; split ℚ(√5) irrationals expand aperiodically via Hensel lifting.',
  trackF:
    'Least-significant-first <i>F<sub>k</sub></i>-adic digits modulo <i>F<sub>k</sub><sup>D</sup></i> with Factor-and-Project zero-divisor decomposition.',
  trackPhi:
    'Canonical greedy Base-φ β-expansion (Σ <i>c<sub>e</sub></i> φ<sup><i>e</i></sup>, <i>c<sub>e</sub>c</i><sub><i>e</i>−1</sub> = 0). Elements of ℤ[φ] terminate finitely while rationals 1/<i>b</i> repeat.',
  trackOrd:
    'Canonical Zeckendorf GMT ordinal sum. Struck-through ordinals satisfy <i>k</i> | <i>r</i> and vanish modulo <i>F<sub>k</sub></i>.',
  zoneWindow:
    '3-Zone <i>G</i>-adic Boundary Law for <i>F<sub>N</sub></i> (<i>N</i> = <i>k</i>·<i>u</i>·<i>F<sub>k</sub></i><sup><i>v</i>−1</sup>): <b>Zone 1</b> [0..<i>z</i><sub>1</sub>−1] has <i>v</i> zeros; <b>Zone 2</b> [<i>z</i><sub>1</sub>..<i>z</i><sub>3</sub>−1] locks ~2<i>v</i> frozen signature digits (±<i>u</i>·<i>S</i><sub>∞</sub>); <b>Zone 3</b> [<i>z</i><sub>3</sub>..∞) jumps directly to the live −(5/24)<i>u</i><sup>3</sup> innovation boundary.'
};

function HelpBadge({ html, bottom = false }) {
  const plain = String(html).replace(/<[^>]+>/g, '');
  return (
    <span className={`help-wrap ${bottom ? 'tip-bottom' : ''}`} aria-label={plain} tabIndex={0}>
      <span className="help-badge">?</span>
      <span className="help-tip" dangerouslySetInnerHTML={{ __html: html }} />
    </span>
  );
}

function digitColor(digit, base) {
  if (digit === 0) return '#0d1117';
  const norm = base <= 2 ? 0.55 : (digit - 1) / Math.max(1, base - 2);
  const hue = (195 + norm * 210) % 360;
  const light = 46 + (digit % 2) * 7;
  return `hsl(${hue.toFixed(0)}, 78%, ${light}%)`;
}

function periodSummary(adic) {
  if (!adic || !adic.available) return 'Inert';
  if (adic.isAperiodicAlgebraic) return 'Aperiodic';
  if (!adic.cycle) return '—';
  if (adic.cycle.terminates) return 'Term (0̄)';
  if (adic.cycle.periodLength !== null) return `L = ${adic.cycle.periodLength}`;
  return 'Astrolarge';
}

function isDigitInCycle(cycle, idx) {
  if (!cycle || cycle.terminates || cycle.periodLength === null || cycle.periodLength === 0) return false;
  return idx >= cycle.prePeriod && idx < cycle.prePeriod + cycle.periodLength;
}

function digitZoneClass(adic, idx) {
  if (!adic || !adic.zoneInfo || adic.zoneInfo.zeroBoundary <= 0) return '';
  const absPos = (adic.startDigitIndex || 0) + idx;
  if (absPos < adic.zoneInfo.zeroBoundary) return 'zone-z1';
  if (absPos < adic.zoneInfo.innovationBoundary) return 'zone-z2';
  return 'zone-z3';
}

export default function App() {
  const [mode, setMode] = useState('ratio');
  const [cursor, setCursor] = useState(14);
  const [ratioAxis, setRatioAxis] = useState('den');
  const [fixedNum, setFixedNum] = useState(5);
  const [fixedDen, setFixedDen] = useState(14);
  const [algPreset, setAlgPreset] = useState('sqrt5_ratios');
  const [adicWindow, setAdicWindow] = useState('raw');
  const [ladderAxis, setLadderAxis] = useState('v');
  const [ladderU, setLadderU] = useState(1);
  const [ladderV, setLadderV] = useState(18);
  const [pBaseIdx, setPBaseIdx] = useState(PRIME_BASES.indexOf(11));
  const [fkIndex, setFkIndex] = useState(8);
  const [numDigits, setNumDigits] = useState(16);
  const [windowSize, setWindowSize] = useState(44);
  const [isPlaying, setIsPlaying] = useState(false);

  const pCanvasRef = useRef(null);
  const fCanvasRef = useRef(null);

  const activePrime = PRIME_BASES[pBaseIdx] || 11;
  const cursorMin = (mode === 'ratio' && ratioAxis === 'den') ||
                    mode === 'golden_ladder' ||
                    mode === 'convergent_phi' ||
                    mode === 'convergent_sqrt5' ||
                    (mode === 'algebraic' && algPreset !== 'phi_powers') ? 1 : 0;
  const cursorMax = mode === 'golden_ladder' && ladderAxis === 'v' ? 48 : 240;

  const dataset = useMemo(() => computeScrubDataset({
    mode,
    cursor: Math.max(cursorMin, Math.min(cursorMax, cursor)),
    windowSize,
    pBase: activePrime,
    fkIndex,
    numDigits,
    stride: 1,
    fixedNum,
    fixedDen,
    ratioAxis,
    algPreset,
    adicWindow,
    ladderAxis,
    ladderU,
    ladderV,
    includeMatrix: false
  }), [mode, cursor, cursorMin, cursorMax, windowSize, activePrime, fkIndex, numDigits, fixedNum, fixedDen, ratioAxis, algPreset, adicWindow, ladderAxis, ladderU, ladderV]);

  useEffect(() => {
    if (!isPlaying) return undefined;
    const id = setInterval(() => {
      setCursor(prev => (prev >= cursorMax ? cursorMin : prev + 1));
    }, 140);
    return () => clearInterval(id);
  }, [isPlaying, cursorMin, cursorMax]);

  useEffect(() => {
    const draw = (canvas, key) => {
      if (!canvas) return;
      const rows = dataset.rows;
      const D = numDigits;
      const W = rows.length;
      const dpr = window.devicePixelRatio || 1;
      const cssW = canvas.clientWidth || 420;
      const rowH = 11;
      const topPad = 22;
      const leftPad = 56;
      const rightPad = 8;
      const cssH = topPad + W * rowH + 8;
      canvas.style.height = `${cssH}px`;
      canvas.width = Math.floor(cssW * dpr);
      canvas.height = Math.floor(cssH * dpr);

      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#0b0f17';
      ctx.fillRect(0, 0, cssW, cssH);

      const gridW = Math.max(60, cssW - leftPad - rightPad);
      const cellW = gridW / D;
      const isShiftedZone = key === 'fAdic' && dataset.active.fAdic?.zoneInfo && dataset.adicWindow !== 'raw';

      ctx.font = '10px ui-monospace, monospace';
      ctx.fillStyle = '#8b949e';
      ctx.textAlign = 'center';
      for (let j = 0; j < D; j += D > 14 ? 2 : 1) {
        ctx.fillText(isShiftedZone ? `+${j}` : `d${toSub(j)}`, leftPad + (j + 0.5) * cellW, 14);
      }

      rows.forEach((row, rIdx) => {
        const adic = row[key];
        const y = topPad + rIdx * rowH;
        if (row.isCursor || rIdx % 4 === 0) {
          ctx.textAlign = 'right';
          ctx.fillStyle = row.isCursor ? '#f2cc60' : '#6e7681';
          ctx.fillText(formatPlainLabel(row.probe.shortLabel).slice(0, 7), leftPad - 8, y + rowH - 2);
        }
        if (adic.isProjected) {
          ctx.fillStyle = adic.isPartialZeroDivisor ? '#ff7b72' : '#f2cc60';
          ctx.fillRect(leftPad - 4, y + 1, 2.5, rowH - 2);
        }
        if (!adic.available) {
          ctx.fillStyle = 'rgba(139,148,158,0.12)';
          ctx.fillRect(leftPad, y + 1, gridW, rowH - 2);
          return;
        }
        for (let j = 0; j < D; j++) {
          const dg = adic.digits[j] ?? 0;
          ctx.fillStyle = digitColor(dg, adic.base);
          ctx.fillRect(leftPad + j * cellW + 0.5, y + 0.5, Math.max(1, cellW - 1), rowH - 1);
        }
        if (key === 'fAdic' && adic.zoneInfo && adic.zoneInfo.zeroBoundary > 0) {
          const startIdx = adic.startDigitIndex || 0;
          const z1Rel = adic.zoneInfo.zeroBoundary - startIdx;
          const z3Rel = adic.zoneInfo.innovationBoundary - startIdx;
          if (z1Rel > 0 && z1Rel < D) {
            ctx.fillStyle = '#38bdf8';
            ctx.fillRect(leftPad + z1Rel * cellW - 0.8, y, 1.6, rowH);
          }
          if (z3Rel > 0 && z3Rel < D) {
            ctx.fillStyle = '#f2cc60';
            ctx.fillRect(leftPad + z3Rel * cellW - 0.8, y, 1.6, rowH);
          }
        }
        if (row.isCursor) {
          ctx.strokeStyle = '#f2cc60';
          ctx.lineWidth = 1.6;
          ctx.strokeRect(leftPad - 0.5, y - 0.5, gridW + 1, rowH + 1);
        }
      });
    };

    draw(pCanvasRef.current, 'pAdic');
    draw(fCanvasRef.current, 'fAdic');
  }, [dataset, numDigits]);

  const handleCanvasClick = (e, canvas) => {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const rIdx = Math.floor((e.clientY - rect.top - 22) / 11);
    if (rIdx >= 0 && rIdx < dataset.rows.length) {
      setCursor(dataset.rows[rIdx].step);
    }
  };

  return (
    <div className="adic-app-shell">
      <div className="adic-root">
        <aside className="adic-panel">
          <div className="adic-header">
            <div>
              <div className="adic-title-row">
                <h1 className="adic-title">Adic &amp; Base-φ Scrubber</h1>
                <HelpBadge html={HELP.title} />
              </div>
              <p className="adic-subtitle"><i>p</i>-adic · <i>F<sub>k</sub></i>-adic (Factor &amp; Project) · Base-φ · Zeckendorf Ordinals</p>
            </div>
            <span className="badge-perf">{dataset.computeMs} ms</span>
          </div>

          <div className="adic-field">
            <label><span className="lbl-inline">Scrub Family <HelpBadge html={HELP.mode} /></span></label>
            <select value={mode} onChange={e => setMode(e.target.value)}>
              <option value="ratio">Rational Ratio Scrubber (a / b)</option>
              <option value="integer">Integer Sweep (x)</option>
              <option value="fibonacci">Fibonacci Sequence (Fₙ)</option>
              <option value="golden_ladder">Golden Power Ladder (F_{'{k·u·Fₖ^{v−1}}'})</option>
              <option value="lucas">Lucas Sequence (Lₙ)</option>
              <option value="convergent_phi">Golden Convergents (Fₙ₊₁ / Fₙ → φ)</option>
              <option value="convergent_sqrt5">Root-5 Convergents (Lₙ / Fₙ → √5)</option>
              <option value="algebraic">Exact Algebraic Irrationals in ℚ(√5)</option>
            </select>
          </div>

          {mode === 'ratio' && (
            <div className="adic-row-2">
              <div className="adic-field">
                <label>Scrub Axis</label>
                <select value={ratioAxis} onChange={e => setRatioAxis(e.target.value)}>
                  <option value="den">Denominator b</option>
                  <option value="num">Numerator a</option>
                  <option value="farey">Affine (a + s) / (b + s)</option>
                </select>
              </div>
              {ratioAxis !== 'num' ? (
                <div className="adic-field">
                  <label><span>Numerator <i>a</i></span><span className="adic-mono">{fixedNum}</span></label>
                  <input type="range" min="-24" max="55" value={fixedNum} onChange={e => setFixedNum(Number(e.target.value))} />
                </div>
              ) : (
                <div className="adic-field">
                  <label><span>Denominator <i>b</i></span><span className="adic-mono">{fixedDen}</span></label>
                  <input type="range" min="1" max="55" value={fixedDen} onChange={e => setFixedDen(Number(e.target.value))} />
                </div>
              )}
            </div>
          )}

          {mode === 'golden_ladder' && (
            <div className="adic-row-2">
              <div className="adic-field">
                <label>Ladder Axis</label>
                <select value={ladderAxis} onChange={e => setLadderAxis(e.target.value)}>
                  <option value="v">Zero Depth v</option>
                  <option value="u">Coprime Unit u</option>
                </select>
              </div>
              {ladderAxis === 'v' ? (
                <div className="adic-field">
                  <label><span>Unit <i>u</i><sub>#</sub></span><span className="adic-mono">{ladderU}</span></label>
                  <input type="range" min="1" max="32" value={ladderU} onChange={e => setLadderU(Number(e.target.value))} />
                </div>
              ) : (
                <div className="adic-field">
                  <label><span>Depth <i>v</i></span><span className="adic-mono">{ladderV}</span></label>
                  <input type="range" min="1" max="36" value={ladderV} onChange={e => setLadderV(Number(e.target.value))} />
                </div>
              )}
            </div>
          )}

          {(mode === 'fibonacci' || mode === 'golden_ladder') && (
            <div className="adic-field">
              <label>
                <span className="lbl-inline"><span><i>F<sub>k</sub></i>-adic LSB Zone Window</span> <HelpBadge html={HELP.zoneWindow} /></span>
                <span className="adic-mono">{adicWindow === 'raw' ? 'd₀..' : adicWindow === 'zone2' ? 'dᵥ..' : 'd₃ᵥ..'}</span>
              </label>
              <div className="zone-seg" role="group" aria-label="Fk-adic LSB Zone Window">
                <button type="button" className={`zone-seg-btn ${adicWindow === 'raw' ? 'active' : ''}`} onClick={() => setAdicWindow('raw')}>
                  <i>v</i><sub>1</sub> Raw [<i>d</i><sub>0</sub>]
                </button>
                <button type="button" className={`zone-seg-btn ${adicWindow === 'zone2' ? 'active' : ''}`} onClick={() => setAdicWindow('zone2')}>
                  <i>v</i><sub>2</sub> Sig [<i>d<sub>v</sub></i>]
                </button>
                <button type="button" className={`zone-seg-btn ${adicWindow === 'zone3' ? 'active' : ''}`} onClick={() => setAdicWindow('zone3')}>
                  <i>v</i><sub>3</sub> Innov [<i>d</i><sub>3<i>v</i></sub>]
                </button>
              </div>
            </div>
          )}

          {mode === 'algebraic' && (
            <div className="adic-field">
              <label>Algebraic ℚ(√5) Family</label>
              <select value={algPreset} onChange={e => setAlgPreset(e.target.value)}>
                <option value="phi_ratios">Golden Fractions: φ / s</option>
                <option value="sqrt5_ratios">Root-5 Fractions: √5 / s</option>
                <option value="phi_powers">Two-Sided Powers: φˢ⁻⁸</option>
              </select>
            </div>
          )}

          <div className="adic-scrubber-box">
            <div className="adic-field">
              <label>
                <span>Cursor <i>s</i> = {Math.min(cursorMax, cursor)}</span>
                <code className="probe-pill" dangerouslySetInnerHTML={{ __html: formatMathHtml(dataset.active.probe.label) }} />
              </label>
              <input type="range" min={cursorMin} max={cursorMax} value={Math.min(cursorMax, cursor)} onChange={e => setCursor(Number(e.target.value))} />
            </div>
            <div className="adic-btn-row">
              <button type="button" className="adic-btn adic-btn-primary" onClick={() => setIsPlaying(p => !p)}>
                {isPlaying ? 'Pause' : 'Auto-Scrub'}
              </button>
              <button type="button" className="adic-btn adic-btn-secondary" onClick={() => setCursor(c => Math.max(cursorMin, c - 1))}>−1</button>
              <button type="button" className="adic-btn adic-btn-secondary" onClick={() => setCursor(c => Math.min(cursorMax, c + 1))}>+1</button>
              <button type="button" className="adic-btn adic-btn-ghost" onClick={() => { setIsPlaying(false); setCursor(Math.max(cursorMin, 6)); }}>Reset</button>
            </div>
          </div>

          <div className="base-box">
            <div className="adic-field">
              <label>
                <span className="lbl-inline"><span><i>p</i>-adic Base <i>p</i></span> <HelpBadge html={HELP.pBase} /></span>
                <span className="adic-mono"><i>p</i> = {dataset.pMeta.p} · π = {dataset.pMeta.pisano}</span>
              </label>
              <input type="range" min="0" max={PRIME_BASES.length - 1} value={pBaseIdx} onChange={e => setPBaseIdx(Number(e.target.value))} />
              <div className="meta-pills">
                <span className={`mini-pill ${dataset.pMeta.legendre5 === 1 ? 'pill-green' : 'pill-muted'}`}>
                  (5/{dataset.pMeta.p}): {dataset.pMeta.regime}
                </span>
              </div>
            </div>

            <div className="adic-field">
              <label>
                <span className="lbl-inline"><span><i>F<sub>k</sub></i>-adic Base</span> <HelpBadge html={HELP.fkBase} /></span>
                <span className="adic-mono"><i>F</i><sub>{dataset.fkMeta.k}</sub> = {String(dataset.fkMeta.baseBig)}</span>
              </label>
              <input type="range" min={FK_INDICES[0]} max={FK_INDICES[FK_INDICES.length - 1]} value={fkIndex} onChange={e => setFkIndex(Number(e.target.value))} />
              <div className="meta-pills">
                <span className={`mini-pill ${dataset.fkMeta.isPrime ? 'pill-green' : 'pill-coral'}`}>
                  {dataset.fkMeta.isPrime
                    ? <>Prime <i>F</i><sub>{dataset.fkMeta.k}</sub></>
                    : <span dangerouslySetInnerHTML={{ __html: `Composite (${formatMathHtml(dataset.fkMeta.factorStr)})` }} />}
                </span>
              </div>
            </div>
          </div>

          <div className="adic-row-2">
            <div className="adic-field">
              <label><span>Digits <i>D</i></span><span className="adic-mono">{numDigits}</span></label>
              <input type="range" min="8" max="28" step="2" value={numDigits} onChange={e => setNumDigits(Number(e.target.value))} />
            </div>
            <div className="adic-field">
              <label><span>Window</span><span className="adic-mono">{windowSize}</span></label>
              <input type="range" min="24" max="72" step="4" value={windowSize} onChange={e => setWindowSize(Number(e.target.value))} />
            </div>
          </div>

          <div className="adic-metrics">
            <div className="adic-metric-card">
              <div className="adic-metric-val c-blue">{periodSummary(dataset.active.pAdic)}</div>
              <div className="adic-metric-lbl">{dataset.pMeta.p}-adic</div>
            </div>
            <div className="adic-metric-card">
              <div className="adic-metric-val c-purple">{periodSummary(dataset.active.fAdic)}</div>
              <div className="adic-metric-lbl"><i>F</i><sub>{dataset.fkMeta.k}</sub>-adic</div>
            </div>
            <div className="adic-metric-card">
              <div className="adic-metric-val c-gold">{dataset.active.basePhi.terminates ? 'Finite' : `L = ${dataset.active.basePhi.periodLength}`}</div>
              <div className="adic-metric-lbl">Base-φ</div>
            </div>
          </div>
        </aside>

        <section className="adic-viz-col">
          <div className="adic-panel">
            <div className="carpet-grid">
              <div className="carpet-col">
                <div className="carpet-col-hdr">
                  <span className="c-blue">Classical {dataset.pMeta.p}-adic Stream</span>
                  <span className="adic-mono">Raw [<i>d</i><sub>0</sub>..] mod {dataset.pMeta.p}<sup>{numDigits}</sup></span>
                </div>
                <canvas ref={pCanvasRef} className="carpet-canvas" onClick={e => handleCanvasClick(e, pCanvasRef.current)} />
              </div>
              <div className="carpet-col">
                <div className="carpet-col-hdr">
                  <span className="c-purple"><i>F</i><sub>{dataset.fkMeta.k}</sub>-adic Stream (Base {String(dataset.fkMeta.baseBig)})</span>
                  <span className="adic-mono">
                    {(mode === 'fibonacci' || mode === 'golden_ladder') && adicWindow === 'zone2'
                      ? <>Zone 2 Sig [<i>d<sub>v</sub></i>..]</>
                      : (mode === 'fibonacci' || mode === 'golden_ladder') && adicWindow === 'zone3'
                        ? <>Zone 3 Innov [<i>d</i><sub>3<i>v</i></sub>..]</>
                        : <>Factor &amp; Project</>}
                  </span>
                </div>
                <canvas ref={fCanvasRef} className="carpet-canvas" onClick={e => handleCanvasClick(e, fCanvasRef.current)} />
              </div>
            </div>
          </div>

          <div className="adic-panel">
            <div className="track-card">
              <div className="track-hdr">
                <span className="lbl-inline c-blue">1. {dataset.pMeta.p}-adic Expansion <HelpBadge html={HELP.trackP} bottom /></span>
                <div className="track-badges">
                  {dataset.active.pAdic.isProjected && (
                    <span className="mini-pill pill-gold">Pole 1/{String(dataset.active.pAdic.bParallel)} · /{String(dataset.active.pAdic.bPerp)}</span>
                  )}
                  <span className="mini-pill pill-blue">val = {dataset.active.pAdic.netValuationLabel}</span>
                </div>
              </div>
              {dataset.active.pAdic.available ? (
                <div className="digit-strip">
                  {dataset.active.pAdic.digits.map((dg, idx) => (
                    <span key={idx} className={`digit-chip ${isDigitInCycle(dataset.active.pAdic.cycle, idx) ? 'in-cycle' : ''}`}>
                      <small>d<sub>{idx}</sub></small><strong>{dg}</strong>
                    </span>
                  ))}
                </div>
              ) : (
                <div className="adic-mono">{dataset.active.pAdic.reason}</div>
              )}
            </div>

            <div className="track-card">
              <div className="track-hdr">
                <span className="lbl-inline c-purple"><span>2. <i>F</i><sub>{dataset.fkMeta.k}</sub>-adic Expansion (Factor &amp; Project)</span> <HelpBadge html={HELP.trackF} bottom /></span>
                <div className="track-badges">
                  {dataset.active.fAdic.isProjected && (
                    <span className={`mini-pill ${dataset.active.fAdic.isPartialZeroDivisor ? 'pill-coral' : 'pill-gold'}`}>
                      Factored 1/{String(dataset.active.fAdic.bParallel)} · Cofactor /{String(dataset.active.fAdic.bPerp)}
                    </span>
                  )}
                  {dataset.active.fAdic.zoneInfo && dataset.active.fAdic.zoneInfo.zeroBoundary > 0 && (
                    <>
                      <span className="mini-pill pill-muted"><i>v</i><sub>1</sub>: [0..{dataset.active.fAdic.zoneInfo.zeroBoundary - 1}]</span>
                      <span className="mini-pill pill-blue"><i>v</i><sub>2</sub>: [{dataset.active.fAdic.zoneInfo.zeroBoundary}..{dataset.active.fAdic.zoneInfo.innovationBoundary - 1}]</span>
                      <span className="mini-pill pill-gold"><i>v</i><sub>3</sub>: <i>d</i><sub>{dataset.active.fAdic.zoneInfo.innovationBoundary}</sub>+</span>
                    </>
                  )}
                  <span className="mini-pill pill-purple">val = {dataset.active.fAdic.netValuationLabel}</span>
                </div>
              </div>
              {dataset.active.fAdic.available ? (
                <div className="digit-strip">
                  {dataset.active.fAdic.digits.map((dg, idx) => {
                    const absIdx = (dataset.active.fAdic.startDigitIndex || 0) + idx;
                    return (
                      <span key={idx} className={`digit-chip ${digitZoneClass(dataset.active.fAdic, idx)} ${isDigitInCycle(dataset.active.fAdic.cycle, idx) ? 'in-cycle-purple' : ''}`}>
                        <small>d<sub>{absIdx}</sub></small><strong>{dg}</strong>
                      </span>
                    );
                  })}
                </div>
              ) : (
                <div className="adic-mono">{dataset.active.fAdic.reason}</div>
              )}
            </div>

            <div className="track-card">
              <div className="track-hdr">
                <span className="lbl-inline c-gold">3. Actual Base-φ β-Expansion <HelpBadge html={HELP.trackPhi} bottom /></span>
                <span className={`mini-pill ${dataset.active.basePhi.terminates ? 'pill-green' : 'pill-gold'}`}>
                  {dataset.active.basePhi.terminates ? 'Exact Finite β-Stream' : <>Periodic <i>L</i><sub>φ</sub> = {dataset.active.basePhi.periodLength}</>}
                </span>
              </div>
              <code className="phi-formatted" dangerouslySetInnerHTML={{ __html: formatMathHtml(dataset.active.basePhi.formatted) }} />
            </div>

            <div className="track-card">
              <div className="track-hdr">
                <span className="lbl-inline c-green">4. Base Ordinal Sequence (Zeckendorf GMT) <HelpBadge html={HELP.trackOrd} bottom /></span>
                <span className="mini-pill pill-green">{dataset.active.numOrdinals.roots.length} Ordinals</span>
              </div>
              <div className="ord-chips">
                {dataset.active.numOrdinals.roots.length > 0
                  ? dataset.active.numOrdinals.roots.map(r => (
                      <span key={r} className={`ord-chip ${dataset.active.numOrdinals.vanishingInFk.includes(r) ? 'ord-vanish' : ''}`}>
                        <i>F</i><sub>{r}</sub>
                      </span>
                    ))
                  : <code className="adic-mono" dangerouslySetInnerHTML={{ __html: formatMathHtml(dataset.active.numOrdinals.formatted) }} />}
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
