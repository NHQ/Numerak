<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue';
import { GoldenDorf } from '../../../../engine/GoldenDorf.js';
import { CalculusParser } from '../../../../engine/CalculusParser.js';
import { GoldenLinear } from '../../../../deep_learning/GoldenLinear.js';
import { MixedDomainAnalyzer } from '../../../../deep_learning/MixedDomainAnalyzer.js';

const SUB_DIGITS = '₀₁₂₃₄₅₆₇₈₉';

function toSub(val) {
  return String(val).replace(/[0-9+-]/g, ch => {
    if (ch === '+') return '₊';
    if (ch === '-') return '₋';
    return SUB_DIGITS[Number(ch)] ?? ch;
  });
}

function plainHelp(html) {
  return String(html).replace(/<[^>]+>/g, '');
}

function formatDorf(dorf) {
  if (!dorf) return '∅ (0)';
  const roots = dorf.getRoots().slice().sort((a, b) => b - a);
  if (roots.length === 0) return '∅ (0)';
  const signPrefix = dorf.sign < 0 ? '−(' : '';
  const signSuffix = dorf.sign < 0 ? ')' : '';
  return `${signPrefix}${roots.map(r => `F${toSub(r)}`).join(' + ')}${signSuffix}`;
}

function fibBigInt(k) {
  if (k <= 0) return 0n;
  let a = 0n, b = 1n;
  for (let i = 1; i < k; i++) {
    const c = a + b;
    a = b;
    b = c;
  }
  return b;
}

function computeGAdicDigits(bigVal, baseVal = 13n, numDigits = 6) {
  let v = bigVal < 0n ? -bigVal : bigVal;
  const digits = [];
  let valuation = 0;
  let countingZeros = v > 0n;
  for (let i = 0; i < numDigits; i++) {
    const d = Number(v % baseVal);
    digits.push(d);
    if (countingZeros) {
      if (d === 0) valuation++;
      else countingZeros = false;
    }
    v /= baseVal;
  }
  return { digits, valuation: bigVal === 0n ? numDigits : valuation };
}

const HELP = {
  trainer:
    'A Kolmogorov–Arnold Network (KAN) places learnable functions on edges rather than fixed weights. Here each edge stores an exact Zeckendorf polynomial (<code>GoldenDorf</code>) updated via symbolic integer division instead of float backprop.',
  waveform:
    'Continuous reference signal sampled across Segments, scaled by Amplitude, and factored into signed non-consecutive Fibonacci sums <i>T<sub>i</sub></i>.',
  engine:
    'Lucas-Shift (<code>gDiv</code>/<code>gMul</code>) uses symmetric Lucas butterfly shifts <i>F<sub>a</sub></i>·<i>L<sub>k</sub></i> = <i>F</i><sub><i>a</i>+<i>k</i></sub> + (−1)<sup><i>k</i></sup><i>F</i><sub><i>a</i>−<i>k</i></sub>. Classic Zeckendorf uses greedy Fibonacci trial subtraction.',
  bias:
    'Euclidean division splits error into Quotient <i>Q<sub>i</sub></i> and Remainder <i>R<sub>i</sub></i>. When enabled, <i>R<sub>i</sub></i> is stored in additive Bias <i>B<sub>i</sub></i> for exact integer fit. When disabled (Quotient Only), sub-carrier remainders are dropped, exposing the discrete staircase Φ<sub><i>i</i></sub>·<i>X</i>.',
  segments:
    'Number of discrete spatial spline segments (<i>s</i><sub>0</sub> … <i>s</i><sub><i>N</i>−1</sub>) partitioning the horizontal domain.',
  amplitude:
    'Vertical integer quantization multiplier applied before factoring continuous samples into Fibonacci roots.',
  carrier:
    'Shared Fibonacci carrier input <i>X</i> = <i>F<sub>k</sub></i> multiplied by every segment Weight grammar Φ<sub><i>i</i></sub>. Larger <i>X</i> yields coarser quotient steps and shifts fine detail into Bias <i>B<sub>i</sub></i>.',
  lr:
    'Symbolic step divisor <i>F</i><sub>lr</sub>. At <i>F</i><sub>2</sub> = 1, exact division solves every segment in 1 epoch (1-Shot). Larger divisors (<i>F</i><sub>3</sub> = 2 … <i>F</i><sub>7</sub> = 13) damp updates by ⌊Δ / <i>F</i><sub>lr</sub>⌋ to animate multi-epoch convergence.',
  epochs:
    'Number of forward + symbolic division backward passes executed since initialization.',
  lossRoots:
    'Total count of active Fibonacci root terms remaining across all segment residual polynomials <i>L<sub>i</sub></i> = <i>T<sub>i</sub></i> − <i>Y<sub>i</sub></i>. Reaches 0 upon exact algebraic convergence.',
  maxErr:
    'Largest absolute integer residual |<i>T<sub>i</sub></i> − <i>Y<sub>i</sub></i>| across all spline segments.',
  inspector:
    'Displays the exact symbolic Edge Grammar (Zeckendorf polynomial decomposition) for the selected segment <i>s<sub>i</sub></i>. Click any node on the Spatial chart or drag the slider to inspect.',
  adicBase:
    'Selects the Fibonacci base <i>F<sub>k</sub></i> (5, 13, 55, or 233) used to compute the Hensel / <i>G</i>-adic digit expansion of output <i>Y<sub>i</sub></i>.',
  targetRow:
    'Quantized ground-truth target value <i>T<sub>i</sub></i> for this segment, factored into canonical non-consecutive Fibonacci roots.',
  outputRow:
    'Evaluated spline output <i>Y<sub>i</sub></i> = Φ<sub><i>i</i></sub> · <i>X</i> + <i>B<sub>i</sub></i> for this segment in canonical Zeckendorf form.',
  weightRow:
    'Multiplicative Weight Edge Grammar Φ<sub><i>i</i></sub> = ⌊<i>T<sub>i</sub></i> / <i>X</i>⌋: the coarse carrier quotient learned by symbolic division.',
  biasRow:
    'Additive Bias Edge Grammar <i>B<sub>i</sub></i> = <i>T<sub>i</sub></i> mod <i>X</i> (|<i>B<sub>i</sub></i>| &lt; <i>X</i>): captures exact sub-carrier remainder below the resolution of Carrier <i>X</i>.',
  adicRow:
    'Least-significant-first base-<i>F<sub>k</sub></i> <i>G</i>-adic digits [<i>d</i><sub>0</sub>, <i>d</i><sub>1</sub>, …]<sub><i>G</i></sub> where |<i>Y<sub>i</sub></i>| ≡ Σ <i>d<sub>j</sub></i> <i>F<sub>k</sub><sup>j</sup></i>. “val” is the <i>F<sub>k</sub></i>-adic valuation (count of leading zero digits <i>d</i><sub>0</sub> = 0…), measuring exact divisibility by powers of <i>F<sub>k</sub></i>.',
  spatial:
    'Spatial Domain compares the thick coral Target band (<i>T<sub>i</sub></i>) against the thinner cyan Network Output (<i>Y<sub>i</sub></i>) and dashed violet Quotient staircase (Φ<sub><i>i</i></sub>·<i>X</i>). The thicker Target band stays visible as a halo around <i>Y<sub>i</sub></i> when converged.',
  spectral:
    'Spectral Domain (Fibonacci Root Histogram) counts how frequently each Fibonacci basis <i>F<sub>k</sub></i> appears across all Weight grammars (Φ<sub><i>i</i></sub>, green) and Bias grammars (<i>B<sub>i</sub></i>, purple). Low indices (<i>F</i><sub>2</sub>…<i>F</i><sub>5</sub>) capture fine remainders; higher indices capture primary amplitude.'
};

const targetType = ref('sine');
const resolution = ref(32);
const amplitude = ref(144);
const carrierRoot = ref(6); // F_6 = 8
const lrVal = ref(4);       // F_4 = 3
const useBias = ref(true);
const divisionMode = ref('lucas');
const adicBaseIdx = ref(7); // F_7 = 13
const selectedSegment = ref(16);

const epoch = ref(0);
const lossRoots = ref(0);
const maxAbsError = ref(0);
const isTraining = ref(false);
const isConverged = ref(false);

const targetCurve = ref([]);
const outputCurve = ref([]);
const quotientCurve = ref([]);
const spectralData = ref({});
const biasSpectralData = ref({});
const segmentInspector = ref(null);

let networkInstance = null;
let targetDorfs = [];
let inputXDorf = null;
let lrDorf = null;
let timerId = null;

const carrierFib = computed(() => Number(fibBigInt(carrierRoot.value)));
const lrFib = computed(() => Number(fibBigInt(lrVal.value)));

function syncMetrics() {
  if (!networkInstance || !targetDorfs.length || !inputXDorf) return;

  const currentOutputs = networkInstance.forward(inputXDorf);
  outputCurve.value = MixedDomainAnalyzer.goldenToAnalog(currentOutputs, 1);

  const xVal = Number(inputXDorf.getBigIntValue());
  quotientCurve.value = networkInstance.weights.map(w => Number(w.getBigIntValue()) * xVal);

  let totalRoots = 0;
  let maxErr = 0;
  const losses = [];
  for (let i = 0; i < targetDorfs.length; i++) {
    const L_i = targetDorfs[i].sub(currentOutputs[i]);
    losses.push(L_i);
    totalRoots += L_i.getRoots().length;
    const errAbs = Math.abs(Number(L_i.getBigIntValue()));
    if (errAbs > maxErr) maxErr = errAbs;
  }
  lossRoots.value = totalRoots;
  maxAbsError.value = maxErr;

  spectralData.value = MixedDomainAnalyzer.extractSpectralDensity(networkInstance.weights);
  biasSpectralData.value = MixedDomainAnalyzer.extractSpectralDensity(networkInstance.biases);

  const safeIdx = Math.min(Math.max(0, selectedSegment.value), targetDorfs.length - 1);
  const tDorf = targetDorfs[safeIdx];
  const yDorf = currentOutputs[safeIdx];
  const wDorf = networkInstance.weights[safeIdx];
  const bDorf = networkInstance.biases[safeIdx];
  const lDorf = losses[safeIdx];

  const yBig = yDorf ? yDorf.getBigIntValue() : 0n;
  const tBig = tDorf ? tDorf.getBigIntValue() : 0n;
  const wBig = wDorf ? wDorf.getBigIntValue() : 0n;
  const bBig = bDorf ? bDorf.getBigIntValue() : 0n;
  const lBig = lDorf ? lDorf.getBigIntValue() : 0n;
  const baseFib = fibBigInt(adicBaseIdx.value);
  const adicInfo = computeGAdicDigits(yBig, baseFib, 6);

  segmentInspector.value = {
    index: safeIdx,
    targetStr: formatDorf(tDorf),
    targetVal: Number(tBig),
    outputStr: formatDorf(yDorf),
    outputVal: Number(yBig),
    weightStr: formatDorf(wDorf),
    weightVal: Number(wBig),
    biasStr: formatDorf(bDorf),
    biasVal: Number(bBig),
    lossStr: formatDorf(lDorf),
    lossVal: Number(lBig),
    adicBaseIdx: adicBaseIdx.value,
    adicBaseVal: Number(baseFib),
    adicDigits: adicInfo.digits,
    adicValuation: adicInfo.valuation
  };
}

function initialize() {
  if (timerId) {
    clearTimeout(timerId);
    timerId = null;
  }
  isTraining.value = false;
  isConverged.value = false;

  const res = resolution.value;
  const floats = [];
  for (let i = 0; i < res; i++) {
    const normX = i / (res - 1);
    if (targetType.value === 'sine') {
      floats.push(Math.sin(normX * Math.PI * 2));
    } else if (targetType.value === 'parabola') {
      const shifted = (normX - 0.5) * 2;
      floats.push(shifted * shifted);
    } else if (targetType.value === 'step') {
      floats.push(normX < 0.5 ? -0.5 : 0.8);
    } else if (targetType.value === 'harmonic') {
      floats.push(0.7 * Math.sin(normX * Math.PI * 2) + 0.35 * Math.cos(normX * Math.PI * 6));
    }
  }

  targetDorfs = MixedDomainAnalyzer.analogToGolden(floats, amplitude.value);
  targetCurve.value = MixedDomainAnalyzer.goldenToAnalog(targetDorfs, 1);

  networkInstance = new GoldenLinear(res, 2, useBias.value, divisionMode.value);
  inputXDorf = new GoldenDorf([CalculusParser.parseMatrix(carrierRoot.value.toString())]);
  lrDorf = new GoldenDorf([CalculusParser.parseMatrix(lrVal.value.toString())]);

  if (selectedSegment.value >= res) {
    selectedSegment.value = Math.max(0, res - 1);
  }
  epoch.value = 0;
  syncMetrics();
}

function stepSingleEpoch() {
  if (!networkInstance || !targetDorfs.length || !inputXDorf) return false;
  lrDorf = new GoldenDorf([CalculusParser.parseMatrix(lrVal.value.toString())]);
  networkInstance.forward(inputXDorf);
  const { anyChanges, totalLossRoots } = networkInstance.backward(targetDorfs, lrDorf);
  epoch.value += 1;
  syncMetrics();

  if (!anyChanges || totalLossRoots === 0) {
    isConverged.value = true;
    isTraining.value = false;
    return false;
  }
  return true;
}

function runEpochLoop(count) {
  const keepGoing = stepSingleEpoch();
  if (!keepGoing || count >= 60) {
    isTraining.value = false;
    if (!keepGoing) isConverged.value = true;
    return;
  }
  timerId = setTimeout(() => runEpochLoop(count + 1), 110);
}

function startTraining() {
  if (isTraining.value) {
    if (timerId) clearTimeout(timerId);
    isTraining.value = false;
    return;
  }
  if (isConverged.value) {
    initialize();
    setTimeout(() => {
      isTraining.value = true;
      runEpochLoop(0);
    }, 30);
    return;
  }
  isTraining.value = true;
  runEpochLoop(0);
}

watch([targetType, resolution, amplitude, carrierRoot, useBias, divisionMode], () => {
  initialize();
});

watch([selectedSegment, adicBaseIdx], () => {
  syncMetrics();
});

onMounted(() => {
  initialize();
});

onBeforeUnmount(() => {
  if (timerId) clearTimeout(timerId);
});

// --- SVG Spatial Chart Geometry ---
const svgW = 860;
const svgH = 310;
const padL = 50;
const padR = 22;
const padT = 22;
const padB = 30;

const yBounds = computed(() => {
  const allVals = [
    ...targetCurve.value,
    ...outputCurve.value,
    ...quotientCurve.value,
    amplitude.value,
    -amplitude.value
  ];
  let min = Math.min(...allVals, -10);
  let max = Math.max(...allVals, 10);
  if (min === max) {
    min -= 10;
    max += 10;
  }
  const margin = (max - min) * 0.09;
  return { min: min - margin, max: max + margin };
});

function toSvgX(i) {
  const n = Math.max(1, targetCurve.value.length - 1);
  return padL + (i / n) * (svgW - padL - padR);
}

function toSvgY(val) {
  const { min, max } = yBounds.value;
  const norm = (val - min) / (max - min);
  return svgH - padB - norm * (svgH - padT - padB);
}

function buildPolyline(arr) {
  return arr.map((v, i) => `${toSvgX(i).toFixed(1)},${toSvgY(v).toFixed(1)}`).join(' ');
}

const targetPoints = computed(() => buildPolyline(targetCurve.value));
const outputPoints = computed(() => buildPolyline(outputCurve.value));
const quotientPoints = computed(() => buildPolyline(quotientCurve.value));

const zeroY = computed(() => toSvgY(0));

// --- Spectral Bar Chart Geometry ---
const spectralRows = computed(() => {
  const keys = Array.from(
    new Set([
      ...Object.keys(spectralData.value).map(Number),
      ...Object.keys(biasSpectralData.value).map(Number)
    ])
  ).sort((a, b) => a - b);

  const maxCount = Math.max(
    1,
    ...keys.map(k => Math.max(spectralData.value[k] || 0, biasSpectralData.value[k] || 0))
  );

  return keys.map(k => ({
    key: k,
    label: `F${toSub(k)}`,
    wCount: spectralData.value[k] || 0,
    bCount: biasSpectralData.value[k] || 0,
    wPct: ((spectralData.value[k] || 0) / maxCount) * 100,
    bPct: ((biasSpectralData.value[k] || 0) / maxCount) * 100
  }));
});
</script>

<template>
  <div class="gkan-root">
    <!-- Left Controls & Inspector Column -->
    <div class="gkan-panel gkan-controls">
      <div class="gkan-header">
        <div>
          <div class="gkan-title-row">
            <h3 class="gkan-title">Golden KAN Trainer</h3>
            <span class="gkan-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.trainer)">
              <span class="gkan-q">?</span>
              <span class="gkan-tip" v-html="HELP.trainer"></span>
            </span>
          </div>
          <p class="gkan-subtitle">Symbolic Lucas-Shift Division &amp; <i>G</i>-adic Spline Inspector</p>
        </div>
        <span
          class="gkan-badge"
          :class="isConverged ? 'badge-ok' : isTraining ? 'badge-run' : 'badge-idle'"
        >
          {{ isConverged ? 'CONVERGED' : isTraining ? 'TRAINING' : 'READY' }}
        </span>
      </div>

      <div class="gkan-field">
        <label>
          <span class="lbl-with-help">
            Target Waveform
            <span class="gkan-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.waveform)">
              <span class="gkan-q">?</span>
              <span class="gkan-tip" v-html="HELP.waveform"></span>
            </span>
          </span>
        </label>
        <select v-model="targetType" :disabled="isTraining">
          <option value="sine">Sine Wave — sin(2πx)</option>
          <option value="harmonic">Harmonic — 0.7·sin(2πx) + 0.35·cos(6πx)</option>
          <option value="parabola">Parabola — (2x − 1)²</option>
          <option value="step">Step Discontinuity</option>
        </select>
      </div>

      <div class="gkan-row-2">
        <div class="gkan-field">
          <label>
            <span class="lbl-with-help">
              Division Engine
              <span class="gkan-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.engine)">
                <span class="gkan-q">?</span>
                <span class="gkan-tip" v-html="HELP.engine"></span>
              </span>
            </span>
          </label>
          <select v-model="divisionMode" :disabled="isTraining">
            <option value="lucas">Lucas-Shift (gDiv/gMul)</option>
            <option value="zeckendorf">Classic Zeckendorf</option>
          </select>
        </div>

        <div class="gkan-field">
          <label>
            <span class="lbl-with-help">
              Remainder Bias
              <span class="gkan-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.bias)">
                <span class="gkan-q">?</span>
                <span class="gkan-tip" v-html="HELP.bias"></span>
              </span>
            </span>
          </label>
          <select :value="useBias ? 'true' : 'false'" @change="useBias = $event.target.value === 'true'" :disabled="isTraining">
            <option value="true">Enabled (Exact Tᵢ)</option>
            <option value="false">Quotient Only (Φᵢ · X)</option>
          </select>
        </div>
      </div>

      <div class="gkan-row-2">
        <div class="gkan-field">
          <label>
            <span class="lbl-with-help">
              Segments
              <span class="gkan-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.segments)">
                <span class="gkan-q">?</span>
                <span class="gkan-tip" v-html="HELP.segments"></span>
              </span>
            </span>
            <span class="gkan-mono">{{ resolution }}</span>
          </label>
          <input type="range" min="8" max="64" step="4" v-model.number="resolution" :disabled="isTraining" />
        </div>

        <div class="gkan-field">
          <label>
            <span class="lbl-with-help">
              Amplitude
              <span class="gkan-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.amplitude)">
                <span class="gkan-q">?</span>
                <span class="gkan-tip" v-html="HELP.amplitude"></span>
              </span>
            </span>
            <span class="gkan-mono">{{ amplitude }}</span>
          </label>
          <input type="range" min="21" max="987" step="13" v-model.number="amplitude" :disabled="isTraining" />
        </div>
      </div>

      <div class="gkan-row-2">
        <div class="gkan-field">
          <label>
            <span class="lbl-with-help">
              Carrier <i>X</i>
              <span class="gkan-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.carrier)">
                <span class="gkan-q">?</span>
                <span class="gkan-tip" v-html="HELP.carrier"></span>
              </span>
            </span>
            <span class="gkan-mono"><i>F</i><sub>{{ carrierRoot }}</sub> = {{ carrierFib }}</span>
          </label>
          <input type="range" min="3" max="10" step="1" v-model.number="carrierRoot" :disabled="isTraining" />
        </div>

        <div class="gkan-field">
          <label>
            <span class="lbl-with-help">
              LR Divisor
              <span class="gkan-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.lr)">
                <span class="gkan-q">?</span>
                <span class="gkan-tip" v-html="HELP.lr"></span>
              </span>
            </span>
            <span class="gkan-mono"><i>F</i><sub>{{ lrVal }}</sub> = {{ lrFib }}{{ lrVal === 2 ? ' (1×)' : '' }}</span>
          </label>
          <input type="range" min="2" max="7" step="1" v-model.number="lrVal" />
        </div>
      </div>

      <div class="gkan-btn-row">
        <button class="gkan-btn gkan-btn-primary" @click="startTraining">
          {{ isTraining ? 'Pause' : isConverged ? 'Re-Train' : 'Train Network' }}
        </button>
        <button class="gkan-btn gkan-btn-secondary" @click="stepSingleEpoch" :disabled="isTraining || isConverged">
          Step 1 Epoch
        </button>
        <button class="gkan-btn gkan-btn-ghost" @click="initialize" :disabled="isTraining">
          Reset
        </button>
      </div>

      <div class="gkan-metrics">
        <div class="gkan-metric-card">
          <div class="gkan-metric-val">{{ epoch }}</div>
          <div class="gkan-metric-lbl">
            Epochs
            <span class="gkan-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.epochs)">
              <span class="gkan-q">?</span>
              <span class="gkan-tip" v-html="HELP.epochs"></span>
            </span>
          </div>
        </div>
        <div class="gkan-metric-card">
          <div class="gkan-metric-val" :style="{ color: lossRoots === 0 ? '#3fb950' : '#ff7b72' }">
            {{ lossRoots }}
          </div>
          <div class="gkan-metric-lbl">
            Loss Roots
            <span class="gkan-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.lossRoots)">
              <span class="gkan-q">?</span>
              <span class="gkan-tip" v-html="HELP.lossRoots"></span>
            </span>
          </div>
        </div>
        <div class="gkan-metric-card">
          <div class="gkan-metric-val" :style="{ color: maxAbsError === 0 ? '#3fb950' : '#f2cc60' }">
            {{ maxAbsError }}
          </div>
          <div class="gkan-metric-lbl">
            <span>Max |<i>L<sub>i</sub></i>|</span>
            <span class="gkan-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.maxErr)">
              <span class="gkan-q">?</span>
              <span class="gkan-tip" v-html="HELP.maxErr"></span>
            </span>
          </div>
        </div>
      </div>

      <div v-if="segmentInspector" class="gkan-inspector">
        <div class="gkan-insp-hdr">
          <span class="lbl-with-help">
            <span>Segment &amp; Edge Grammar (<i>s</i><sub>{{ segmentInspector.index }}</sub>)</span>
            <span class="gkan-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.inspector)">
              <span class="gkan-q">?</span>
              <span class="gkan-tip" v-html="HELP.inspector"></span>
            </span>
          </span>
          <div class="gkan-adic-sel">
            <span class="lbl-with-help">
              Base
              <span class="gkan-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.adicBase)">
                <span class="gkan-q">?</span>
                <span class="gkan-tip" v-html="HELP.adicBase"></span>
              </span>
            </span>
            <select v-model.number="adicBaseIdx">
              <option :value="5">F₅ (5)</option>
              <option :value="7">F₇ (13)</option>
              <option :value="10">F₁₀ (55)</option>
              <option :value="13">F₁₃ (233)</option>
            </select>
          </div>
        </div>

        <input
          type="range"
          min="0"
          :max="Math.max(0, resolution - 1)"
          step="1"
          v-model.number="selectedSegment"
        />

        <div class="gkan-insp-list">
          <div class="gkan-insp-item">
            <span class="gkan-insp-k lbl-with-help">
              <span>Target <i>T</i><sub>{{ segmentInspector.index }}</sub> ({{ segmentInspector.targetVal }})</span>
              <span class="gkan-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.targetRow)">
                <span class="gkan-q">?</span>
                <span class="gkan-tip" v-html="HELP.targetRow"></span>
              </span>
            </span>
            <code class="gkan-insp-v">{{ segmentInspector.targetStr }}</code>
          </div>
          <div class="gkan-insp-item">
            <span class="gkan-insp-k lbl-with-help">
              <span>Output <i>Y</i><sub>{{ segmentInspector.index }}</sub> ({{ segmentInspector.outputVal }})</span>
              <span class="gkan-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.outputRow)">
                <span class="gkan-q">?</span>
                <span class="gkan-tip" v-html="HELP.outputRow"></span>
              </span>
            </span>
            <code class="gkan-insp-v">{{ segmentInspector.outputStr }}</code>
          </div>
          <div class="gkan-insp-item">
            <span class="gkan-insp-k lbl-with-help">
              <span>Weight Edge Grammar Φ<sub>{{ segmentInspector.index }}</sub> ({{ segmentInspector.weightVal }})</span>
              <span class="gkan-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.weightRow)">
                <span class="gkan-q">?</span>
                <span class="gkan-tip" v-html="HELP.weightRow"></span>
              </span>
            </span>
            <code class="gkan-insp-v c-green">{{ segmentInspector.weightStr }}</code>
          </div>
          <div class="gkan-insp-item">
            <span class="gkan-insp-k lbl-with-help">
              <span>Bias Remainder Grammar <i>B</i><sub>{{ segmentInspector.index }}</sub> ({{ segmentInspector.biasVal }})</span>
              <span class="gkan-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.biasRow)">
                <span class="gkan-q">?</span>
                <span class="gkan-tip" v-html="HELP.biasRow"></span>
              </span>
            </span>
            <code class="gkan-insp-v c-purple">{{ segmentInspector.biasStr }}</code>
          </div>
          <div class="gkan-insp-item">
            <span class="gkan-insp-k lbl-with-help">
              <span><i>Y</i><sub>{{ segmentInspector.index }}</sub> in <i>F</i><sub>{{ segmentInspector.adicBaseIdx }}</sub>-adic (val = {{ segmentInspector.adicValuation }})</span>
              <span class="gkan-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.adicRow)">
                <span class="gkan-q">?</span>
                <span class="gkan-tip" v-html="HELP.adicRow"></span>
              </span>
            </span>
            <code class="gkan-insp-v c-gold">[{{ segmentInspector.adicDigits.join(', ') }}]<sub><i>G</i></sub></code>
          </div>
        </div>
      </div>
    </div>

    <!-- Right Charts Column -->
    <div class="gkan-viz-col">
      <!-- Spatial Chart -->
      <div class="gkan-panel gkan-chart-box">
        <div class="gkan-chart-hdr">
          <span class="lbl-with-help">
            Spatial Domain: Continuous Target Band vs. Symbolic Spline Output (click point to inspect)
            <span class="gkan-help tip-bottom" tabindex="0" :aria-label="plainHelp(HELP.spatial)">
              <span class="gkan-q">?</span>
              <span class="gkan-tip" v-html="HELP.spatial"></span>
            </span>
          </span>
          <code class="gkan-formula"><i>Y<sub>i</sub></i> = Φ<sub><i>i</i></sub> · <i>F</i><sub>{{ carrierRoot }}</sub> + <i>B<sub>i</sub></i></code>
        </div>

        <div class="gkan-legend">
          <span class="leg-item">
            <i class="leg-line leg-target"></i> <span>Target Band (<i>T<sub>i</sub></i>, thick)</span>
          </span>
          <span class="leg-item">
            <i class="leg-line leg-output"></i> <span>Network Output (<i>Y<sub>i</sub></i> = Φ<sub><i>i</i></sub>·<i>X</i> + <i>B<sub>i</sub></i>, thin inner)</span>
          </span>
          <span class="leg-item">
            <i class="leg-line leg-quotient"></i> <span>Quotient Carrier Only (Φ<sub><i>i</i></sub>·<i>X</i>, dashed)</span>
          </span>
          <span class="leg-item">
            <i class="leg-dot" style="background:#f2cc60"></i> <span>Selected Segment (<i>s</i><sub>{{ selectedSegment }}</sub>)</span>
          </span>
        </div>

        <svg :viewBox="`0 0 ${svgW} ${svgH}`" class="gkan-svg">
          <!-- Zero baseline -->
          <line
            :x1="padL"
            :y1="zeroY"
            :x2="svgW - padR"
            :y2="zeroY"
            stroke="rgba(255,255,255,0.12)"
            stroke-dasharray="4 4"
          />

          <!-- Y-axis labels -->
          <text :x="padL - 8" :y="padT + 8" text-anchor="end" class="svg-tick">{{ Math.round(yBounds.max) }}</text>
          <text :x="padL - 8" :y="zeroY + 4" text-anchor="end" class="svg-tick">0</text>
          <text :x="padL - 8" :y="svgH - padB" text-anchor="end" class="svg-tick">{{ Math.round(yBounds.min) }}</text>

          <!-- 1. Thick Target Track (drawn first so it frames the thinner Output line when converged) -->
          <polyline
            fill="none"
            stroke="rgba(255, 123, 114, 0.78)"
            stroke-width="7.5"
            stroke-linecap="round"
            stroke-linejoin="round"
            :points="targetPoints"
          />

          <!-- 2. Quotient-only carrier polyline (thin dashed) -->
          <polyline
            fill="none"
            stroke="#d2a8ff"
            stroke-width="1.5"
            stroke-dasharray="4 4"
            stroke-linecap="round"
            stroke-linejoin="round"
            :points="quotientPoints"
          />

          <!-- 3. Crisp Thinner Network Output polyline (sits visibly inside the 7.5px Target band) -->
          <polyline
            fill="none"
            stroke="#58a6ff"
            stroke-width="2.2"
            stroke-linecap="round"
            stroke-linejoin="round"
            :points="outputPoints"
          />

          <!-- Interactive segment nodes -->
          <g v-for="(val, idx) in outputCurve" :key="idx">
            <circle
              :cx="toSvgX(idx)"
              :cy="toSvgY(val)"
              :r="idx === selectedSegment ? 6.5 : 3.2"
              :fill="idx === selectedSegment ? '#f2cc60' : '#58a6ff'"
              stroke="#090d16"
              stroke-width="1.5"
              class="svg-node"
              @click="selectedSegment = idx"
            >
              <title>Segment s{{ toSub(idx) }}: Target = {{ targetCurve[idx] }}, Output = {{ val }}</title>
            </circle>
          </g>
        </svg>
      </div>

      <!-- Spectral Histogram -->
      <div class="gkan-panel gkan-chart-box">
        <div class="gkan-chart-hdr">
          <span class="lbl-with-help">
            <span>Spectral Domain: Fibonacci Root Density Across Weight (Φ<sub><i>i</i></sub>) &amp; Bias (<i>B<sub>i</sub></i>) Edge Grammars</span>
            <span class="gkan-help tip-bottom" tabindex="0" :aria-label="plainHelp(HELP.spectral)">
              <span class="gkan-q">?</span>
              <span class="gkan-tip" v-html="HELP.spectral"></span>
            </span>
          </span>
          <code class="gkan-formula">extractSpectralDensity()</code>
        </div>

        <div class="gkan-legend">
          <span class="leg-item"><i class="leg-dot" style="background:#3fb950"></i> <span>Weight Quotient Roots (Φ<sub><i>i</i></sub>)</span></span>
          <span class="leg-item"><i class="leg-dot" style="background:#d2a8ff"></i> <span>Bias Remainder Roots (<i>B<sub>i</sub></i>)</span></span>
        </div>

        <div class="gkan-bars">
          <div v-for="row in spectralRows" :key="row.key" class="gkan-bar-col">
            <div class="gkan-bar-pair">
              <div
                class="gkan-bar bar-w"
                :style="{ height: `${Math.max(row.wCount > 0 ? 5 : 0, row.wPct)}%` }"
                :title="`${row.label} Weight root occurrences: ${row.wCount}`"
              >
                <span v-if="row.wCount > 0" class="bar-num">{{ row.wCount }}</span>
              </div>
              <div
                class="gkan-bar bar-b"
                :style="{ height: `${Math.max(row.bCount > 0 ? 5 : 0, row.bPct)}%` }"
                :title="`${row.label} Bias root occurrences: ${row.bCount}`"
              >
                <span v-if="row.bCount > 0" class="bar-num">{{ row.bCount }}</span>
              </div>
            </div>
            <div class="gkan-bar-lbl">{{ row.label }}</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.gkan-root {
  display: grid;
  grid-template-columns: 400px 1fr;
  gap: 20px;
  margin: 8px 0 24px;
  color: #c9d1d9;
  font-family: var(--vp-font-family-base, 'Inter', sans-serif);
}

@media (max-width: 1024px) {
  .gkan-root {
    grid-template-columns: 1fr;
  }
}

.gkan-panel {
  background: #0d1117;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 12px;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.gkan-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
}

.gkan-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.gkan-title {
  margin: 0 !important;
  font-size: 1.15rem !important;
  font-weight: 600;
  color: #f2cc60;
  border: none !important;
  padding: 0 !important;
}

.gkan-subtitle {
  margin: 3px 0 0 !important;
  font-size: 0.78rem;
  color: #8b949e;
  line-height: 1.35;
}

.lbl-with-help {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

/* --- Accessible ? Tooltip Badge --- */
.gkan-help {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: help;
  outline: none;
}

.gkan-q {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  font-size: 0.65rem;
  font-weight: 700;
  font-family: var(--vp-font-family-mono, monospace);
  color: #8b949e;
  background: rgba(255, 255, 255, 0.07);
  border: 1px solid rgba(255, 255, 255, 0.18);
  transition: all 0.15s ease;
  user-select: none;
}

.gkan-help:hover .gkan-q,
.gkan-help:focus .gkan-q {
  color: #090d16;
  background: #f2cc60;
  border-color: #f2cc60;
}

.gkan-tip {
  visibility: hidden;
  opacity: 0;
  pointer-events: none;
  position: absolute;
  z-index: 60;
  width: 270px;
  padding: 9px 11px;
  border-radius: 8px;
  background: #1c2128;
  color: #e6edf3;
  border: 1px solid rgba(242, 204, 96, 0.4);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.65);
  font-size: 0.74rem;
  font-weight: 400;
  line-height: 1.45;
  text-transform: none;
  letter-spacing: normal;
  text-align: left;
  white-space: normal;
  transition: opacity 0.14s ease, visibility 0.14s ease;
}

.tip-right .gkan-tip {
  left: calc(100% + 8px);
  top: 50%;
  transform: translateY(-50%);
}

.tip-bottom .gkan-tip {
  left: 0;
  top: calc(100% + 8px);
  width: 320px;
}

@media (max-width: 768px) {
  .tip-right .gkan-tip,
  .tip-bottom .gkan-tip {
    left: 0;
    top: calc(100% + 6px);
    transform: none;
    width: 230px;
  }
}

.gkan-help:hover .gkan-tip,
.gkan-help:focus .gkan-tip {
  visibility: visible;
  opacity: 1;
}

.gkan-badge {
  font-size: 0.66rem;
  font-weight: 700;
  padding: 3px 8px;
  border-radius: 999px;
  letter-spacing: 0.4px;
  white-space: nowrap;
}

.badge-idle {
  background: rgba(139, 148, 158, 0.15);
  color: #8b949e;
  border: 1px solid rgba(139, 148, 158, 0.3);
}

.badge-run {
  background: rgba(88, 166, 255, 0.18);
  color: #58a6ff;
  border: 1px solid rgba(88, 166, 255, 0.4);
}

.badge-ok {
  background: rgba(63, 185, 80, 0.18);
  color: #3fb950;
  border: 1px solid rgba(63, 185, 80, 0.4);
}

.gkan-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.gkan-field label {
  font-size: 0.76rem;
  color: #8b949e;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 4px;
}

.gkan-mono {
  font-family: var(--vp-font-family-mono, monospace);
  color: #c9d1d9;
  font-size: 0.73rem;
}

.gkan-row-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.gkan-field select {
  background: #161b22;
  color: #c9d1d9;
  border: 1px solid rgba(255, 255, 255, 0.14);
  padding: 6px 9px;
  border-radius: 6px;
  font-size: 0.8rem;
}

.gkan-field input[type='range'],
.gkan-inspector input[type='range'] {
  width: 100%;
  accent-color: #f2cc60;
  cursor: pointer;
}

.gkan-btn-row {
  display: grid;
  grid-template-columns: 1.25fr 1fr auto;
  gap: 8px;
}

.gkan-btn {
  padding: 8px 12px;
  border-radius: 6px;
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
  border: none;
  transition: opacity 0.15s;
}

.gkan-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.gkan-btn-primary {
  background: linear-gradient(135deg, #f2cc60 0%, #d29922 100%);
  color: #090d16;
}

.gkan-btn-secondary {
  background: rgba(88, 166, 255, 0.16);
  color: #58a6ff;
  border: 1px solid rgba(88, 166, 255, 0.35);
}

.gkan-btn-ghost {
  background: rgba(255, 255, 255, 0.06);
  color: #c9d1d9;
  border: 1px solid rgba(255, 255, 255, 0.12);
}

.gkan-metrics {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.gkan-metric-card {
  background: #161b22;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  padding: 7px 6px;
  text-align: center;
}

.gkan-metric-val {
  font-family: var(--vp-font-family-mono, monospace);
  font-size: 1.08rem;
  font-weight: 700;
  color: #58a6ff;
}

.gkan-metric-lbl {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  font-size: 0.66rem;
  color: #8b949e;
  text-transform: uppercase;
}

.gkan-inspector {
  background: #161b22;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 8px;
  padding: 11px 12px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.gkan-insp-hdr {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.75rem;
  font-weight: 600;
  color: #f2cc60;
}

.gkan-adic-sel {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 0.71rem;
  color: #8b949e;
}

.gkan-adic-sel select {
  background: #0d1117;
  color: #c9d1d9;
  border: 1px solid rgba(255, 255, 255, 0.15);
  border-radius: 4px;
  padding: 2px 6px;
  font-size: 0.71rem;
}

.gkan-insp-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.gkan-insp-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.gkan-insp-k {
  font-size: 0.7rem;
  color: #8b949e;
}

.gkan-insp-v {
  font-family: var(--vp-font-family-mono, monospace);
  font-size: 0.74rem;
  background: rgba(255, 255, 255, 0.04);
  padding: 3px 7px;
  border-radius: 4px;
  color: #c9d1d9;
  overflow-x: auto;
  white-space: nowrap;
}

.c-green { color: #3fb950 !important; }
.c-purple { color: #d2a8ff !important; }
.c-gold { color: #f2cc60 !important; }

.gkan-viz-col {
  display: flex;
  flex-direction: column;
  gap: 20px;
  min-width: 0;
}

.gkan-chart-box {
  flex: 1;
  justify-content: space-between;
}

.gkan-chart-hdr {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 0.86rem;
  font-weight: 600;
}

.gkan-formula {
  font-size: 0.74rem;
  color: #f2cc60 !important;
  background: rgba(242, 204, 96, 0.1) !important;
  padding: 2px 8px;
  border-radius: 4px;
}

.gkan-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  font-size: 0.74rem;
  color: #8b949e;
}

.leg-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.leg-line {
  display: inline-block;
  width: 20px;
  border-radius: 3px;
}

.leg-target {
  height: 6px;
  background: rgba(255, 123, 114, 0.82);
}

.leg-output {
  height: 2px;
  background: #58a6ff;
}

.leg-quotient {
  height: 0;
  border-top: 2px dashed #d2a8ff;
}

.leg-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  display: inline-block;
}

.gkan-svg {
  width: 100%;
  height: auto;
  max-height: 330px;
  background: #161b22;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.06);
}

.svg-tick {
  fill: #8b949e;
  font-size: 11px;
  font-family: monospace;
}

.svg-node {
  cursor: pointer;
  transition: r 0.12s;
}

.gkan-bars {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  height: 220px;
  padding: 18px 14px 8px;
  background: #161b22;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.06);
  overflow-x: auto;
}

.gkan-bar-col {
  flex: 1;
  min-width: 38px;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: center;
  gap: 6px;
}

.gkan-bar-pair {
  width: 100%;
  flex: 1;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  gap: 3px;
}

.gkan-bar {
  width: 15px;
  border-radius: 3px 3px 0 0;
  position: relative;
  display: flex;
  justify-content: center;
}

.bar-w {
  background: #3fb950;
}

.bar-b {
  background: #d2a8ff;
}

.bar-num {
  position: absolute;
  top: -15px;
  font-size: 0.66rem;
  font-family: monospace;
  color: #c9d1d9;
}

.gkan-bar-lbl {
  font-size: 0.7rem;
  font-family: monospace;
  color: #8b949e;
}
</style>
