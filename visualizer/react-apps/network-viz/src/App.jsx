import React from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceDot
} from 'recharts';
import { useGoldenTrainer } from './hooks/useGoldenTrainer';
import './index.css';

const SUB_DIGITS = '₀₁₂₃₄₅₆₇₈₉';

function toSub(val) {
  return String(val).replace(/[0-9+-]/g, ch => {
    if (ch === '+') return '₊';
    if (ch === '-') return '₋';
    return SUB_DIGITS[Number(ch)] ?? ch;
  });
}

const HELP = {
  trainer:
    'A Kolmogorov–Arnold Network (KAN) places learnable functions on edges rather than fixed weights. Here each edge stores an exact Zeckendorf polynomial (<code>GoldenDorf</code>) updated via symbolic integer division.',
  waveform:
    'Continuous reference signal sampled across Segments, scaled by Amplitude, and factored into signed non-consecutive Fibonacci sums <i>T<sub>i</sub></i>.',
  engine:
    'Lucas-Shift (<code>gDiv</code>/<code>gMul</code>) uses symmetric Lucas butterfly shifts <i>F<sub>a</sub></i>·<i>L<sub>k</sub></i> = <i>F</i><sub><i>a</i>+<i>k</i></sub> + (−1)<sup><i>k</i></sup><i>F</i><sub><i>a</i>−<i>k</i></sub>. Classic Zeckendorf uses greedy Fibonacci trial subtraction.',
  bias:
    'Euclidean division splits error into Quotient <i>Q<sub>i</sub></i> and Remainder <i>R<sub>i</sub></i>. When enabled, <i>R<sub>i</sub></i> is stored in additive Bias <i>B<sub>i</sub></i>. When disabled, sub-carrier remainders are dropped, exposing Φ<sub><i>i</i></sub>·<i>X</i>.',
  segments:
    'Number of discrete spatial spline segments (<i>s</i><sub>0</sub> … <i>s</i><sub><i>N</i>−1</sub>) partitioning the horizontal domain.',
  amplitude:
    'Vertical integer quantization multiplier applied before factoring continuous samples into Fibonacci roots.',
  carrier:
    'Shared Fibonacci carrier input <i>X</i> = <i>F<sub>k</sub></i> multiplied by every segment Weight grammar Φ<sub><i>i</i></sub>. Larger <i>X</i> yields coarser quotient steps and shifts fine detail into Bias <i>B<sub>i</sub></i>.',
  lr:
    'Symbolic step divisor <i>F</i><sub>lr</sub>. At <i>F</i><sub>2</sub> = 1, exact division solves every segment in 1 epoch (1-Shot). Larger divisors damp updates by ⌊Δ / <i>F</i><sub>lr</sub>⌋.',
  epochs: 'Number of forward + symbolic division backward passes executed.',
  lossRoots:
    'Total count of active Fibonacci root terms remaining across all segment residual polynomials <i>L<sub>i</sub></i> = <i>T<sub>i</sub></i> − <i>Y<sub>i</sub></i>.',
  maxErr: 'Largest absolute integer residual |<i>T<sub>i</sub></i> − <i>Y<sub>i</sub></i>| across all spline segments.',
  inspector:
    'Displays the exact symbolic Edge Grammar (Zeckendorf polynomial decomposition) for the selected segment <i>s<sub>i</sub></i>.',
  adicBase:
    'Selects the Fibonacci base <i>F<sub>k</sub></i> (5, 13, 55, or 233) used to compute the Hensel / <i>G</i>-adic digit expansion of output <i>Y<sub>i</sub></i>.',
  weightRow:
    'Multiplicative Weight Edge Grammar Φ<sub><i>i</i></sub> = ⌊<i>T<sub>i</sub></i> / <i>X</i>⌋: coarse carrier quotient learned by symbolic division.',
  biasRow:
    'Additive Bias Edge Grammar <i>B<sub>i</sub></i> = <i>T<sub>i</sub></i> mod <i>X</i> (|<i>B<sub>i</sub></i>| &lt; <i>X</i>): sub-carrier remainder below Carrier <i>X</i>.',
  adicRow:
    'Least-significant-first base-<i>F<sub>k</sub></i> <i>G</i>-adic digits [<i>d</i><sub>0</sub>, <i>d</i><sub>1</sub>, …]<sub><i>G</i></sub> where |<i>Y<sub>i</sub></i>| ≡ Σ <i>d<sub>j</sub></i> <i>F<sub>k</sub><sup>j</sup></i>, plus valuation val.',
  spatial:
    'Spatial Domain compares the thick coral Target band (<i>T<sub>i</sub></i>) against the thinner cyan Network Output (<i>Y<sub>i</sub></i>) and dashed violet Quotient staircase (Φ<sub><i>i</i></sub>·<i>X</i>).',
  spectral:
    'Spectral Domain counts how frequently each Fibonacci basis <i>F<sub>k</sub></i> appears across all Weight grammars (Φ<sub><i>i</i></sub>) and Bias grammars (<i>B<sub>i</sub></i>).'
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

function App() {
  const {
    targetType, setTargetType,
    resolution, setResolution,
    amplitude, setAmplitude,
    carrierRoot, setCarrierRoot,
    lrVal, setLrVal,
    useBias, setUseBias,
    divisionMode, setDivisionMode,
    adicBaseIdx, setAdicBaseIdx,
    selectedSegment, setSelectedSegment,
    epoch,
    lossRoots,
    maxAbsError,
    isTraining,
    isConverged,
    targetCurve,
    outputCurve,
    quotientCurve,
    spectralData,
    biasSpectralData,
    segmentInspector,
    fibValue,
    startTraining,
    stepSingleEpoch,
    resetNetwork
  } = useGoldenTrainer();

  const spatialData = targetCurve.map((tVal, i) => ({
    index: i,
    name: `s${toSub(i)}`,
    target: Number(tVal.toFixed(2)),
    output: Number((outputCurve[i] ?? 0).toFixed(2)),
    quotient: Number((quotientCurve[i] ?? 0).toFixed(2))
  }));

  const allSpecKeys = Array.from(
    new Set([
      ...Object.keys(spectralData).map(Number),
      ...Object.keys(biasSpectralData).map(Number)
    ])
  ).sort((a, b) => a - b);

  const spectralChartData = allSpecKeys.map(k => ({
    root: `F${toSub(k)}`,
    weightCount: spectralData[k] || 0,
    biasCount: biasSpectralData[k] || 0
  }));

  const lrFib = Number(fibValue(lrVal));
  const carrierFib = Number(fibValue(carrierRoot));
  const activePoint = spatialData[selectedSegment] || null;

  return (
    <div className="dashboard">
      <div className="panel controls-panel">
        <div>
          <div className="header-row">
            <h1 className="lbl-inline">
              Golden KAN Trainer <HelpBadge html={HELP.trainer} />
            </h1>
            <span className={`status-badge ${isConverged ? 'badge-ok' : isTraining ? 'badge-run' : 'badge-idle'}`}>
              {isConverged ? 'CONVERGED' : isTraining ? 'TRAINING' : 'READY'}
            </span>
          </div>
          <p className="subtitle">Symbolic Lucas-Shift Division &amp; <i>G</i>-adic Spline Inspector</p>
        </div>

        <div className="control-group">
          <label>
            <span className="lbl-inline">Target Waveform <HelpBadge html={HELP.waveform} /></span>
          </label>
          <select value={targetType} onChange={e => setTargetType(e.target.value)} disabled={isTraining}>
            <option value="sine">Sine Wave — sin(2πx)</option>
            <option value="harmonic">Harmonic — 0.7·sin(2πx) + 0.35·cos(6πx)</option>
            <option value="parabola">Parabola — (2x − 1)²</option>
            <option value="step">Step Discontinuity</option>
          </select>
        </div>

        <div className="control-row-2">
          <div className="control-group">
            <label>
              <span className="lbl-inline">Division Engine <HelpBadge html={HELP.engine} /></span>
            </label>
            <select value={divisionMode} onChange={e => setDivisionMode(e.target.value)} disabled={isTraining}>
              <option value="lucas">Lucas-Shift (gDiv/gMul)</option>
              <option value="zeckendorf">Classic Zeckendorf</option>
            </select>
          </div>

          <div className="control-group">
            <label>
              <span className="lbl-inline">Remainder Bias <HelpBadge html={HELP.bias} /></span>
            </label>
            <select
              value={useBias ? 'true' : 'false'}
              onChange={e => setUseBias(e.target.value === 'true')}
              disabled={isTraining}
            >
              <option value="true">Enabled (Exact Tᵢ)</option>
              <option value="false">Disabled (Quotient Only)</option>
            </select>
          </div>
        </div>

        <div className="control-group">
          <label>
            <span className="lbl-inline">Spline Segments <HelpBadge html={HELP.segments} /></span>
            <span className="val-display">{resolution}</span>
          </label>
          <input
            type="range"
            min="8"
            max="64"
            step="4"
            value={resolution}
            onChange={e => setResolution(parseInt(e.target.value, 10))}
            disabled={isTraining}
          />
        </div>

        <div className="control-group">
          <label>
            <span className="lbl-inline">Quantization Amplitude <HelpBadge html={HELP.amplitude} /></span>
            <span className="val-display">{amplitude}</span>
          </label>
          <input
            type="range"
            min="21"
            max="987"
            step="13"
            value={amplitude}
            onChange={e => setAmplitude(parseInt(e.target.value, 10))}
            disabled={isTraining}
          />
        </div>

        <div className="control-row-2">
          <div className="control-group">
            <label>
              <span className="lbl-inline">Carrier <i>X</i> <HelpBadge html={HELP.carrier} /></span>
              <span className="val-display"><i>F</i><sub>{carrierRoot}</sub> = {carrierFib}</span>
            </label>
            <input
              type="range"
              min="3"
              max="10"
              step="1"
              value={carrierRoot}
              onChange={e => setCarrierRoot(parseInt(e.target.value, 10))}
              disabled={isTraining}
            />
          </div>

          <div className="control-group">
            <label>
              <span className="lbl-inline">LR Divisor <HelpBadge html={HELP.lr} /></span>
              <span className="val-display"><i>F</i><sub>{lrVal}</sub> = {lrFib} {lrVal === 2 ? '(1×)' : ''}</span>
            </label>
            <input
              type="range"
              min="2"
              max="7"
              step="1"
              value={lrVal}
              onChange={e => setLrVal(parseInt(e.target.value, 10))}
            />
          </div>
        </div>

        <div className="button-group">
          <button className="btn-primary" onClick={startTraining}>
            {isTraining ? 'Pause' : isConverged ? 'Re-Train' : 'Train Network'}
          </button>
          <button className="btn-secondary" onClick={stepSingleEpoch} disabled={isTraining || isConverged}>
            Step 1 Epoch
          </button>
          <button className="btn-ghost" onClick={resetNetwork} disabled={isTraining}>
            Reset
          </button>
        </div>

        <div className="metrics-grid">
          <div className="metric-card">
            <div className="metric-val">{epoch}</div>
            <div className="metric-label lbl-inline">Epochs <HelpBadge html={HELP.epochs} /></div>
          </div>
          <div className="metric-card">
            <div className="metric-val" style={{ color: lossRoots === 0 ? '#3fb950' : '#ff7b72' }}>
              {lossRoots}
            </div>
            <div className="metric-label lbl-inline">Loss Roots <HelpBadge html={HELP.lossRoots} /></div>
          </div>
          <div className="metric-card">
            <div className="metric-val" style={{ color: maxAbsError === 0 ? '#3fb950' : '#f2cc60' }}>
              {maxAbsError}
            </div>
            <div className="metric-label lbl-inline"><span>Max |<i>L<sub>i</sub></i>|</span> <HelpBadge html={HELP.maxErr} /></div>
          </div>
        </div>

        {segmentInspector && (
          <div className="inspector-box">
            <div className="inspector-header">
              <span className="lbl-inline">
                <span>Segment &amp; Edge Grammar (<i>s</i><sub>{segmentInspector.index}</sub>)</span> <HelpBadge html={HELP.inspector} />
              </span>
              <div className="adic-select-inline">
                <span className="lbl-inline">Base <HelpBadge html={HELP.adicBase} /></span>
                <select value={adicBaseIdx} onChange={e => setAdicBaseIdx(parseInt(e.target.value, 10))}>
                  <option value={5}>F₅ (5)</option>
                  <option value={7}>F₇ (13)</option>
                  <option value={10}>F₁₀ (55)</option>
                  <option value={13}>F₁₃ (233)</option>
                </select>
              </div>
            </div>

            <input
              type="range"
              min="0"
              max={Math.max(0, resolution - 1)}
              step="1"
              value={segmentInspector.index}
              onChange={e => setSelectedSegment(parseInt(e.target.value, 10))}
              className="seg-slider"
            />

            <div className="inspector-rows">
              <div className="insp-row">
                <span className="insp-key">Target <i>T</i><sub>{segmentInspector.index}</sub> ({segmentInspector.targetVal}):</span>
                <code className="insp-code">{segmentInspector.targetStr}</code>
              </div>
              <div className="insp-row">
                <span className="insp-key">Output <i>Y</i><sub>{segmentInspector.index}</sub> ({segmentInspector.outputVal}):</span>
                <code className="insp-code">{segmentInspector.outputStr}</code>
              </div>
              <div className="insp-row">
                <span className="insp-key lbl-inline">
                  <span>Weight Edge Grammar Φ<sub>{segmentInspector.index}</sub> ({segmentInspector.weightVal})</span> <HelpBadge html={HELP.weightRow} />
                </span>
                <code className="insp-code highlight-green">{segmentInspector.weightStr}</code>
              </div>
              <div className="insp-row">
                <span className="insp-key lbl-inline">
                  <span>Bias Remainder Grammar <i>B</i><sub>{segmentInspector.index}</sub> ({segmentInspector.biasVal})</span> <HelpBadge html={HELP.biasRow} />
                </span>
                <code className="insp-code highlight-purple">{segmentInspector.biasStr}</code>
              </div>
              <div className="insp-row">
                <span className="insp-key lbl-inline">
                  <span><i>Y</i><sub>{segmentInspector.index}</sub> in <i>F</i><sub>{segmentInspector.adicBaseIdx}</sub>-adic (val = {segmentInspector.adicValuation})</span> <HelpBadge html={HELP.adicRow} />
                </span>
                <code className="insp-code highlight-gold">
                  [{segmentInspector.adicDigits.join(', ')}]<sub><i>G</i></sub>
                </code>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="viz-column">
        <div className="panel chart-container">
          <div className="chart-header">
            <span className="lbl-inline">
              Spatial Domain: Continuous Target Band vs. Symbolic Spline Output <HelpBadge html={HELP.spatial} bottom />
            </span>
            <span className="chart-formula"><i>Y<sub>i</sub></i> = Φ<sub><i>i</i></sub> · <i>F</i><sub>{carrierRoot}</sub> + <i>B<sub>i</sub></i></span>
          </div>
          <div className="chart-body">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={spatialData}
                margin={{ top: 10, right: 18, left: 0, bottom: 5 }}
                onClick={state => {
                  if (state && typeof state.activeTooltipIndex === 'number') {
                    setSelectedSegment(state.activeTooltipIndex);
                  }
                }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis dataKey="name" stroke="#8b949e" tick={{ fontSize: 11 }} />
                <YAxis stroke="#8b949e" tick={{ fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#161b22',
                    border: '1px solid rgba(255,255,255,0.15)',
                    borderRadius: '8px',
                    color: '#c9d1d9',
                    fontSize: '12px'
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', color: '#c9d1d9' }} />
                <Line
                  type="monotone"
                  dataKey="target"
                  name="Target Band (Tᵢ, thick)"
                  stroke="rgba(255, 123, 114, 0.78)"
                  strokeWidth={7.5}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="stepAfter"
                  dataKey="quotient"
                  name="Quotient Carrier Only (Φᵢ · X)"
                  stroke="#d2a8ff"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  dot={false}
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey="output"
                  name="Network Output (Yᵢ = Φᵢ · X + Bᵢ)"
                  stroke="#58a6ff"
                  strokeWidth={2.2}
                  dot={false}
                  isAnimationActive={false}
                />
                {activePoint && (
                  <ReferenceDot
                    x={activePoint.name}
                    y={activePoint.output}
                    r={6}
                    fill="#f2cc60"
                    stroke="#090d16"
                    strokeWidth={2}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="panel chart-container">
          <div className="chart-header">
            <span className="lbl-inline">
              <span>Spectral Domain: Fibonacci Root Density Across Weights (Φ<sub><i>i</i></sub>) &amp; Biases (<i>B<sub>i</sub></i>)</span> <HelpBadge html={HELP.spectral} bottom />
            </span>
            <span className="chart-formula">extractSpectralDensity()</span>
          </div>
          <div className="chart-body">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={spectralChartData} margin={{ top: 10, right: 18, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis dataKey="root" stroke="#8b949e" tick={{ fontSize: 11 }} />
                <YAxis stroke="#8b949e" allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#161b22',
                    border: '1px solid rgba(255,255,255,0.15)',
                    borderRadius: '8px',
                    color: '#c9d1d9',
                    fontSize: '12px'
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', color: '#c9d1d9' }} />
                <Bar
                  dataKey="weightCount"
                  name="Weight Quotient Roots (Φᵢ)"
                  fill="#3fb950"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="biasCount"
                  name="Bias Remainder Roots (Bᵢ)"
                  fill="#d2a8ff"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
