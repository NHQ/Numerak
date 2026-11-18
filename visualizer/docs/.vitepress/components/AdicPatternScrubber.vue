<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue';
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

function plainHelp(html) {
  return String(html).replace(/<[^>]+>/g, '');
}

const HELP = {
  title:
    'Synchronized laboratory comparing classical <i>p</i>-adic (mod <i>p<sup>D</sup></i>), discrete Fibonacci <i>F<sub>k</sub></i>-adic (mod <i>F<sub>k</sub><sup>D</sup></i> with Factor-and-Project), actual Base-φ (Bergman/Rényi β-expansion), and Zeckendorf Base Ordinal Sequences across integers, sequences, ratios, and ℚ(√5) irrationals.',
  presets:
    'One-click configurations highlighting composite zero-divisor projection, Lengyel/Halton–Matijasevič valuation trees, real vs. adic convergent behavior, and ℚ(√5) algebraic duality.',
  mode:
    'Selects the mathematical family swept by the scrubber: Rational ratios <i>a</i>/<i>b</i>, Integer sweeps, Fibonacci <i>F<sub>n</sub></i>, Lucas <i>L<sub>n</sub></i>, Golden/√5 convergent ladders, or exact algebraic elements (<i>u</i> + <i>v</i>φ)/<i>d</i> ∈ ℚ(√5).',
  cursor:
    'Primary scrub parameter <i>s</i>. Drag the slider, click any row on either Adic Carpet, or press Auto-Scrub to watch least-significant carry waves, valuation cones, and periodic cycles evolve.',
  pBase:
    'Selects the prime base <i>p</i> for classical <i>p</i>-adic expansion in ℤ<sub><i>p</i></sub>. The Legendre badge (5/<i>p</i>) indicates whether <i>x</i>² − <i>x</i> − 1 splits in ℤ<sub><i>p</i></sub> (+1: <i>p</i> ≡ ±1 mod 5), stays inert (−1: <i>p</i> ≡ ±2 mod 5), or ramifies (0: <i>p</i> = 5).',
  fkBase:
    'Selects the Fibonacci index <i>k</i> for <i>F<sub>k</sub></i>-adic expansion in ℤ<sub><i>F<sub>k</sub></i></sub> (<code>gAdic</code> in <code>NumerakMathAPI</code>). Composite bases like <i>F</i><sub>6</sub> = 8, <i>F</i><sub>8</sub> = 21 = 3·7, and <i>F</i><sub>10</sub> = 55 = 5·11 contain zero divisors handled via Factor-and-Project.',
  depth:
    'Number of least-significant adic digits <i>D</i> computed modulo <i>B<sup>D</sup></i> (<i>d</i><sub>0</sub> is units mod <i>B</i>, <i>d</i><sub>1</sub> is the <i>B</i>¹ place, …, <i>d</i><sub><i>D</i>−1</sub> is the <i>B</i><sup><i>D</i>−1</sup> place).',
  factorProject:
    'When gcd(<i>b</i>, <i>B</i>) &gt; 1, raw modular inversion fails. Factor-and-Project decomposes <i>b</i> = <i>b</i><sub>∥</sub> · <i>b</i><sub>⊥</sub> with gcd(<i>b</i><sub>⊥</sub>, <i>B</i>) = 1, factors out the singular divisor 1/<i>b</i><sub>∥</sub>, and projects the invertible unit cofactor (<i>a</i> / <i>b</i><sub>⊥</sub>) mod <i>B<sup>D</sup></i>.',
  carpet:
    '2D Tapestry of Scrub Step (vertical) vs. Digit Place <i>d</i><sub>0</sub> … <i>d</i><sub><i>D</i>−1</sub> (horizontal, least-significant on left). Zero digits render dark obsidian so valuation cones carve triangles; non-zero digits use a normalized phase palette. Click any row to jump cursor.',
  matrix:
    '2D (<i>a</i> × <i>b</i>) grid of rational numbers <i>a</i>/<i>b</i> (1 ≤ <i>a</i>, <i>b</i> ≤ 16). Cell color encodes repeating adic cycle length <i>L</i>; amber/coral borders mark denominators sharing a factor with <i>B</i> (projected via Factor-and-Project). Click any cell to inspect <i>a</i>/<i>b</i>.',
  trackP:
    'Classical <i>p</i>-adic expansion <i>X</i> ≡ <i>d</i><sub>0</sub> + <i>d</i><sub>1</sub><i>p</i> + … + <i>d</i><sub><i>D</i>−1</sub><i>p</i><sup><i>D</i>−1</sup> (mod <i>p<sup>D</sup></i>). Rationals <i>a</i>/<i>b</i> become eventually periodic with period dividing φ(<i>b</i><sub>⊥</sub>); split ℚ(√5) irrationals expand non-repetitively via Hensel lifting.',
  trackF:
    'Discrete <i>F<sub>k</sub></i>-adic expansion <i>X</i> ≡ <i>d</i><sub>0</sub> + <i>d</i><sub>1</sub><i>F<sub>k</sub></i> + … + <i>d</i><sub><i>D</i>−1</sub><i>F<sub>k</sub></i><sup><i>D</i>−1</sup> (mod <i>F<sub>k</sub><sup>D</sup></i>) via <code>NumerakMathAPI.gAdic</code> + Factor-and-Project.',
  trackPhi:
    'Actual Base-φ (canonical greedy β-expansion): α = Σ <i>c<sub>e</sub></i> φ<sup><i>e</i></sup> with non-adjacent binary digits <i>c<sub>e</sub></i> ∈ {0, 1}, <i>c<sub>e</sub>c</i><sub><i>e</i>−1</sub> = 0. Elements of ℤ[φ] (such as φ = 10<sub>φ</sub>, 1/φ = 0.1<sub>φ</sub>, √5 = 10.1<sub>φ</sub>, 2 = 10.01<sub>φ</sub>) terminate finitely, whereas ordinary rationals 1/<i>b</i> expand into periodic bit-streams.',
  trackOrd:
    'Base Ordinal Sequence (Zeckendorf GMT decomposition <i>X</i> = Σ <i>F</i><sub><i>r<sub>m</sub></i></sub>). Ordinals <i>F<sub>r</sub></i> highlighted in cyan/struck-through satisfy <i>k</i> | <i>r</i> (<code>pisanoMod(r, k) = 0</code>), so they vanish modulo <i>F<sub>k</sub></i>—showing why Zeckendorf transforms compress <i>F<sub>k</sub></i>-adic reduction.',
  zoneWindow:
    '3-Zone <i>G</i>-adic Boundary Law for <i>F<sub>N</sub></i> (<i>N</i> = <i>k</i>·<i>u</i>·<i>F<sub>k</sub></i><sup><i>v</i>−1</sup>): <b>Zone 1</b> [0 .. <i>z</i><sub>1</sub>−1] has <i>v</i> trailing zeros; <b>Zone 2</b> [<i>z</i><sub>1</sub> .. <i>z</i><sub>3</sub>−1] locks ~2<i>v</i> frozen Universal Signature digits (±<i>u</i>·<i>S</i><sub>∞</sub>); <b>Zone 3</b> [<i>z</i><sub>3</sub> .. ∞) jumps via Vieta–Chebyshev cancellation directly to the live −(5/24)<i>u</i><sup>3</sup> innovation boundary without materializing <i>F<sub>N</sub></i>.'
};

const mode = ref('ratio');
const cursor = ref(6);
const ratioAxis = ref('den');
const fixedNum = ref(5);
const fixedDen = ref(14);
const strideType = ref('1');
const algPreset = ref('phi_ratios');
const adicWindow = ref('raw'); // 'raw' | 'zone2' | 'zone3'
const ladderAxis = ref('v');   // 'v' | 'u'
const ladderU = ref(1);
const ladderV = ref(18);

const pBaseIdx = ref(4); // PRIME_BASES[4] = 11 (split prime!)
const fkIndex = ref(8);  // F_8 = 21 = 3 * 7 (composite Fibonacci base!)
const numDigits = ref(16);
const windowSize = ref(44);
const viewTab = ref('carpet'); // 'carpet' | 'matrix'

const isPlaying = ref(false);
let playTimer = null;

const pCanvasRef = ref(null);
const fCanvasRef = ref(null);

const activePrime = computed(() => PRIME_BASES[pBaseIdx.value] || 11);

const effectiveStride = computed(() => {
  if (strideType.value === '1') return 1;
  if (strideType.value === 'p') return activePrime.value;
  if (strideType.value === 'fk') {
    let a = 0, b = 1;
    for (let i = 1; i < fkIndex.value; i++) { const c = a + b; a = b; b = c; }
    return b;
  }
  if (strideType.value === 'k') return fkIndex.value;
  return 1;
});

const cursorMax = computed(() => (mode.value === 'golden_ladder' && ladderAxis.value === 'v' ? 48 : 240));

const dataset = computed(() => {
  return computeScrubDataset({
    mode: mode.value,
    cursor: Math.min(cursorMax.value, cursor.value),
    windowSize: windowSize.value,
    pBase: activePrime.value,
    fkIndex: fkIndex.value,
    numDigits: numDigits.value,
    stride: effectiveStride.value,
    fixedNum: fixedNum.value,
    fixedDen: fixedDen.value,
    ratioAxis: ratioAxis.value,
    algPreset: algPreset.value,
    adicWindow: adicWindow.value,
    ladderAxis: ladderAxis.value,
    ladderU: ladderU.value,
    ladderV: ladderV.value,
    includeMatrix: viewTab.value === 'matrix',
    matrixMax: 16
  });
});

const cursorMin = computed(() => {
  if (
    (mode.value === 'ratio' && ratioAxis.value === 'den') ||
    mode.value === 'golden_ladder' ||
    mode.value === 'convergent_phi' ||
    mode.value === 'convergent_sqrt5' ||
    (mode.value === 'algebraic' && algPreset.value !== 'phi_powers')
  ) {
    return 1;
  }
  return 0;
});

function digitZoneClass(adic, idx) {
  if (!adic || !adic.zoneInfo || adic.zoneInfo.zeroBoundary <= 0) return '';
  const absPos = (adic.startDigitIndex || 0) + idx;
  if (absPos < adic.zoneInfo.zeroBoundary) return 'zone-z1';
  if (absPos < adic.zoneInfo.innovationBoundary) return 'zone-z2';
  return 'zone-z3';
}

function applyPreset(name) {
  stopPlay();
  if (name === 'composite_ratio') {
    mode.value = 'ratio';
    ratioAxis.value = 'den';
    fixedNum.value = 5;
    fkIndex.value = 8; // F_8 = 21 = 3 * 7
    pBaseIdx.value = PRIME_BASES.indexOf(7);
    adicWindow.value = 'raw';
    cursor.value = 14; // 5 / 14 -> factors 7, projects 5 / 2!
    numDigits.value = 16;
    viewTab.value = 'carpet';
  } else if (name === 'fib_tree') {
    mode.value = 'fibonacci';
    strideType.value = '1';
    adicWindow.value = 'raw';
    pBaseIdx.value = PRIME_BASES.indexOf(2);
    fkIndex.value = 5; // F_5 = 5
    cursor.value = 24;
    numDigits.value = 14;
    viewTab.value = 'carpet';
  } else if (name === 'golden_zones') {
    mode.value = 'golden_ladder';
    ladderAxis.value = 'v';
    ladderU.value = 3;
    adicWindow.value = 'zone3'; // Bypass v1 zeros + v2 frozen signature -> Zone 3 innovation!
    pBaseIdx.value = PRIME_BASES.indexOf(13); // p = 13 = F_7 shows raw all-zeros on left carpet!
    fkIndex.value = 7;                        // F_7 = 13 jumps straight to 3v = 54 on right carpet!
    cursor.value = 18;
    windowSize.value = 36;
    numDigits.value = 16;
    viewTab.value = 'carpet';
  } else if (name === 'phi_convergent') {
    mode.value = 'convergent_phi';
    adicWindow.value = 'raw';
    pBaseIdx.value = PRIME_BASES.indexOf(11); // Split prime (5/11) = +1
    fkIndex.value = 11;                       // F_11 = 89, also split prime!
    cursor.value = 12;
    numDigits.value = 14;
    viewTab.value = 'carpet';
  } else if (name === 'qsqrt5_duality') {
    mode.value = 'algebraic';
    algPreset.value = 'sqrt5_ratios';
    adicWindow.value = 'raw';
    pBaseIdx.value = PRIME_BASES.indexOf(11);
    fkIndex.value = 11; // F_11 = 89
    cursor.value = 1;   // Exact sqrt(5) = 10.1_phi vs infinite Hensel digits!
    numDigits.value = 16;
    viewTab.value = 'carpet';
  }
}

function stepCursor(delta) {
  const next = Math.max(cursorMin.value, Math.min(cursorMax.value, cursor.value + delta));
  cursor.value = next;
}

function stopPlay() {
  if (playTimer) {
    clearInterval(playTimer);
    playTimer = null;
  }
  isPlaying.value = false;
}

function togglePlay() {
  if (isPlaying.value) {
    stopPlay();
    return;
  }
  isPlaying.value = true;
  playTimer = setInterval(() => {
    if (cursor.value >= cursorMax.value) {
      cursor.value = cursorMin.value;
    } else {
      cursor.value += 1;
    }
  }, 140);
}

function resetControls() {
  stopPlay();
  cursor.value = Math.max(cursorMin.value, 6);
}

function digitColor(digit, base, alpha = 1) {
  if (digit === 0) return `rgba(13, 17, 23, ${alpha})`;
  const norm = base <= 2 ? 0.55 : (digit - 1) / Math.max(1, base - 2);
  // Perceptually distinct cool-to-warm mathematical spectrum (cyan -> violet -> coral -> gold)
  const hue = (195 + norm * 210) % 360;
  const sat = 78;
  const light = 46 + (digit % 2) * 7;
  return `hsla(${hue.toFixed(0)}, ${sat}%, ${light}%, ${alpha})`;
}

function drawSingleCarpet(canvas, ds, key) {
  if (!canvas || !ds) return;
  const rows = ds.rows;
  const D = numDigits.value;
  const W = rows.length;
  if (W === 0 || D === 0) return;

  const dpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1;
  const cssWidth = canvas.clientWidth || 420;
  const rowH = 11;
  const topPad = 22;
  const leftPad = 56;
  const rightPad = 8;
  const bottomPad = 8;
  const cssHeight = topPad + W * rowH + bottomPad;

  canvas.style.height = `${cssHeight}px`;
  canvas.width = Math.floor(cssWidth * dpr);
  canvas.height = Math.floor(cssHeight * dpr);

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssWidth, cssHeight);

  ctx.fillStyle = '#0b0f17';
  ctx.fillRect(0, 0, cssWidth, cssHeight);

  const gridW = Math.max(60, cssWidth - leftPad - rightPad);
  const cellW = gridW / D;

  const activeAdic = ds.active[key];
  const isShiftedZone = key === 'fAdic' && activeAdic?.zoneInfo && ds.adicWindow !== 'raw';

  // Column headers d₀ … d_{D−1} (or +0 … +(D−1) relative to zone start v or 3v)
  ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = '#8b949e';
  ctx.textAlign = 'center';
  const colLabelStride = D > 20 ? 4 : D > 12 ? 2 : 1;
  for (let j = 0; j < D; j += colLabelStride) {
    const cx = leftPad + (j + 0.5) * cellW;
    ctx.fillText(isShiftedZone ? `+${j}` : `d${toSub(j)}`, cx, 14);
  }

  for (let rIdx = 0; rIdx < W; rIdx++) {
    const row = rows[rIdx];
    const adic = row[key];
    const y = topPad + rIdx * rowH;

    // Row step label on left
    if (row.isCursor || rIdx % 4 === 0) {
      ctx.textAlign = 'right';
      ctx.fillStyle = row.isCursor ? '#f2cc60' : '#6e7681';
      ctx.font = row.isCursor
        ? 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace'
        : '9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      const formattedShort = formatPlainLabel(row.probe.shortLabel);
      const lbl = formattedShort.length > 7
        ? formattedShort.slice(0, 7)
        : formattedShort;
      ctx.fillText(lbl, leftPad - 8, y + rowH - 2);
    }

    // Factor-and-project amber gutter marker if bParallel > 1
    if (adic.isProjected) {
      ctx.fillStyle = adic.isPartialZeroDivisor ? '#ff7b72' : '#f2cc60';
      ctx.fillRect(leftPad - 4, y + 1, 2.5, rowH - 2);
    }

    if (!adic.available) {
      ctx.fillStyle = 'rgba(139, 148, 158, 0.12)';
      ctx.fillRect(leftPad, y + 1, gridW, rowH - 2);
      if (rIdx === Math.floor(W / 2)) {
        ctx.fillStyle = '#8b949e';
        ctx.textAlign = 'center';
        ctx.font = '10px sans-serif';
        ctx.fillText(adic.reason || 'Inert / No scalar root in ring', leftPad + gridW / 2, y + 8);
      }
      continue;
    }

    for (let j = 0; j < D; j++) {
      const dg = adic.digits[j] ?? 0;
      const x = leftPad + j * cellW;
      ctx.fillStyle = digitColor(dg, adic.base, 1);
      ctx.fillRect(x + 0.5, y + 0.5, Math.max(1, cellW - 1), rowH - 1);

      if (dg === 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.035)';
        ctx.strokeRect(x + 0.5, y + 0.5, Math.max(1, cellW - 1), rowH - 1);
      } else if (cellW >= 22 && adic.base <= 99) {
        ctx.fillStyle = 'rgba(9, 13, 22, 0.88)';
        ctx.font = 'bold 8.5px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(String(dg), x + cellW / 2, y + rowH - 2.2);
      }
    }

    // Draw Zone 1->2 (cyan) and Zone 2->3 (gold) horizon markers on fAdic rows when visible inside [start .. start+D]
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

    // Highlight active cursor row
    if (row.isCursor) {
      ctx.strokeStyle = '#f2cc60';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(leftPad - 0.5, y - 0.5, gridW + 1, rowH + 1);
      ctx.lineWidth = 1;
    }
  }
}

function renderCarpets() {
  if (viewTab.value !== 'carpet') return;
  drawSingleCarpet(pCanvasRef.value, dataset.value, 'pAdic');
  drawSingleCarpet(fCanvasRef.value, dataset.value, 'fAdic');
}

function handleCanvasClick(event, key) {
  const canvas = key === 'pAdic' ? pCanvasRef.value : fCanvasRef.value;
  if (!canvas || !dataset.value) return;
  const rect = canvas.getBoundingClientRect();
  const my = event.clientY - rect.top;
  const topPad = 22;
  const rowH = 11;
  const rows = dataset.value.rows;
  const rIdx = Math.floor((my - topPad) / rowH);
  if (rIdx >= 0 && rIdx < rows.length) {
    cursor.value = rows[rIdx].step;
  }
}

function selectMatrixCell(a, b) {
  stopPlay();
  mode.value = 'ratio';
  ratioAxis.value = 'den';
  fixedNum.value = a;
  cursor.value = b;
}

function isDigitInCycle(cycle, idx) {
  if (!cycle || cycle.terminates || cycle.periodLength === null || cycle.periodLength === 0) {
    return false;
  }
  return idx >= cycle.prePeriod && idx < cycle.prePeriod + cycle.periodLength;
}

function periodSummary(adic) {
  if (!adic || !adic.available) return 'Inert';
  if (adic.isAperiodicAlgebraic) return 'Aperiodic (Hensel)';
  if (!adic.cycle) return '—';
  if (adic.cycle.terminates) return 'Terminates (0̄)';
  if (adic.cycle.periodLength !== null) return `L = ${adic.cycle.periodLength}`;
  return 'Astrolarge Int';
}

function matrixCellStyle(period, isProjected, isPartialZeroDiv) {
  let bg = '#121824';
  if (period === 0) {
    bg = 'rgba(63, 185, 80, 0.24)';
  } else if (period > 0) {
    const hue = (200 + (period * 23) % 160) % 360;
    bg = `hsla(${hue}, 70%, 38%, 0.58)`;
  } else if (period < 0) {
    bg = 'rgba(210, 168, 255, 0.35)';
  }
  const border = isPartialZeroDiv
    ? '1px solid #ff7b72'
    : isProjected
      ? '1px solid #f2cc60'
      : '1px solid rgba(255,255,255,0.06)';
  return { background: bg, border };
}

watch([dataset, viewTab, numDigits, windowSize], async () => {
  if (cursor.value < cursorMin.value) {
    cursor.value = cursorMin.value;
  } else if (cursor.value > cursorMax.value) {
    cursor.value = cursorMax.value;
  }
  await nextTick();
  renderCarpets();
});

let resizeObserver = null;
onMounted(() => {
  renderCarpets();
  if (typeof ResizeObserver !== 'undefined' && pCanvasRef.value) {
    resizeObserver = new ResizeObserver(() => renderCarpets());
    resizeObserver.observe(pCanvasRef.value);
  }
});

onBeforeUnmount(() => {
  stopPlay();
  if (resizeObserver) resizeObserver.disconnect();
});
</script>

<template>
  <div class="adic-root">
    <!-- LEFT RAIL: CONTROLS & INVARIANTS -->
    <aside class="adic-panel adic-controls">
      <div class="adic-header">
        <div>
          <div class="adic-title-row">
            <h3 class="adic-title">Adic &amp; Base-φ Scrubber</h3>
            <span class="adic-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.title)">
              <span class="adic-q">?</span>
              <span class="adic-tip" v-html="HELP.title"></span>
            </span>
          </div>
          <p class="adic-subtitle"><i>p</i>-adic · <i>F<sub>k</sub></i>-adic (Factor &amp; Project) · Base-φ · Zeckendorf Ordinals</p>
        </div>
        <span class="adic-badge badge-perf" title="Wall-clock latency for computing the entire synchronized scrub window via NumerakMathAPI">
          {{ dataset.computeMs }} ms
        </span>
      </div>

      <!-- Discovery Presets -->
      <div class="adic-field">
        <label>
          <span class="lbl-with-help">
            Discovery Regimes
            <span class="adic-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.presets)">
              <span class="adic-q">?</span>
              <span class="adic-tip" v-html="HELP.presets"></span>
            </span>
          </span>
        </label>
        <div class="preset-grid">
          <button type="button" class="preset-btn" @click="applyPreset('composite_ratio')">
            5/<i>b</i> in Composite <i>F</i><sub>8</sub> = 21
          </button>
          <button type="button" class="preset-btn" @click="applyPreset('fib_tree')">
            <i>F<sub>n</sub></i> Valuation Cones
          </button>
          <button type="button" class="preset-btn preset-btn-span" @click="applyPreset('golden_zones')">
            Large Golden <i>v</i><sub>1</sub> → <i>v</i><sub>2</sub> → <i>v</i><sub>3</sub> Bypass (<i>F</i><sub>7·3·13<sup><i>v</i>−1</sup></sub>)
          </button>
          <button type="button" class="preset-btn" @click="applyPreset('phi_convergent')">
            <i>F</i><sub><i>n</i>+1</sub>/<i>F<sub>n</sub></i> → φ Orbit
          </button>
          <button type="button" class="preset-btn" @click="applyPreset('qsqrt5_duality')">
            √5: 10.1<sub>φ</sub> vs. Hensel
          </button>
        </div>
      </div>

      <!-- Probe Family Selector -->
      <div class="adic-field">
        <label>
          <span class="lbl-with-help">
            Scrub Domain / Family
            <span class="adic-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.mode)">
              <span class="adic-q">?</span>
              <span class="adic-tip" v-html="HELP.mode"></span>
            </span>
          </span>
        </label>
        <select v-model="mode">
          <option value="ratio">Rational Ratio Scrubber (a / b)</option>
          <option value="integer">Integer Sweep (x = s · stride)</option>
          <option value="fibonacci">Fibonacci Sequence (Fₙ)</option>
          <option value="golden_ladder">Golden Power Ladder (F_{k·u·Fₖ^{v−1}})</option>
          <option value="lucas">Lucas Sequence (Lₙ)</option>
          <option value="convergent_phi">Golden Convergents (Fₙ₊₁ / Fₙ → φ)</option>
          <option value="convergent_sqrt5">Root-5 Convergents (Lₙ / Fₙ → √5)</option>
          <option value="algebraic">Exact Algebraic Irrationals in ℚ(√5)</option>
        </select>
      </div>

      <!-- Mode-specific sub-controls -->
      <div v-if="mode === 'ratio'" class="adic-row-2">
        <div class="adic-field">
          <label>Scrub Axis</label>
          <select v-model="ratioAxis">
            <option value="den">Scrub Denominator b</option>
            <option value="num">Scrub Numerator a</option>
            <option value="farey">Affine (a + s) / (b + s)</option>
          </select>
        </div>
        <div v-if="ratioAxis !== 'num'" class="adic-field">
          <label>
            <span>Locked Numerator <i>a</i></span>
            <span class="adic-mono">{{ fixedNum }}</span>
          </label>
          <input type="range" min="-24" max="55" step="1" v-model.number="fixedNum" />
        </div>
        <div v-else class="adic-field">
          <label>
            <span>Locked Denominator <i>b</i></span>
            <span class="adic-mono">{{ fixedDen }}</span>
          </label>
          <input type="range" min="1" max="55" step="1" v-model.number="fixedDen" />
        </div>
      </div>

      <div v-if="mode === 'golden_ladder'" class="adic-row-2">
        <div class="adic-field">
          <label>Ladder Axis</label>
          <select v-model="ladderAxis">
            <option value="v">Scrub Zero Depth v</option>
            <option value="u">Scrub Coprime Unit u</option>
          </select>
        </div>
        <div v-if="ladderAxis === 'v'" class="adic-field">
          <label>
            <span>Unit Index <i>u</i><sub>#</sub></span>
            <span class="adic-mono">{{ ladderU }}</span>
          </label>
          <input type="range" min="1" max="32" step="1" v-model.number="ladderU" />
        </div>
        <div v-else class="adic-field">
          <label>
            <span>Zero Depth <i>v</i></span>
            <span class="adic-mono">{{ ladderV }}</span>
          </label>
          <input type="range" min="1" max="36" step="1" v-model.number="ladderV" />
        </div>
      </div>

      <div v-if="mode === 'fibonacci' || mode === 'golden_ladder'" class="adic-field">
        <label>
          <span class="lbl-with-help">
            <i>F<sub>k</sub></i>-adic LSB Zone Window
            <span class="adic-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.zoneWindow)">
              <span class="adic-q">?</span>
              <span class="adic-tip" v-html="HELP.zoneWindow"></span>
            </span>
          </span>
          <span class="adic-mono">
            {{ adicWindow === 'raw' ? 'd₀..' : adicWindow === 'zone2' ? 'dᵥ.. (Sig)' : 'd₃ᵥ.. (Innov)' }}
          </span>
        </label>
        <div class="zone-seg" role="group" aria-label="Fk-adic LSB Zone Window">
          <button
            type="button"
            class="zone-seg-btn"
            :class="{ active: adicWindow === 'raw' }"
            @click="adicWindow = 'raw'"
          >
            <i>v</i><sub>1</sub> Raw [<i>d</i><sub>0</sub>]
          </button>
          <button
            type="button"
            class="zone-seg-btn"
            :class="{ active: adicWindow === 'zone2' }"
            @click="adicWindow = 'zone2'"
          >
            <i>v</i><sub>2</sub> Sig [<i>d<sub>v</sub></i>]
          </button>
          <button
            type="button"
            class="zone-seg-btn"
            :class="{ active: adicWindow === 'zone3' }"
            @click="adicWindow = 'zone3'"
          >
            <i>v</i><sub>3</sub> Innov [<i>d</i><sub>3<i>v</i></sub>]
          </button>
        </div>
      </div>

      <div v-if="mode === 'integer' || mode === 'fibonacci' || mode === 'lucas'" class="adic-field">
        <label>
          <span>Step Stride</span>
          <span class="adic-mono">×{{ effectiveStride }}</span>
        </label>
        <select v-model="strideType">
          <option value="1">Unit Step (×1)</option>
          <option value="k">Fibonacci Index k (×{{ fkIndex }})</option>
          <option value="p">Prime Base p (×{{ activePrime }})</option>
          <option value="fk">Fibonacci Base F{{ toSub(fkIndex) }} (×{{ dataset.fkMeta.baseBig }})</option>
        </select>
      </div>

      <div v-if="mode === 'algebraic'" class="adic-field">
        <label>Algebraic ℚ(√5) Family</label>
        <select v-model="algPreset">
          <option value="phi_ratios">Golden Fractions: φ / s</option>
          <option value="sqrt5_ratios">Root-5 Fractions: √5 / s = (2φ − 1) / s</option>
          <option value="phi_powers">Two-Sided Powers: φˢ⁻⁸</option>
        </select>
      </div>

      <!-- Primary Cursor Scrubber -->
      <div class="adic-scrubber-box">
        <div class="adic-field">
          <label>
            <span class="lbl-with-help">
              Active Probe Cursor (<i>s</i> = {{ cursor }})
              <span class="adic-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.cursor)">
                <span class="adic-q">?</span>
                <span class="adic-tip" v-html="HELP.cursor"></span>
              </span>
            </span>
            <code class="probe-pill" v-html="formatMathHtml(dataset.active.probe.label)"></code>
          </label>
          <input type="range" :min="cursorMin" :max="cursorMax" step="1" v-model.number="cursor" />
        </div>
        <div class="adic-btn-row">
          <button type="button" class="adic-btn adic-btn-primary" @click="togglePlay">
            {{ isPlaying ? 'Pause Scrub' : 'Auto-Scrub' }}
          </button>
          <button type="button" class="adic-btn adic-btn-secondary" @click="stepCursor(-1)">
            −1
          </button>
          <button type="button" class="adic-btn adic-btn-secondary" @click="stepCursor(1)">
            +1
          </button>
          <button type="button" class="adic-btn adic-btn-ghost" @click="resetControls">
            Reset
          </button>
        </div>
      </div>

      <!-- Base Selectors -->
      <div class="base-box">
        <div class="adic-field">
          <label>
            <span class="lbl-with-help">
              <i>p</i>-adic Prime Base <i>p</i>
              <span class="adic-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.pBase)">
                <span class="adic-q">?</span>
                <span class="adic-tip" v-html="HELP.pBase"></span>
              </span>
            </span>
            <span class="adic-mono">
              <i>p</i> = {{ dataset.pMeta.p }} · π(<i>p</i>) = {{ dataset.pMeta.pisano }}
            </span>
          </label>
          <input type="range" min="0" :max="PRIME_BASES.length - 1" step="1" v-model.number="pBaseIdx" />
          <div class="meta-pills">
            <span
              class="mini-pill"
              :class="dataset.pMeta.legendre5 === 1 ? 'pill-green' : dataset.pMeta.legendre5 === 0 ? 'pill-gold' : 'pill-muted'"
            >
              (5/{{ dataset.pMeta.p }}): {{ dataset.pMeta.regime }}
            </span>
            <span v-if="dataset.pMeta.fibIndex" class="mini-pill pill-purple">
              Also Fib Prime <i>F</i><sub>{{ dataset.pMeta.fibIndex }}</sub>
            </span>
          </div>
        </div>

        <div class="adic-field" style="margin-top: 8px;">
          <label>
            <span class="lbl-with-help">
              <i>F<sub>k</sub></i>-adic Base <i>F<sub>k</sub></i>
              <span class="adic-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.fkBase)">
                <span class="adic-q">?</span>
                <span class="adic-tip" v-html="HELP.fkBase"></span>
              </span>
            </span>
            <span class="adic-mono">
              <i>F</i><sub>{{ dataset.fkMeta.k }}</sub> = {{ dataset.fkMeta.baseBig }} · π = {{ dataset.fkMeta.pisano }}
            </span>
          </label>
          <input type="range" :min="FK_INDICES[0]" :max="FK_INDICES[FK_INDICES.length - 1]" step="1" v-model.number="fkIndex" />
          <div class="meta-pills">
            <span class="mini-pill" :class="dataset.fkMeta.isPrime ? 'pill-green' : 'pill-coral'">
              <template v-if="dataset.fkMeta.isPrime">Prime <i>F</i><sub>{{ dataset.fkMeta.k }}</sub></template>
              <span v-else v-html="`Composite (${formatMathHtml(dataset.fkMeta.factorStr)})`"></span>
            </span>
            <span class="mini-pill" :class="dataset.fkMeta.canLiftPhi ? 'pill-green' : 'pill-muted'">
              <template v-if="dataset.fkMeta.canLiftPhi">φ Splits in ℤ<sub><i>F</i><sub>{{ dataset.fkMeta.k }}</sub></sub></template>
              <template v-else>φ Inert / Ramified</template>
            </span>
          </div>
        </div>
      </div>

      <!-- Depth & Window -->
      <div class="adic-row-2">
        <div class="adic-field">
          <label>
            <span class="lbl-with-help">
              Digits <i>D</i>
              <span class="adic-help tip-right" tabindex="0" :aria-label="plainHelp(HELP.depth)">
                <span class="adic-q">?</span>
                <span class="adic-tip" v-html="HELP.depth"></span>
              </span>
            </span>
            <span class="adic-mono">{{ numDigits }}</span>
          </label>
          <input type="range" min="8" max="28" step="2" v-model.number="numDigits" />
        </div>
        <div class="adic-field">
          <label>
            <span>Window Rows</span>
            <span class="adic-mono">{{ windowSize }}</span>
          </label>
          <input type="range" min="24" max="72" step="4" v-model.number="windowSize" />
        </div>
      </div>

      <!-- Live Summary Metrics -->
      <div class="adic-metrics">
        <div class="adic-metric-card">
          <div class="adic-metric-val c-blue">{{ periodSummary(dataset.active.pAdic) }}</div>
          <div class="adic-metric-lbl">{{ dataset.pMeta.p }}-adic Cycle</div>
        </div>
        <div class="adic-metric-card">
          <div class="adic-metric-val c-purple">{{ periodSummary(dataset.active.fAdic) }}</div>
          <div class="adic-metric-lbl"><i>F</i><sub>{{ dataset.fkMeta.k }}</sub>-adic Cycle</div>
        </div>
        <div class="adic-metric-card">
          <div class="adic-metric-val c-gold">
            {{ dataset.active.basePhi.terminates ? 'Finite' : `L = ${dataset.active.basePhi.periodLength || '…'}` }}
          </div>
          <div class="adic-metric-lbl">Base-φ β-Cycle</div>
        </div>
      </div>
    </aside>

    <!-- RIGHT WORKSPACE: CARPETS / MATRIX + 4-TRACK DUALITY INSPECTOR -->
    <section class="adic-viz-col">
      <!-- TOP PANEL: SYNCHRONIZED PATTERN CARPET OR 2D RATIO MATRIX -->
      <div class="adic-panel">
        <div class="viz-top-bar">
          <div class="tab-group">
            <button
              type="button"
              class="tab-btn"
              :class="{ active: viewTab === 'carpet' }"
              @click="viewTab = 'carpet'"
            >
              Synchronized Adic Tapestries (Scrub × Depth)
            </button>
            <button
              type="button"
              class="tab-btn"
              :class="{ active: viewTab === 'matrix' }"
              @click="viewTab = 'matrix'"
            >
              2D Ratio Periodicity &amp; Zero-Divisor Lattice (<i>a</i> × <i>b</i>)
            </button>
          </div>
          <span
            class="adic-help tip-left"
            tabindex="0"
            :aria-label="plainHelp(viewTab === 'carpet' ? HELP.carpet : HELP.matrix)"
          >
            <span class="adic-q">?</span>
            <span class="adic-tip" v-html="viewTab === 'carpet' ? HELP.carpet : HELP.matrix"></span>
          </span>
        </div>

        <!-- TAB 1: DUAL ADIC CARPET -->
        <div v-if="viewTab === 'carpet'">
          <div class="carpet-legend">
            <span class="leg-item"><i class="leg-swatch" style="background:#0d1117;border:1px solid rgba(255,255,255,0.2)"></i> <span><i>d<sub>j</sub></i> = 0 (Valuation Cone)</span></span>
            <span class="leg-item"><i class="leg-swatch" style="background:linear-gradient(90deg,#38bdf8,#c084fc,#fb7185)"></i> <span>Non-zero Residue <i>d<sub>j</sub></i> ∈ [1, <i>B</i>−1]</span></span>
            <span class="leg-item"><i class="leg-swatch" style="background:#38bdf8"></i> <span>Zone 1→2 Sig Start (<i>v</i>)</span></span>
            <span class="leg-item"><i class="leg-swatch" style="background:#f2cc60"></i> <span>Zone 2→3 Innov (3<i>v</i>) / Pole</span></span>
            <span class="leg-item"><i class="leg-swatch" style="background:#ff7b72"></i> <span>Composite Zero-Divisor 1/<i>b</i><sub>∥</sub></span></span>
          </div>

          <div class="carpet-grid">
            <div class="carpet-col">
              <div class="carpet-col-hdr">
                <span class="c-blue">Classical {{ dataset.pMeta.p }}-adic Stream (ℤ<sub>{{ dataset.pMeta.p }}</sub>)</span>
                <code class="adic-formula">Raw [<i>d</i><sub>0</sub>..] mod {{ dataset.pMeta.p }}<sup>{{ numDigits }}</sup></code>
              </div>
              <canvas
                ref="pCanvasRef"
                class="carpet-canvas"
                @click="handleCanvasClick($event, 'pAdic')"
              ></canvas>
            </div>

            <div class="carpet-col">
              <div class="carpet-col-hdr">
                <span class="c-purple">Discrete <i>F</i><sub>{{ dataset.fkMeta.k }}</sub>-adic Stream (Base {{ dataset.fkMeta.baseBig }})</span>
                <code class="adic-formula">
                  <template v-if="(mode === 'fibonacci' || mode === 'golden_ladder') && adicWindow === 'zone2'">
                    Zone 2 Sig [<i>d<sub>v</sub></i>..<i>d</i><sub><i>v</i>+{{ numDigits - 1 }}</sub>]
                  </template>
                  <template v-else-if="(mode === 'fibonacci' || mode === 'golden_ladder') && adicWindow === 'zone3'">
                    Zone 3 Innov [<i>d</i><sub>3<i>v</i></sub>..<i>d</i><sub>3<i>v</i>+{{ numDigits - 1 }}</sub>]
                  </template>
                  <template v-else>
                    Factor &amp; Project mod {{ dataset.fkMeta.baseBig }}<sup>{{ numDigits }}</sup>
                  </template>
                </code>
              </div>
              <canvas
                ref="fCanvasRef"
                class="carpet-canvas"
                @click="handleCanvasClick($event, 'fAdic')"
              ></canvas>
            </div>
          </div>
        </div>

        <!-- TAB 2: 2D RATIO MATRIX (a x b) -->
        <div v-else-if="dataset.ratioMatrix" class="matrix-wrap">
          <div class="carpet-legend">
            <span class="leg-item"><i class="leg-swatch" style="background:rgba(63,185,80,0.35)"></i> Terminates (Integer)</span>
            <span class="leg-item"><i class="leg-swatch" style="background:hsla(245,70%,42%,0.65)"></i> Periodic Cycle Length <i>L</i></span>
            <span class="leg-item"><i class="leg-swatch" style="border:1.5px solid #f2cc60;background:transparent"></i> Pure Pole (<i>B</i> | <i>b</i>)</span>
            <span class="leg-item"><i class="leg-swatch" style="border:1.5px solid #ff7b72;background:transparent"></i> Partial Composite Divisor (1 &lt; gcd(<i>b</i>, <i>F<sub>k</sub></i>) &lt; <i>F<sub>k</sub></i>)</span>
          </div>

          <div class="carpet-grid">
            <!-- p-adic matrix -->
            <div class="carpet-col">
              <div class="carpet-col-hdr">
                <span class="c-blue">{{ dataset.pMeta.p }}-adic Period <i>L</i><sub>{{ dataset.pMeta.p }}</sub>(<i>a</i> / <i>b</i>)</span>
                <code class="adic-formula">Click cell (a, b) to inspect</code>
              </div>
              <div class="ratio-table">
                <div class="rt-row rt-hdr">
                  <span class="rt-corner">a\b</span>
                  <span v-for="b in 16" :key="`ph-${b}`" class="rt-hdr-cell">{{ b }}</span>
                </div>
                <div v-for="(rowCells, rIdx) in dataset.ratioMatrix" :key="`pr-${rIdx}`" class="rt-row">
                  <span class="rt-hdr-cell">{{ rIdx + 1 }}</span>
                  <button
                    v-for="cell in rowCells"
                    :key="`pc-${cell.a}-${cell.b}`"
                    type="button"
                    class="rt-cell"
                    :style="matrixCellStyle(cell.pPeriod, cell.pProjected, false)"
                    :title="`${cell.a}/${cell.b} in ${dataset.pMeta.p}-adic: ${cell.pPeriod === 0 ? 'Terminates' : 'Period L = ' + cell.pPeriod}${cell.pProjected ? ' (Factored pole)' : ''}`"
                    @click="selectMatrixCell(cell.a, cell.b)"
                  >
                    {{ cell.pPeriod === 0 ? '·' : cell.pPeriod > 0 ? cell.pPeriod : '∞' }}
                  </button>
                </div>
              </div>
            </div>

            <!-- F_k-adic matrix -->
            <div class="carpet-col">
              <div class="carpet-col-hdr">
                <span class="c-purple"><i>F</i><sub>{{ dataset.fkMeta.k }}</sub>-adic Projected Period <i>L</i><sub><i>F</i><sub>{{ dataset.fkMeta.k }}</sub></sub>(<i>a</i> / <i>b</i>)</span>
                <code class="adic-formula" v-html="`Base ${dataset.fkMeta.baseBig} = ${formatMathHtml(dataset.fkMeta.factorStr)}`"></code>
              </div>
              <div class="ratio-table">
                <div class="rt-row rt-hdr">
                  <span class="rt-corner">a\b</span>
                  <span v-for="b in 16" :key="`fh-${b}`" class="rt-hdr-cell">{{ b }}</span>
                </div>
                <div v-for="(rowCells, rIdx) in dataset.ratioMatrix" :key="`fr-${rIdx}`" class="rt-row">
                  <span class="rt-hdr-cell">{{ rIdx + 1 }}</span>
                  <button
                    v-for="cell in rowCells"
                    :key="`fc-${cell.a}-${cell.b}`"
                    type="button"
                    class="rt-cell"
                    :style="matrixCellStyle(cell.fPeriod, cell.fProjected, cell.fPartialZeroDiv)"
                    :title="`${cell.a}/${cell.b} in F${toSub(dataset.fkMeta.k)}-adic: ${cell.fPeriod === 0 ? 'Terminates' : 'Period L = ' + cell.fPeriod}${cell.fPartialZeroDiv ? ' (Partial zero-divisor factored)' : cell.fProjected ? ' (Pure pole factored)' : ''}`"
                    @click="selectMatrixCell(cell.a, cell.b)"
                  >
                    {{ cell.fPeriod === 0 ? '·' : cell.fPeriod > 0 ? cell.fPeriod : '∞' }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- BOTTOM PANEL: 4-TRACK DUALITY INSPECTOR -->
      <div class="adic-panel duality-panel">
        <div class="duality-hdr">
          <div class="lbl-with-help">
            <strong>4-Representation Duality Inspector:</strong>
            <code class="probe-pill" v-html="formatMathHtml(dataset.active.probe.label)"></code>
            <span class="approx-lbl">
              {{ Number.isFinite(dataset.active.probe.approxReal)
                ? `≈ ${dataset.active.probe.approxReal.toPrecision(8)}`
                : (dataset.active.probe.approxText || '—') }}
            </span>
          </div>
          <span class="lbl-with-help" style="font-size: 0.74rem; color: #8b949e;">
            Factor &amp; Project Policy Active
            <span class="adic-help tip-left" tabindex="0" :aria-label="plainHelp(HELP.factorProject)">
              <span class="adic-q">?</span>
              <span class="adic-tip" v-html="HELP.factorProject"></span>
            </span>
          </span>
        </div>

        <!-- Track 1: Classical p-adic -->
        <div class="track-card">
          <div class="track-hdr">
            <span class="lbl-with-help c-blue">
              <span>1. Classical {{ dataset.pMeta.p }}-adic Expansion (ℤ<sub>{{ dataset.pMeta.p }}</sub>, Least-Significant <i>d</i><sub>0</sub> → <i>d</i><sub>{{ numDigits - 1 }}</sub>)</span>
              <span class="adic-help tip-bottom" tabindex="0" :aria-label="plainHelp(HELP.trackP)">
                <span class="adic-q">?</span>
                <span class="adic-tip" v-html="HELP.trackP"></span>
              </span>
            </span>
            <div class="track-badges">
              <span v-if="dataset.active.pAdic.isProjected" class="mini-pill pill-gold">
                Factored Pole 1/{{ dataset.active.pAdic.bParallel }} · Projected /{{ dataset.active.pAdic.bPerp }}
              </span>
              <span class="mini-pill pill-blue">val = {{ dataset.active.pAdic.netValuationLabel }}</span>
              <span class="mini-pill pill-muted">{{ periodSummary(dataset.active.pAdic) }}</span>
            </div>
          </div>
          <div v-if="dataset.active.pAdic.available" class="digit-strip">
            <span
              v-for="(dg, idx) in dataset.active.pAdic.digits"
              :key="`tp-${idx}`"
              class="digit-chip"
              :class="{ 'in-cycle': isDigitInCycle(dataset.active.pAdic.cycle, idx), 'is-zero': dg === 0 }"
              :style="{ borderColor: isDigitInCycle(dataset.active.pAdic.cycle, idx) ? '#58a6ff' : 'rgba(255,255,255,0.1)' }"
              :title="`d${toSub(idx)} · ${dataset.pMeta.p}${toSup(idx)}`"
            >
              <small>d<sub>{{ idx }}</sub></small>
              <strong>{{ dg }}</strong>
            </span>
          </div>
          <div v-else class="inert-notice">
            {{ dataset.active.pAdic.reason }} — Quadratic element lives in unramified extension ℤ<sub>{{ dataset.pMeta.p }}</sub>[φ], not scalar ℤ<sub>{{ dataset.pMeta.p }}</sub>.
          </div>
        </div>

        <!-- Track 2: Discrete F_k-adic (Factor & Project) -->
        <div class="track-card">
          <div class="track-hdr">
            <span class="lbl-with-help c-purple">
              <span>2. Discrete <i>F</i><sub>{{ dataset.fkMeta.k }}</sub>-adic Expansion (Base <i>F</i><sub>{{ dataset.fkMeta.k }}</sub> = {{ dataset.fkMeta.baseBig }}, Factor &amp; Project)</span>
              <span class="adic-help tip-bottom" tabindex="0" :aria-label="plainHelp(HELP.trackF)">
                <span class="adic-q">?</span>
                <span class="adic-tip" v-html="HELP.trackF"></span>
              </span>
            </span>
            <div class="track-badges">
              <span
                v-if="dataset.active.fAdic.isProjected"
                class="mini-pill"
                :class="dataset.active.fAdic.isPartialZeroDivisor ? 'pill-coral' : 'pill-gold'"
              >
                Factored {{ dataset.active.fAdic.isPartialZeroDivisor ? 'Zero-Divisor' : 'Pole' }} 1/{{ dataset.active.fAdic.bParallel }} · Unit Cofactor /{{ dataset.active.fAdic.bPerp }}
              </span>
              <template v-if="dataset.active.fAdic.zoneInfo && dataset.active.fAdic.zoneInfo.zeroBoundary > 0">
                <span class="mini-pill pill-muted">
                  <i>v</i><sub>1</sub> Zeros: [0..{{ dataset.active.fAdic.zoneInfo.zeroBoundary - 1 }}]
                </span>
                <span class="mini-pill pill-blue">
                  <i>v</i><sub>2</sub> Sig: [{{ dataset.active.fAdic.zoneInfo.zeroBoundary }}..{{ dataset.active.fAdic.zoneInfo.innovationBoundary - 1 }}]
                </span>
                <span class="mini-pill pill-gold">
                  <i>v</i><sub>3</sub> Innov: <i>d</i><sub>{{ dataset.active.fAdic.zoneInfo.innovationBoundary }}</sub>+
                </span>
              </template>
              <span class="mini-pill pill-purple">val = {{ dataset.active.fAdic.netValuationLabel }}</span>
              <span class="mini-pill pill-muted">{{ periodSummary(dataset.active.fAdic) }}</span>
            </div>
          </div>
          <div v-if="dataset.active.fAdic.available" class="digit-strip">
            <span
              v-for="(dg, idx) in dataset.active.fAdic.digits"
              :key="`tf-${idx}`"
              class="digit-chip"
              :class="[
                digitZoneClass(dataset.active.fAdic, idx),
                { 'in-cycle-purple': isDigitInCycle(dataset.active.fAdic.cycle, idx), 'is-zero': dg === 0 }
              ]"
              :title="`d${toSub((dataset.active.fAdic.startDigitIndex || 0) + idx)} · ${dataset.fkMeta.baseBig}${toSup((dataset.active.fAdic.startDigitIndex || 0) + idx)}`"
            >
              <small>d<sub>{{ (dataset.active.fAdic.startDigitIndex || 0) + idx }}</sub></small>
              <strong>{{ dg }}</strong>
            </span>
          </div>
          <div v-else class="inert-notice">
            {{ dataset.active.fAdic.reason }} — Switch to split Fibonacci base (e.g. <i>F</i><sub>11</sub> = 89) to materialize scalar Hensel digits of φ or √5.
          </div>
        </div>

        <!-- Track 3: Actual Base-phi (Beta-Expansion) -->
        <div class="track-card">
          <div class="track-hdr">
            <span class="lbl-with-help c-gold">
              <span>3. Actual Base-φ Expansion (Bergman / Rényi β-Expansion, Σ <i>c<sub>e</sub></i> · φ<sup><i>e</i></sup>, Non-Adjacent <i>c<sub>e</sub>c</i><sub><i>e</i>−1</sub> = 0)</span>
              <span class="adic-help tip-bottom" tabindex="0" :aria-label="plainHelp(HELP.trackPhi)">
                <span class="adic-q">?</span>
                <span class="adic-tip" v-html="HELP.trackPhi"></span>
              </span>
            </span>
            <div class="track-badges">
              <span
                class="mini-pill"
                :class="dataset.active.basePhi.terminates ? 'pill-green' : 'pill-gold'"
              >
                <template v-if="dataset.active.basePhi.terminates">Exact Finite β-Stream</template>
                <template v-else>Periodic β-Cycle (<i>L</i><sub>φ</sub> = {{ dataset.active.basePhi.periodLength || '…' }})</template>
              </span>
            </div>
          </div>
          <div class="phi-strip-row">
            <code class="phi-formatted" v-html="formatMathHtml(dataset.active.basePhi.formatted)"></code>
            <div class="phi-bits">
              <span
                v-for="(b, idx) in dataset.active.basePhi.intDigits"
                :key="`pi-${idx}`"
                class="phi-bit"
                :class="{ 'bit-one': b === 1 }"
                :title="`φ${toSup(dataset.active.basePhi.intDigits.length - 1 - idx)}`"
              >
                {{ b }}
              </span>
              <span class="phi-radix">.</span>
              <span
                v-for="(b, idx) in dataset.active.basePhi.fracDigits.slice(0, 24)"
                :key="`pf-${idx}`"
                class="phi-bit"
                :class="{
                  'bit-one': b === 1,
                  'bit-cycle': dataset.active.basePhi.periodLength > 0 &&
                               idx >= dataset.active.basePhi.fracPrePeriod &&
                               idx < dataset.active.basePhi.fracPrePeriod + dataset.active.basePhi.periodLength
                }"
                :title="`φ${toSup(-(idx + 1))}`"
              >
                {{ b }}
              </span>
            </div>
          </div>
        </div>

        <!-- Track 4: Base Ordinal Sequence (Zeckendorf GMT) -->
        <div class="track-card">
          <div class="track-hdr">
            <span class="lbl-with-help c-green">
              <span>4. Base Ordinal Sequence (Canonical Zeckendorf GMT Decomposition &amp; <i>F</i><sub>{{ dataset.fkMeta.k }}</sub>-adic Vanishing Horizon)</span>
              <span class="adic-help tip-bottom" tabindex="0" :aria-label="plainHelp(HELP.trackOrd)">
                <span class="adic-q">?</span>
                <span class="adic-tip" v-html="HELP.trackOrd"></span>
              </span>
            </span>
            <div class="track-badges">
              <span class="mini-pill pill-green">
                {{ dataset.active.numOrdinals.roots.length }} Active Ordinals
              </span>
              <span v-if="dataset.active.numOrdinals.vanishingInFk.length > 0" class="mini-pill pill-blue">
                {{ dataset.active.numOrdinals.vanishingInFk.length }} Vanish mod <i>F</i><sub>{{ dataset.fkMeta.k }}</sub>
              </span>
            </div>
          </div>

          <div class="ordinal-list">
            <div class="ordinal-row">
              <span class="ord-lbl">
                {{ dataset.active.probe.v !== 0n ? 'Rational Part u:' : dataset.active.probe.d > 1n ? 'Numerator a:' : 'Integer X:' }}
              </span>
              <div v-if="dataset.active.numOrdinals.roots.length > 0" class="ord-chips">
                <span v-if="dataset.active.numOrdinals.sign < 0" class="ord-sign">−</span>
                <span
                  v-for="r in dataset.active.numOrdinals.roots"
                  :key="`on-${r}`"
                  class="ord-chip"
                  :class="{ 'ord-vanish': dataset.active.numOrdinals.vanishingInFk.includes(r) }"
                  :title="dataset.active.numOrdinals.vanishingInFk.includes(r)
                    ? `F${toSub(r)} ≡ 0 (mod F${toSub(dataset.fkMeta.k)}) because ${dataset.fkMeta.k} | ${r}`
                    : `Non-zero ordinal root F${toSub(r)} in mod F${toSub(dataset.fkMeta.k)}`"
                >
                  <i>F</i><sub>{{ r }}</sub>
                </span>
              </div>
              <code v-else class="ord-empty" v-html="formatMathHtml(dataset.active.numOrdinals.formatted)"></code>
            </div>

            <div v-if="dataset.active.phiCoeffOrdinals" class="ordinal-row">
              <span class="ord-lbl">φ-Coefficient <i>v</i>:</span>
              <div v-if="dataset.active.phiCoeffOrdinals.roots.length > 0" class="ord-chips">
                <span v-if="dataset.active.phiCoeffOrdinals.sign < 0" class="ord-sign">−</span>
                <span
                  v-for="r in dataset.active.phiCoeffOrdinals.roots"
                  :key="`ov-${r}`"
                  class="ord-chip"
                  :class="{ 'ord-vanish': dataset.active.phiCoeffOrdinals.vanishingInFk.includes(r) }"
                >
                  <i>F</i><sub>{{ r }}</sub>·φ
                </span>
              </div>
              <code v-else class="ord-empty" v-html="formatMathHtml(dataset.active.phiCoeffOrdinals.formatted)"></code>
            </div>

            <div v-if="dataset.active.denOrdinals" class="ordinal-row">
              <span class="ord-lbl">Denominator <i>b</i>:</span>
              <div v-if="dataset.active.denOrdinals.roots.length > 0" class="ord-chips">
                <span
                  v-for="r in dataset.active.denOrdinals.roots"
                  :key="`od-${r}`"
                  class="ord-chip ord-den"
                  :class="{ 'ord-vanish': dataset.active.denOrdinals.vanishingInFk.includes(r) }"
                >
                  <i>F</i><sub>{{ r }}</sub>
                </span>
              </div>
              <code v-else class="ord-empty" v-html="formatMathHtml(dataset.active.denOrdinals.formatted)"></code>
            </div>
          </div>

          <!-- Convergent Topology Note when in Convergent Mode -->
          <div v-if="dataset.active.limitComparison" class="topology-note">
            <strong>Archimedean vs. Non-Archimedean Limit ({{ dataset.active.limitComparison.targetName }}):</strong>
            In Base-φ, convergents approach <code v-html="formatMathHtml(dataset.active.limitComparison.phiLim.formatted)"></code> directly.
            In ℤ<sub>{{ dataset.pMeta.p }}</sub> / ℤ<sub><i>F</i><sub>{{ dataset.fkMeta.k }}</sub></sub>, because |φ|<sub><i>p</i></sub> = |φ̄|<sub><i>p</i></sub> = 1, the Möbius map <i>x</i> ↦ 1 + 1/<i>x</i> traces a periodic Pisano orbit rather than contracting onto the isolated Hensel root
            <span v-if="dataset.active.limitComparison.pLim.available">
              (Hensel root in ℤ<sub>{{ dataset.pMeta.p }}</sub>: <code>[{{ dataset.active.limitComparison.pLim.digits.slice(0, 6).join(', ') }}, …]</code>).
            </span>
            <span v-else>(inert in ℤ<sub>{{ dataset.pMeta.p }}</sub>).</span>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.adic-root {
  display: grid;
  grid-template-columns: 400px 1fr;
  gap: 20px;
  margin: 8px 0 24px;
  color: #c9d1d9;
  font-family: var(--vp-font-family-base, 'Inter', sans-serif);
}

@media (max-width: 1080px) {
  .adic-root {
    grid-template-columns: 1fr;
  }
}

.adic-panel {
  background: #0d1117;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 12px;
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.adic-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
}

.adic-title-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.adic-title {
  margin: 0 !important;
  font-size: 1.12rem !important;
  font-weight: 600;
  color: #f2cc60;
  border: none !important;
  padding: 0 !important;
}

.adic-subtitle {
  margin: 3px 0 0 !important;
  font-size: 0.74rem;
  color: #8b949e;
  line-height: 1.35;
}

.adic-badge {
  font-size: 0.68rem;
  font-weight: 700;
  font-family: var(--vp-font-family-mono, monospace);
  padding: 3px 8px;
  border-radius: 999px;
  white-space: nowrap;
}

.badge-perf {
  background: rgba(63, 185, 80, 0.16);
  color: #3fb950;
  border: 1px solid rgba(63, 185, 80, 0.4);
}

.lbl-with-help {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

/* Accessible ? Tooltip Badge */
.adic-help {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: help;
  outline: none;
}

.adic-q {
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

.adic-help:hover .adic-q,
.adic-help:focus .adic-q {
  color: #090d16;
  background: #f2cc60;
  border-color: #f2cc60;
}

.adic-tip {
  visibility: hidden;
  opacity: 0;
  pointer-events: none;
  position: absolute;
  z-index: 80;
  width: 285px;
  padding: 9px 11px;
  border-radius: 8px;
  background: #1c2128;
  color: #e6edf3;
  border: 1px solid rgba(242, 204, 96, 0.42);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.7);
  font-size: 0.73rem;
  font-weight: 400;
  line-height: 1.45;
  text-transform: none;
  letter-spacing: normal;
  text-align: left;
  white-space: normal;
  transition: opacity 0.14s ease, visibility 0.14s ease;
}

.tip-right .adic-tip {
  left: calc(100% + 8px);
  top: 50%;
  transform: translateY(-50%);
}

.tip-bottom .adic-tip {
  left: 0;
  top: calc(100% + 8px);
  width: 320px;
}

.tip-left .adic-tip {
  right: 0;
  top: calc(100% + 8px);
  width: 300px;
}

@media (max-width: 768px) {
  .tip-right .adic-tip,
  .tip-bottom .adic-tip,
  .tip-left .adic-tip {
    left: 0;
    right: auto;
    top: calc(100% + 6px);
    transform: none;
    width: 240px;
  }
}

.adic-help:hover .adic-tip,
.adic-help:focus .adic-tip {
  visibility: visible;
  opacity: 1;
}

.preset-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.preset-btn {
  background: #161b22;
  color: #c9d1d9;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 6px;
  padding: 5px 8px;
  font-size: 0.72rem;
  font-weight: 500;
  cursor: pointer;
  text-align: left;
  transition: border-color 0.15s, color 0.15s;
}

.preset-btn:hover {
  border-color: rgba(242, 204, 96, 0.6);
  color: #f2cc60;
}

.adic-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.adic-field label {
  font-size: 0.75rem;
  color: #8b949e;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
}

.adic-mono {
  font-family: var(--vp-font-family-mono, monospace);
  color: #c9d1d9;
  font-size: 0.72rem;
}

.adic-row-2 {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.adic-field select {
  background: #161b22;
  color: #c9d1d9;
  border: 1px solid rgba(255, 255, 255, 0.14);
  padding: 6px 9px;
  border-radius: 6px;
  font-size: 0.78rem;
}

.adic-field input[type='range'] {
  width: 100%;
  accent-color: #f2cc60;
  cursor: pointer;
}

.adic-scrubber-box,
.base-box {
  background: #141923;
  border: 1px solid rgba(255, 255, 255, 0.09);
  border-radius: 8px;
  padding: 10px 11px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.probe-pill {
  font-family: var(--vp-font-family-mono, monospace);
  font-size: 0.74rem;
  color: #f2cc60 !important;
  background: rgba(242, 204, 96, 0.12) !important;
  border: 1px solid rgba(242, 204, 96, 0.3);
  padding: 1px 7px;
  border-radius: 5px;
}

.adic-btn-row {
  display: grid;
  grid-template-columns: 1.4fr 0.6fr 0.6fr auto;
  gap: 6px;
}

.adic-btn {
  padding: 6px 10px;
  border-radius: 6px;
  font-size: 0.76rem;
  font-weight: 600;
  cursor: pointer;
  border: none;
}

.adic-btn-primary {
  background: linear-gradient(135deg, #f2cc60 0%, #d29922 100%);
  color: #090d16;
}

.adic-btn-secondary {
  background: rgba(88, 166, 255, 0.15);
  color: #58a6ff;
  border: 1px solid rgba(88, 166, 255, 0.35);
}

.adic-btn-ghost {
  background: rgba(255, 255, 255, 0.06);
  color: #c9d1d9;
  border: 1px solid rgba(255, 255, 255, 0.12);
}

.meta-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.mini-pill {
  font-size: 0.67rem;
  font-family: var(--vp-font-family-mono, monospace);
  padding: 2px 7px;
  border-radius: 999px;
  white-space: nowrap;
}

.pill-green {
  background: rgba(63, 185, 80, 0.15);
  color: #3fb950;
  border: 1px solid rgba(63, 185, 80, 0.35);
}

.pill-gold {
  background: rgba(242, 204, 96, 0.14);
  color: #f2cc60;
  border: 1px solid rgba(242, 204, 96, 0.38);
}

.pill-coral {
  background: rgba(255, 123, 114, 0.15);
  color: #ff7b72;
  border: 1px solid rgba(255, 123, 114, 0.4);
}

.pill-blue {
  background: rgba(88, 166, 255, 0.15);
  color: #58a6ff;
  border: 1px solid rgba(88, 166, 255, 0.36);
}

.pill-purple {
  background: rgba(210, 168, 255, 0.15);
  color: #d2a8ff;
  border: 1px solid rgba(210, 168, 255, 0.36);
}

.pill-muted {
  background: rgba(139, 148, 158, 0.14);
  color: #8b949e;
  border: 1px solid rgba(139, 148, 158, 0.28);
}

.adic-metrics {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.adic-metric-card {
  background: #161b22;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  padding: 7px 5px;
  text-align: center;
}

.adic-metric-val {
  font-family: var(--vp-font-family-mono, monospace);
  font-size: 0.84rem;
  font-weight: 700;
}

.adic-metric-lbl {
  font-size: 0.64rem;
  color: #8b949e;
  text-transform: uppercase;
  margin-top: 2px;
}

.c-blue { color: #58a6ff !important; }
.c-purple { color: #d2a8ff !important; }
.c-gold { color: #f2cc60 !important; }
.c-green { color: #3fb950 !important; }

.adic-viz-col {
  display: flex;
  flex-direction: column;
  gap: 18px;
  min-width: 0;
}

.viz-top-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.tab-group {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.tab-btn {
  background: #161b22;
  color: #8b949e;
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 7px;
  padding: 6px 12px;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
}

.tab-btn.active {
  color: #090d16;
  background: #f2cc60;
  border-color: #f2cc60;
}

.carpet-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px;
  font-size: 0.72rem;
  color: #8b949e;
  margin-bottom: 10px;
}

.leg-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.leg-swatch {
  width: 11px;
  height: 11px;
  border-radius: 3px;
  display: inline-block;
}

.carpet-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}

@media (max-width: 860px) {
  .carpet-grid {
    grid-template-columns: 1fr;
  }
}

.carpet-col {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.carpet-col-hdr {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.78rem;
  font-weight: 600;
  gap: 6px;
}

.adic-formula {
  font-family: var(--vp-font-family-mono, monospace);
  font-size: 0.69rem;
  color: #8b949e !important;
  background: rgba(255, 255, 255, 0.05) !important;
  padding: 1px 6px;
  border-radius: 4px;
}

.carpet-canvas {
  width: 100%;
  display: block;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  cursor: crosshair;
}

/* 2D Ratio Matrix */
.ratio-table {
  display: flex;
  flex-direction: column;
  gap: 2px;
  background: #0b0f17;
  padding: 8px;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  overflow-x: auto;
  scrollbar-gutter: stable;
  overscroll-behavior: contain;
}

.rt-row {
  display: grid;
  grid-template-columns: 28px repeat(16, minmax(22px, 1fr));
  gap: 2px;
  align-items: center;
}

.rt-corner,
.rt-hdr-cell {
  font-family: var(--vp-font-family-mono, monospace);
  font-size: 0.64rem;
  color: #6e7681;
  text-align: center;
}

.rt-cell {
  height: 22px;
  padding: 0;
  border-radius: 3px;
  font-family: var(--vp-font-family-mono, monospace);
  font-size: 0.63rem;
  color: #e6edf3;
  cursor: pointer;
}

.rt-cell:hover {
  outline: 1.5px solid #fff;
}

/* 4-Track Duality Panel */
.duality-panel {
  gap: 10px;
}

.duality-hdr {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 0.85rem;
}

.approx-lbl {
  font-family: var(--vp-font-family-mono, monospace);
  font-size: 0.74rem;
  color: #8b949e;
}

.track-card {
  background: #141923;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 8px;
  padding: 9px 12px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.track-hdr {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 0.76rem;
  font-weight: 600;
}

.track-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.digit-strip {
  display: flex;
  gap: 4px;
  overflow-x: auto;
  padding-bottom: 2px;
  scrollbar-gutter: stable;
  overscroll-behavior: contain;
}

.digit-chip {
  min-width: 34px;
  padding: 3px 5px;
  border-radius: 5px;
  background: #0d1117;
  border: 1px solid rgba(255, 255, 255, 0.1);
  display: flex;
  flex-direction: column;
  align-items: center;
  font-family: var(--vp-font-family-mono, monospace);
}

.digit-chip small {
  font-size: 0.58rem;
  color: #6e7681;
  line-height: 1.1;
}

.digit-chip strong {
  font-size: 0.76rem;
  color: #e6edf3;
  line-height: 1.25;
}

.digit-chip.is-zero {
  opacity: 0.52;
}

.digit-chip.in-cycle {
  background: rgba(88, 166, 255, 0.16);
  border-color: rgba(88, 166, 255, 0.65) !important;
}

.digit-chip.in-cycle-purple {
  background: rgba(210, 168, 255, 0.16);
  border-color: rgba(210, 168, 255, 0.65) !important;
}

.inert-notice {
  font-size: 0.74rem;
  color: #8b949e;
  font-style: italic;
  padding: 3px 0;
}

.phi-strip-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.phi-formatted {
  font-family: var(--vp-font-family-mono, monospace);
  font-size: 0.82rem;
  color: #f2cc60 !important;
  background: rgba(242, 204, 96, 0.1) !important;
  padding: 3px 9px;
  border-radius: 5px;
}

.phi-bits {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex-wrap: wrap;
  font-family: var(--vp-font-family-mono, monospace);
}

.phi-bit {
  width: 20px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  font-size: 0.74rem;
  background: #0d1117;
  color: #6e7681;
  border: 1px solid rgba(255, 255, 255, 0.08);
}

.phi-bit.bit-one {
  background: rgba(242, 204, 96, 0.22);
  color: #f2cc60;
  border-color: rgba(242, 204, 96, 0.55);
  font-weight: 700;
}

.phi-bit.bit-cycle {
  box-shadow: inset 0 -2px 0 #38bdf8;
}

.phi-radix {
  font-size: 1rem;
  font-weight: 800;
  color: #ff7b72;
  padding: 0 2px;
}

.ordinal-list {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.ordinal-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ord-lbl {
  font-size: 0.72rem;
  color: #8b949e;
  min-width: 105px;
}

.ord-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  align-items: center;
}

.ord-sign {
  font-family: monospace;
  font-weight: 700;
  color: #ff7b72;
}

.ord-chip {
  font-family: var(--vp-font-family-mono, monospace);
  font-size: 0.72rem;
  padding: 2px 7px;
  border-radius: 5px;
  background: rgba(63, 185, 80, 0.14);
  color: #3fb950;
  border: 1px solid rgba(63, 185, 80, 0.36);
}

.ord-chip.ord-den {
  background: rgba(210, 168, 255, 0.13);
  color: #d2a8ff;
  border-color: rgba(210, 168, 255, 0.35);
}

.ord-chip.ord-vanish {
  background: rgba(88, 166, 255, 0.12);
  color: #58a6ff;
  border-style: dashed;
  text-decoration: line-through;
}

.ord-empty {
  font-family: var(--vp-font-family-mono, monospace);
  font-size: 0.73rem;
  color: #8b949e;
}

.topology-note {
  margin-top: 4px;
  padding: 7px 10px;
  border-radius: 6px;
  background: rgba(88, 166, 255, 0.08);
  border: 1px solid rgba(88, 166, 255, 0.24);
  font-size: 0.73rem;
  color: #c9d1d9;
  line-height: 1.45;
}

.preset-btn-span {
  grid-column: 1 / -1;
  border-color: rgba(242, 204, 96, 0.35);
  background: rgba(242, 204, 96, 0.08);
}

.preset-btn-span:hover {
  border-color: #f2cc60;
  background: rgba(242, 204, 96, 0.16);
}

.zone-seg {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  background: #0b0f17;
  padding: 3px;
  border-radius: 7px;
  border: 1px solid rgba(255, 255, 255, 0.09);
}

.zone-seg-btn {
  appearance: none;
  border: 1px solid transparent;
  background: transparent;
  color: #8b949e;
  font-size: 0.71rem;
  font-weight: 600;
  padding: 5px 4px;
  border-radius: 5px;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
}

.zone-seg-btn:hover {
  color: #e6edf3;
  background: rgba(255, 255, 255, 0.05);
}

.zone-seg-btn.active {
  background: rgba(210, 168, 255, 0.18);
  color: #f0f6fc;
  border-color: rgba(210, 168, 255, 0.48);
}

.digit-chip.zone-z2 {
  border-color: rgba(56, 189, 248, 0.52);
  background: rgba(56, 189, 248, 0.08);
}

.digit-chip.zone-z3 {
  border-color: rgba(242, 204, 96, 0.58);
  background: rgba(242, 204, 96, 0.09);
}
</style>
