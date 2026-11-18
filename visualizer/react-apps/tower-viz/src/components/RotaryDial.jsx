import React, { useRef, useState, useCallback } from 'react';

/**
 * Solve for angle opposite side `a` in degrees via the Law of Cosines:
 *   cos(A) = (b^2 + c^2 - a^2) / (2 * b * c)
 */
export function getAngle(a, b, c) {
  const denom = 2 * b * c;
  if (denom <= 1e-9) return 0;
  const x = (Math.pow(b, 2) + Math.pow(c, 2) - Math.pow(a, 2)) / denom;
  const clamped = Math.max(-1, Math.min(1, x));
  return Math.acos(clamped) * (180 / Math.PI);
}

export function distance(p1, p2) {
  return Math.sqrt(
    Math.pow(p2[0] - p1[0], 2) +
    Math.pow(p2[1] - p1[1], 2)
  );
}

/**
 * Screen-coordinate quadrant around `center = [cx, cy]` (+X right, +Y down):
 *   quad 3: bottom-right (0° .. 90°)
 *   quad 4: bottom-left  (90° .. 180°)
 *   quad 2: top-left     (180° .. 270°)
 *   quad 1: top-right    (270° .. 360°)
 */
export function getQuadrant(point, center) {
  if (point[0] < center[0]) {
    if (point[1] < center[1]) return 2;
    else return 4;
  } else {
    if (point[1] < center[1]) return 1;
    else return 3;
  }
}

const LOCAL_ORIGIN = [0, 0];

/**
 * Endless 360° continuous rotary encoder dial.
 * Recomputes live `getBoundingClientRect()` center on every pointer frame in local
 * center-relative coordinates so layout shifts never misalign tangential angle calculations.
 */
export default function RotaryDial({
  value,
  min = -Infinity,
  max = Infinity,
  step = 1,
  size = 58,
  degreesPerStep = 12,
  accent = '#f2cc60',
  label,
  sublabel,
  displayValue,
  compact = false,
  onChange,
  onSpin,
  onFocusDial
}) {
  const dialRef = useRef(null);
  const [isSpinning, setIsSpinning] = useState(false);
  const [rotorDeg, setRotorDeg] = useState(() => ((Number(value) || 0) * degreesPerStep) % 360);
  const [editing, setEditing] = useState(false);
  const [draftStr, setDraftStr] = useState('');

  const spinStateRef = useRef({
    active: false,
    pointerId: null,
    quad: undefined,
    lastAngle: 0,
    lastRelPoint: [0, 0],
    clockwiseHistory: [],
    degree: ((Number(value) || 0) * degreesPerStep) % 360,
    stepCarryDeg: 0,
    liveValue: value
  });

  spinStateRef.current.liveValue = value;

  const clampValue = useCallback(
    (v) => {
      const snapped = Math.round(v / step) * step;
      return Math.max(min, Math.min(max, snapped));
    },
    [min, max, step]
  );

  const handlePointerDown = useCallback(
    (e) => {
      if (editing) return;
      if (e.button !== undefined && e.button !== 0) return;
      const el = dialRef.current;
      if (!el) return;

      e.preventDefault();
      e.stopPropagation();
      if (onFocusDial) onFocusDial();

      const rect = el.getBoundingClientRect();
      const radius = Math.max(10, rect.width / 2);
      const liveCenter = [rect.left + rect.width / 2, rect.top + rect.height / 2];
      const relZero = [radius, 0];
      const relPoint = [e.clientX - liveCenter[0], e.clientY - liveCenter[1]];

      const quad = getQuadrant(relPoint, LOCAL_ORIGIN);
      const a = distance(relZero, relPoint);
      const b = radius;
      const c = distance(relPoint, LOCAL_ORIGIN);
      const rawA = getAngle(a, b, c);
      const angle = quad === 1 || quad === 2 ? 360 - rawA : rawA;

      const st = spinStateRef.current;
      st.active = true;
      st.pointerId = e.pointerId;
      st.quad = quad;
      st.lastAngle = angle;
      st.lastRelPoint = relPoint;
      st.clockwiseHistory = [];
      st.stepCarryDeg = 0;

      try {
        el.setPointerCapture(e.pointerId);
      } catch (_) {}
      setIsSpinning(true);
    },
    [editing, onFocusDial]
  );

  const handlePointerMove = useCallback(
    (e) => {
      const st = spinStateRef.current;
      if (!st.active || e.pointerId !== st.pointerId) return;
      const el = dialRef.current;
      if (!el) return;

      // Read live bounding rect on EVERY move so DOM layout shifts never leave `center` stale
      const rect = el.getBoundingClientRect();
      const radius = Math.max(10, rect.width / 2);
      const liveCenter = [rect.left + rect.width / 2, rect.top + rect.height / 2];
      const relZero = [radius, 0];
      const relPoint = [e.clientX - liveCenter[0], e.clientY - liveCenter[1]];

      const c0 = distance(relPoint, LOCAL_ORIGIN);
      if (c0 < 5) return;

      const lq = st.quad;
      const quad = getQuadrant(relPoint, LOCAL_ORIGIN);

      const a0 = distance(relZero, relPoint);
      const rawA0 = getAngle(a0, radius, c0);
      const angle = quad === 1 || quad === 2 ? 360 - rawA0 : rawA0;

      const angleDiff = angle - st.lastAngle;
      if (Math.abs(angleDiff) < 0.02) return;

      let clockwise = angleDiff > 0 ? 1 : -1;

      // Quadrant transition & zero-line crossing filter (1 <-> 3 across +X ray)
      if (quad !== lq) {
        if ((lq === 1 && quad === 3) || (lq === 3 && quad === 1)) {
          const r = st.clockwiseHistory
            .slice(0, 5)
            .reduce((acc, i) => acc + i, 0);
          if (r < 0) clockwise = -1;
          else if (r > 0) clockwise = 1;
          else if (st.clockwiseHistory.length > 0) clockwise = st.clockwiseHistory[0];
          else clockwise = lq === 1 && quad === 3 ? 1 : -1;
        }
      }

      st.clockwiseHistory.unshift(clockwise);
      if (st.clockwiseHistory.length > 16) {
        st.clockwiseHistory.length = 16;
      }

      const stepSideA = distance(st.lastRelPoint, relPoint);
      const stepSideB = distance(st.lastRelPoint, LOCAL_ORIGIN);
      const stepSideC = c0;
      const delta = getAngle(stepSideA, stepSideB, stepSideC) * clockwise;

      const prevRelPoint = st.lastRelPoint;
      st.quad = quad;
      st.lastAngle = angle;
      st.lastRelPoint = relPoint;

      if (!Number.isFinite(delta) || delta === 0) return;

      st.degree += delta;
      setRotorDeg(st.degree);

      const multiplier = e.shiftKey ? 10 : 1;
      const effectiveDegPerStep = e.altKey ? degreesPerStep * 2.2 : degreesPerStep;
      st.stepCarryDeg += delta;

      const wholeSteps = Math.trunc(st.stepCarryDeg / effectiveDegPerStep);
      if (wholeSteps !== 0) {
        st.stepCarryDeg -= wholeSteps * effectiveDegPerStep;
        const nextVal = clampValue(st.liveValue + wholeSteps * step * multiplier);
        if (nextVal !== st.liveValue) {
          st.liveValue = nextVal;
          if (onChange) onChange(nextVal);
        }
      }

      if (onSpin) {
        onSpin({
          degree: st.degree,
          clockwise,
          lastPoint: prevRelPoint,
          dxcenter: stepSideC,
          delta
        });
      }
    },
    [clampValue, degreesPerStep, onChange, onSpin, step]
  );

  const finishSpin = useCallback((e) => {
    const st = spinStateRef.current;
    if (!st.active) return;
    st.active = false;
    setIsSpinning(false);
    const el = dialRef.current;
    if (el && e && e.pointerId !== undefined) {
      try {
        if (el.hasPointerCapture(e.pointerId)) {
          el.releasePointerCapture(e.pointerId);
        }
      } catch (_) {}
    }
  }, []);

  const stepBy = useCallback(
    (deltaSteps) => {
      const nextVal = clampValue(value + deltaSteps * step);
      spinStateRef.current.degree += deltaSteps * degreesPerStep;
      setRotorDeg(spinStateRef.current.degree);
      if (nextVal !== value && onChange) onChange(nextVal);
    },
    [clampValue, degreesPerStep, onChange, step, value]
  );

  const handleKeyDown = useCallback(
    (e) => {
      if (editing) return;
      const mult = e.shiftKey ? 10 : 1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        e.preventDefault();
        stepBy(1 * mult);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault();
        stepBy(-1 * mult);
      } else if (e.key === 'PageUp') {
        e.preventDefault();
        stepBy(10 * mult);
      } else if (e.key === 'PageDown') {
        e.preventDefault();
        stepBy(-10 * mult);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        setDraftStr(String(value));
        setEditing(true);
      }
    },
    [editing, stepBy, value]
  );

  const handleWheel = useCallback(
    (e) => {
      if (editing) return;
      if (Math.abs(e.deltaY) < 1 && Math.abs(e.deltaX) < 1) return;
      e.preventDefault();
      const dir = (e.deltaY || e.deltaX) < 0 ? 1 : -1;
      const mult = e.shiftKey ? 10 : 1;
      stepBy(dir * mult);
    },
    [editing, stepBy]
  );

  const commitDraft = useCallback(() => {
    setEditing(false);
    const parsed = Number(draftStr.trim());
    if (Number.isFinite(parsed)) {
      const nextVal = clampValue(parsed);
      if (nextVal !== value && onChange) onChange(nextVal);
    }
  }, [clampValue, draftStr, onChange, value]);

  // Full 360° endless encoder tick ring
  const tickCount = compact ? 16 : 24;
  const ticks = [];
  const normDeg = (((rotorDeg % 360) + 360) % 360);
  for (let i = 0; i < tickCount; i++) {
    const tDeg = (i / tickCount) * 360;
    const tRad = ((tDeg - 90) * Math.PI) / 180;
    const major = i % 4 === 0;
    const inner = major ? 41.5 : 43.2;
    const outer = major ? 47.8 : 46.5;
    const x1 = 50 + inner * Math.cos(tRad);
    const y1 = 50 + inner * Math.sin(tRad);
    const x2 = 50 + outer * Math.cos(tRad);
    const y2 = 50 + outer * Math.sin(tRad);
    const angularDist = Math.abs((((tDeg - normDeg + 540) % 360) - 180));
    const activeTick = angularDist < (360 / tickCount) * 0.85;
    ticks.push({ x1, y1, x2, y2, major, activeTick });
  }

  return (
    <div
      className={`rotary-dial-wrap ${compact ? 'is-compact' : ''} ${isSpinning ? 'is-spinning' : ''}`}
      style={{ '--dial-accent': accent }}
    >
      {label && <div className="rotary-dial-label">{label}</div>}

      <div
        ref={dialRef}
        className="rotary-dial-surface"
        style={{ width: `${size}px`, height: `${size}px` }}
        role="spinbutton"
        tabIndex={0}
        aria-label={typeof label === 'string' ? label : 'Rotary dial'}
        aria-valuenow={value}
        title="Spin continuously in either direction · Shift+spin = 10× · Double-click number to type"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishSpin}
        onPointerCancel={finishSpin}
        onKeyDown={handleKeyDown}
        onWheel={handleWheel}
        onDoubleClick={(e) => {
          e.stopPropagation();
          setDraftStr(String(value));
          setEditing(true);
        }}
      >
        <svg viewBox="0 0 100 100" className="rotary-dial-svg" aria-hidden="true">
          <circle
            cx="50"
            cy="50"
            r="39"
            fill="none"
            stroke="rgba(139, 148, 158, 0.16)"
            strokeWidth="1.4"
          />

          {ticks.map((tk, idx) => (
            <line
              key={idx}
              x1={tk.x1}
              y1={tk.y1}
              x2={tk.x2}
              y2={tk.y2}
              stroke={tk.activeTick ? accent : tk.major ? 'rgba(201, 209, 217, 0.34)' : 'rgba(139, 148, 158, 0.2)'}
              strokeWidth={tk.activeTick ? '2.2' : tk.major ? '1.4' : '1.0'}
              strokeLinecap="round"
            />
          ))}

          <circle
            cx="50"
            cy="50"
            r="34"
            fill="rgba(13, 18, 28, 0.96)"
            stroke={isSpinning ? accent : 'rgba(240, 246, 252, 0.18)'}
            strokeWidth={isSpinning ? '2' : '1.2'}
          />

          {/* Continuous 360° rotor indicator */}
          <g transform={`rotate(${rotorDeg.toFixed(2)} 50 50)`}>
            <line
              x1="50"
              y1="26"
              x2="50"
              y2="17"
              stroke={accent}
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <circle cx="50" cy="24.5" r="2" fill={accent} />
          </g>
        </svg>

        {editing ? (
          <input
            type="text"
            className="rotary-dial-inline-input"
            value={draftStr}
            autoFocus
            onChange={(e) => setDraftStr(e.target.value)}
            onBlur={commitDraft}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') commitDraft();
              if (e.key === 'Escape') setEditing(false);
            }}
          />
        ) : (
          <div className="rotary-dial-center-readout">
            {displayValue !== undefined ? displayValue : value}
          </div>
        )}
      </div>

      {sublabel && <div className="rotary-dial-sublabel">{sublabel}</div>}
    </div>
  );
}
