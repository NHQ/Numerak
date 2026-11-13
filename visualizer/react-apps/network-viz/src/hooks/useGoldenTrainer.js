import { useState, useRef, useCallback, useEffect } from 'react';
import { GoldenDorf } from '../../../../../engine/GoldenDorf.js';
import { CalculusParser } from '../../../../../engine/CalculusParser.js';
import { GoldenLinear } from '../../../../../deep_learning/GoldenLinear.js';
import { MixedDomainAnalyzer } from '../../../../../deep_learning/MixedDomainAnalyzer.js';

const SUB_DIGITS = '₀₁₂₃₄₅₆₇₈₉';

function toSub(val) {
  return String(val).replace(/[0-9+-]/g, ch => {
    if (ch === '+') return '₊';
    if (ch === '-') return '₋';
    return SUB_DIGITS[Number(ch)] ?? ch;
  });
}

function formatDorf(dorf) {
  if (!dorf) return '∅ (0)';
  const roots = dorf.getRoots().slice().sort((a, b) => b - a);
  if (roots.length === 0) return '∅ (0)';
  const signPrefix = dorf.sign < 0 ? '−(' : '';
  const signSuffix = dorf.sign < 0 ? ')' : '';
  return `${signPrefix}${roots.map(r => `F${toSub(r)}`).join(' + ')}${signSuffix}`;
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

export function useGoldenTrainer() {
  const [targetType, setTargetType] = useState('sine');
  const [resolution, setResolution] = useState(32);
  const [amplitude, setAmplitude] = useState(144);
  const [carrierRoot, setCarrierRoot] = useState(6); // F_6 = 8
  const [lrVal, setLrVal] = useState(4);             // F_4 = 3 (multi-epoch trajectory by default; F_2 = 1 for 1-shot)
  const [useBias, setUseBias] = useState(true);
  const [divisionMode, setDivisionMode] = useState('lucas');
  const [adicBaseIdx, setAdicBaseIdx] = useState(7); // F_7 = 13
  const [selectedSegment, setSelectedSegment] = useState(16);

  const [epoch, setEpoch] = useState(0);
  const [lossRoots, setLossRoots] = useState(0);
  const [maxAbsError, setMaxAbsError] = useState(0);
  const [isTraining, setIsTraining] = useState(false);
  const [isConverged, setIsConverged] = useState(false);

  const [targetCurve, setTargetCurve] = useState([]);
  const [outputCurve, setOutputCurve] = useState([]);
  const [quotientCurve, setQuotientCurve] = useState([]);
  const [spectralData, setSpectralData] = useState({});
  const [biasSpectralData, setBiasSpectralData] = useState({});
  const [segmentInspector, setSegmentInspector] = useState(null);

  const networkRef = useRef(null);
  const targetDorfsRef = useRef([]);
  const inputXRef = useRef(null);
  const lrRef = useRef(null);
  const timerRef = useRef(null);

  const fibValue = useCallback((k) => {
    let a = 0n, b = 1n;
    for (let i = 1; i < k; i++) {
      const c = a + b;
      a = b;
      b = c;
    }
    return k <= 0 ? 0n : b;
  }, []);

  const syncMetrics = useCallback((net, targets, inputX, segIdx, adicK) => {
    if (!net || !targets || targets.length === 0) return;

    const currentOutputs = net.forward(inputX);
    const currentAnalog = MixedDomainAnalyzer.goldenToAnalog(currentOutputs, 1);
    setOutputCurve(currentAnalog);

    // Quotient-only curve (Phi_i * X without Bias B_i) to visualize sub-carrier remainder contribution
    const xVal = Number(inputX.getBigIntValue());
    const qCurve = net.weights.map(w => Number(w.getBigIntValue()) * xVal);
    setQuotientCurve(qCurve);

    // Compute exact residual loss roots and max integer error across all segments
    let totalRoots = 0;
    let maxErr = 0;
    const losses = [];
    for (let i = 0; i < targets.length; i++) {
      const L_i = targets[i].sub(currentOutputs[i]);
      losses.push(L_i);
      totalRoots += L_i.getRoots().length;
      const errAbs = Math.abs(Number(L_i.getBigIntValue()));
      if (errAbs > maxErr) maxErr = errAbs;
    }
    setLossRoots(totalRoots);
    setMaxAbsError(maxErr);

    const spec = MixedDomainAnalyzer.extractSpectralDensity(net.weights);
    setSpectralData(spec);

    const biasSpec = MixedDomainAnalyzer.extractSpectralDensity(net.biases);
    setBiasSpectralData(biasSpec);

    const safeIdx = Math.min(Math.max(0, segIdx), targets.length - 1);
    const tDorf = targets[safeIdx];
    const yDorf = currentOutputs[safeIdx];
    const wDorf = net.weights[safeIdx];
    const bDorf = net.biases[safeIdx];
    const lDorf = losses[safeIdx];

    const yBig = yDorf ? yDorf.getBigIntValue() : 0n;
    const tBig = tDorf ? tDorf.getBigIntValue() : 0n;
    const wBig = wDorf ? wDorf.getBigIntValue() : 0n;
    const bBig = bDorf ? bDorf.getBigIntValue() : 0n;
    const lBig = lDorf ? lDorf.getBigIntValue() : 0n;
    const baseFib = fibValue(adicK);
    const adicInfo = computeGAdicDigits(yBig, baseFib, 6);

    setSegmentInspector({
      index: safeIdx,
      carrierStr: formatDorf(inputX),
      carrierVal: Number(inputX.getBigIntValue()),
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
      adicBaseIdx: adicK,
      adicBaseVal: Number(baseFib),
      adicDigits: adicInfo.digits,
      adicValuation: adicInfo.valuation
    });
  }, [fibValue]);

  const initialize = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setIsTraining(false);
    setIsConverged(false);

    const floats = [];
    for (let i = 0; i < resolution; i++) {
      const normX = i / (resolution - 1);
      if (targetType === 'sine') {
        floats.push(Math.sin(normX * Math.PI * 2));
      } else if (targetType === 'parabola') {
        const shifted = (normX - 0.5) * 2;
        floats.push(shifted * shifted);
      } else if (targetType === 'step') {
        floats.push(normX < 0.5 ? -0.5 : 0.8);
      } else if (targetType === 'harmonic') {
        floats.push(0.7 * Math.sin(normX * Math.PI * 2) + 0.35 * Math.cos(normX * Math.PI * 6));
      }
    }

    const targets = MixedDomainAnalyzer.analogToGolden(floats, amplitude);
    targetDorfsRef.current = targets;
    setTargetCurve(MixedDomainAnalyzer.goldenToAnalog(targets, 1));

    const net = new GoldenLinear(resolution, 2, useBias, divisionMode);
    networkRef.current = net;

    const inputX = new GoldenDorf([CalculusParser.parseMatrix(carrierRoot.toString())]);
    inputXRef.current = inputX;

    const lr = new GoldenDorf([CalculusParser.parseMatrix(lrVal.toString())]);
    lrRef.current = lr;

    const clampedSeg = Math.min(selectedSegment, resolution - 1);
    if (clampedSeg !== selectedSegment) {
      setSelectedSegment(clampedSeg);
    }

    setEpoch(0);
    syncMetrics(net, targets, inputX, clampedSeg, adicBaseIdx);
  }, [resolution, targetType, amplitude, carrierRoot, lrVal, useBias, divisionMode, selectedSegment, adicBaseIdx, syncMetrics]);

  // Keep lrRef updated if lrVal changes mid-session
  useEffect(() => {
    lrRef.current = new GoldenDorf([CalculusParser.parseMatrix(lrVal.toString())]);
  }, [lrVal]);

  // Refresh segment inspector if selectedSegment or adicBaseIdx changes without resetting training
  useEffect(() => {
    if (networkRef.current && targetDorfsRef.current.length > 0 && inputXRef.current) {
      syncMetrics(networkRef.current, targetDorfsRef.current, inputXRef.current, selectedSegment, adicBaseIdx);
    }
  }, [selectedSegment, adicBaseIdx, syncMetrics]);

  // Re-initialize preview automatically when structural parameters change
  useEffect(() => {
    initialize();
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [targetType, resolution, amplitude, carrierRoot, useBias, divisionMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const stepSingleEpoch = useCallback(() => {
    const net = networkRef.current;
    const targets = targetDorfsRef.current;
    const inputX = inputXRef.current;
    const lr = lrRef.current;
    if (!net || !targets.length || !inputX) return false;

    net.forward(inputX);
    const { anyChanges, totalLossRoots } = net.backward(targets, lr);
    setEpoch(e => e + 1);
    syncMetrics(net, targets, inputX, selectedSegment, adicBaseIdx);

    if (!anyChanges || totalLossRoots === 0) {
      setIsConverged(true);
      setIsTraining(false);
      return false;
    }
    return true;
  }, [selectedSegment, adicBaseIdx, syncMetrics]);

  const runEpochLoop = useCallback((currentEpoch) => {
    const keepGoing = stepSingleEpoch();
    if (!keepGoing || currentEpoch >= 60) {
      setIsTraining(false);
      if (!keepGoing) setIsConverged(true);
      return;
    }
    timerRef.current = setTimeout(() => runEpochLoop(currentEpoch + 1), 120);
  }, [stepSingleEpoch]);

  const startTraining = () => {
    if (isTraining) {
      if (timerRef.current) clearTimeout(timerRef.current);
      setIsTraining(false);
      return;
    }
    if (isConverged) {
      initialize();
      setTimeout(() => {
        setIsTraining(true);
        runEpochLoop(0);
      }, 40);
      return;
    }
    setIsTraining(true);
    runEpochLoop(epoch);
  };

  return {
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
    resetNetwork: initialize
  };
}
