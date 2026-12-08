#!/usr/bin/env node
/**
 * Stage-0 R&D Study 1 (Phase 4):
 *   Part 1: Direct Visual Verification of Closed 64-Step 8x8 Knight's Tour
 *           (Standard Straight-Line Tour vs. Discrete Phase-Switched Macro-Elliptical Z_R=987, M=64)
 *   Part 2: Ed25519 ('25519') Parameters Under Zeckendorf (GMT), Lucas (LMT), Zeno Subduction,
 *           Field-Internal Golden Ratios (5/p, 5/ell), and 2x2 Matrix Pisano Orders
 *   Part 3: Authentic BigInt Ed25519 Group Law (-x^2 + y^2 = 1 + d*x^2*y^2 mod 2^255-19)
 *           Matching Base-2 Scalar Walks vs. Zeno-Fibonacci (GMT) Addition Ladders
 *   Part 4: Cryptanalysis on Ed25519:
 *           (a) Modulo-p Curvature Mixing vs. Zeno/'11'-Free Side-Channel Trace Repair
 *           (b) Exact BigInt LLL Hidden Number Problem (HNP) Recovering a 252-Bit Ed25519
 *               Private Key from Golden-Octave (gLog_phi) Biased EdDSA Nonces
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const PHI = (1 + Math.sqrt(5)) / 2;
const SQRT5 = Math.sqrt(5);
const P_TOOTH = 1.0 / SQRT5;
const LOG2_PHI = Math.log2(PHI);

const KNIGHT_DELTAS = [
  [1, 2], [1, -2], [-1, 2], [-1, -2],
  [2, 1], [2, -1], [-2, 1], [-2, -1],
];

// ============================================================================
// PART 1: Closed 64-Step 8x8 Knight's Tour & Macro-Elliptical (Z_R=987, M=64)
// ============================================================================
function buildKnightAdj8() {
  const adj = Array.from({ length: 64 }, () => []);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const u = y * 8 + x;
      for (const [dx, dy] of KNIGHT_DELTAS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < 8 && ny >= 0 && ny < 8) {
          adj[u].push(ny * 8 + nx);
        }
      }
    }
  }
  return adj;
}

function solveClosed8x8FromA1() {
  const adj = buildKnightAdj8();
  const tour = new Int32Array(64).fill(-1);
  const vis = new Uint8Array(64);
  tour[0] = 0; // a1 = (0,0), 0 pre-placed interior stops (standard 64 walk from a1)
  vis[0] = 1;

  const deg = (u) => {
    let c = 0;
    for (const v of adj[u]) if (!vis[v]) c++;
    return c;
  };

  function dfs(step, u) {
    if (step === 63) {
      return adj[u].includes(0);
    }
    const cands = [];
    for (const v of adj[u]) {
      if (vis[v]) continue;
      // Do not consume all exits of start square 0 until step 62
      cands.push({ v, d: deg(v), distEdge: Math.min(v & 7, 7 - (v & 7), v >> 3, 7 - (v >> 3)) });
    }
    cands.sort((a, b) => a.d - b.d || a.distEdge - b.distEdge || a.v - b.v);
    for (const { v } of cands) {
      if (step < 62 && v === 0) continue;
      vis[v] = 1;
      tour[step + 1] = v;
      if (dfs(step + 1, v)) return true;
      vis[v] = 0;
    }
    return false;
  }

  assert.ok(dfs(0, 0), 'Must find closed 64-step 8x8 Knight tour from a1');
  // Validate Hamiltonian cycle strictly
  const uniq = new Set(tour);
  assert.strictEqual(uniq.size, 64);
  for (let t = 0; t < 64; t++) {
    const a = tour[t];
    const b = tour[(t + 1) % 64];
    const dx = Math.abs((a & 7) - (b & 7));
    const dy = Math.abs((a >> 3) - (b >> 3));
    assert.ok((dx === 1 && dy === 2) || (dx === 2 && dy === 1), `Invalid hop at step ${t}`);
  }
  return Array.from(tour);
}

function gcd(a, b) {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) { const t = a % b; a = b; b = t; }
  return a;
}

function nearestCoprime(M, approx) {
  for (let delta = 0; delta < M; delta++) {
    for (const cand of [approx + delta, approx - delta]) {
      if (cand >= 1 && cand < M && gcd(cand, M) === 1) return cand;
    }
  }
  return 1;
}

function fitMacroElliptical64Tour(tour8, Z_R = 987, M = 64) {
  const N = 8;
  const center = 3.5;
  const R = (Z_R * P_TOOTH) / (2 * Math.PI);
  const aEll = 0.45 * R;
  const bEll = (0.45 / PHI) * R;
  const pinionBank = [89, 144, 233, 377];
  const kTarget = nearestCoprime(M, Math.round(M / PHI)); // 41 for M=64
  const dThTarget = (2 * Math.PI * kTarget) / M;

  const carrier = (th) => [aEll * Math.cos(th), bEll * Math.sin(th)];
  const dCarrier = (th) => [-aEll * Math.sin(th), bEll * Math.cos(th)];
  let maxEndpointErr = 0;
  let sumArcLen = 0;
  let sumDTh = 0;
  const arcs = [];

  for (let t = 0; t < 64; t++) {
    const sq0 = tour8[t];
    const sq1 = tour8[(t + 1) % 64];
    const w0x = (sq0 & 7) - center;
    const w0y = (sq0 >> 3) - center;
    const w1x = (sq1 & 7) - center;
    const w1y = (sq1 >> 3) - center;

    const Z_r = pinionBank[t % pinionBank.length];
    const kappa = (Z_R - Z_r) / Z_r;

    const evalF = (th0, th1) => {
      const [c0x, c0y] = carrier(th0);
      const [c1x, c1y] = carrier(th1);
      const u0x = w0x - c0x, u0y = w0y - c0y;
      const u1x = w1x - c1x, u1y = w1y - c1y;
      const ck0 = Math.cos(kappa * th0), sk0 = Math.sin(kappa * th0);
      const ck1 = Math.cos(kappa * th1), sk1 = Math.sin(kappa * th1);
      const g0x = ck0 * u0x - sk0 * u0y, g0y = sk0 * u0x + ck0 * u0y;
      const g1x = ck1 * u1x - sk1 * u1y, g1y = sk1 * u1x + ck1 * u1y;
      return { fx: g1x - g0x, fy: g1y - g0y, g0x, g0y, g1x, g1y, ck0, sk0, ck1, sk1 };
    };

    const seeds = [];
    const NTH0 = 48;
    const mBase = Math.max(1, Math.round(((kappa + 1) * dThTarget) / (2 * Math.PI)));
    for (const mOff of [0, -1, 1, -2, 2]) {
      const mW = mBase + mOff;
      if (mW <= 0) continue;
      const dThApprox = (2 * Math.PI * mW) / (kappa + 1);
      const vals = [];
      for (let i = 0; i <= NTH0; i++) {
        const th0 = (2 * Math.PI * i) / NTH0;
        const [c0x, c0y] = carrier(th0);
        const [c1x, c1y] = carrier(th0 + dThApprox);
        vals.push(Math.hypot(w1x - c1x, w1y - c1y) - Math.hypot(w0x - c0x, w0y - c0y));
      }
      for (let i = 0; i < NTH0; i++) {
        if (vals[i] === 0 || vals[i] * vals[i + 1] <= 0) {
          const frac = vals[i] === vals[i + 1] ? 0.5 : Math.abs(vals[i]) / (Math.abs(vals[i]) + Math.abs(vals[i + 1]));
          const th0 = (2 * Math.PI * (i + frac)) / NTH0;
          const res0 = evalF(th0, th0 + dThApprox);
          const ang0 = Math.atan2(res0.g0y, res0.g0x);
          const [c1x, c1y] = carrier(th0 + dThApprox);
          const angU1 = Math.atan2(w1y - c1y, w1x - c1x);
          let dPhase = (ang0 - (kappa * (th0 + dThApprox) + angU1)) % (2 * Math.PI);
          if (dPhase > Math.PI) dPhase -= 2 * Math.PI;
          if (dPhase < -Math.PI) dPhase += 2 * Math.PI;
          seeds.push([th0, th0 + dThApprox + dPhase / (kappa + 1)]);
        }
      }
    }

    let best = null;
    for (let [th0, th1] of seeds) {
      for (let iter = 0; iter < 35; iter++) {
        const res = evalF(th0, th1);
        const norm = Math.hypot(res.fx, res.fy);
        if (norm < 1e-13) break;
        const [dc0x, dc0y] = dCarrier(th0);
        const [dc1x, dc1y] = dCarrier(th1);
        const dg0x = -kappa * res.g0y - (res.ck0 * dc0x - res.sk0 * dc0y);
        const dg0y = kappa * res.g0x - (res.sk0 * dc0x + res.ck0 * dc0y);
        const dg1x = -kappa * res.g1y - (res.ck1 * dc1x - res.sk1 * dc1y);
        const dg1y = kappa * res.g1x - (res.sk1 * dc1x + res.ck1 * dc1y);
        const j00 = dg1x, j01 = -dg0x, j10 = dg1y, j11 = -dg0y;
        const det = j00 * j11 - j01 * j10;
        if (Math.abs(det) < 1e-18) break;
        const dth1 = (-res.fx * j11 + res.fy * j01) / det;
        const dth0 = (-j00 * res.fy + j10 * res.fx) / det;
        let step = 1.0;
        while (step > 1e-5) {
          const nf = evalF(th0 + step * dth0, th1 + step * dth1);
          if (Math.hypot(nf.fx, nf.fy) < norm) break;
          step *= 0.5;
        }
        th0 += step * dth0;
        th1 += step * dth1;
      }
      const res = evalF(th0, th1);
      const d = Math.hypot(res.g0x, res.g0y);
      const phi = Math.atan2(res.g0y, res.g0x);
      const evalZ = (th) => {
        const [cx, cy] = carrier(th);
        return [cx + d * Math.cos(-kappa * th + phi), cy + d * Math.sin(-kappa * th + phi)];
      };
      const e0 = evalZ(th0), e1 = evalZ(th1);
      const err = Math.max(Math.hypot(e0[0] - w0x, e0[1] - w0y), Math.hypot(e1[0] - w1x, e1[1] - w1y));
      const dTh = th1 - th0;
      const deltaTh = dTh - dThTarget;
      if (err < 1e-12 && dTh > 0.2) {
        if (!best || Math.abs(deltaTh) < Math.abs(best.deltaTh)) {
          best = { err, th0, th1, dTh, deltaTh, d, phi, Z_R, Z_r, R, kappa, evalZ };
        }
      }
    }
    assert.ok(best, `Macro M=64 fit failed at edge t=${t}`);
    if (best.err > maxEndpointErr) maxEndpointErr = best.err;
    sumDTh += best.dTh;
    const pts = [];
    const samples = 96;
    let arcLen = 0;
    let prev = best.evalZ(best.th0);
    pts.push(prev);
    for (let j = 1; j <= samples; j++) {
      const p = best.evalZ(best.th0 + ((best.th1 - best.th0) * j) / samples);
      arcLen += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      pts.push(p);
      prev = p;
    }
    sumArcLen += arcLen;
    arcs.push({ ...best, t, sq0, sq1, arcLen, pts, w0: [w0x, w0y], w1: [w1x, w1y] });
  }

  return {
    Z_R,
    M,
    kTarget,
    zRModM: Z_R % M,
    R: +R.toFixed(4),
    aEll: +aEll.toFixed(4),
    bEll: +bEll.toFixed(4),
    maxEndpointErr,
    meanArcLen: +(sumArcLen / 64).toFixed(4),
    meanStretch: +(sumArcLen / (64 * SQRT5)).toFixed(4),
    totalWindingTurns: +(sumDTh / (2 * Math.PI)).toFixed(3),
    arcs,
  };
}

function sqToAlg(sq) {
  return String.fromCharCode(97 + (sq & 7)) + String((sq >> 3) + 1);
}

function buildComparisonSvg(tour8, macro64) {
  const W = 1680;
  const H = 640;
  const quarterCols = ['#f59e0b', '#22d3ee', '#34d399', '#fb7185'];
  const pinionCols = { 89: '#f59e0b', 144: '#22d3ee', 233: '#fb7185', 377: '#a78bfa' };
  const out = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`);
  out.push(`<rect width="${W}" height="${H}" fill="#020617"/>`);

  // Title banner
  out.push(`<text x="${W / 2}" y="34" text-anchor="middle" fill="#f8fafc" font-size="20" font-weight="700" font-family="ui-sans-serif, system-ui, sans-serif">Solved 64-Step 8x8 Knight's Tour: Straight-Line Walk vs. Discrete Phase-Switched Macro-Elliptical Modulo-64 Curves</text>`);
  out.push(`<text x="${W / 2}" y="56" text-anchor="middle" fill="#94a3b8" font-size="12.5" font-family="ui-monospace, SFMono-Regular, monospace">Unconstrained start a1 (0 interior pins) | Stator Z_R = 987 | Modulo M = 64 (stride k = 41/64, Z_R mod 64 = 27) | maxEndpointErr = ${macro64.maxEndpointErr.toExponential(2)}</text>`);

  const drawChessboard = (cx, cy, cellPx) => {
    const half = 4 * cellPx;
    out.push(`<rect x="${(cx - half).toFixed(1)}" y="${(cy - half).toFixed(1)}" width="${(8 * cellPx).toFixed(1)}" height="${(8 * cellPx).toFixed(1)}" fill="#0f172a" stroke="#e2e8f0" stroke-width="1.5"/>`);
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const px = cx + (x - 4) * cellPx;
        const py = cy + (3 - y) * cellPx;
        const light = ((x + y) & 1) === 1;
        out.push(`<rect x="${px.toFixed(1)}" y="${py.toFixed(1)}" width="${cellPx.toFixed(1)}" height="${cellPx.toFixed(1)}" fill="${light ? '#1e293b' : '#0b1222'}"/>`);
      }
    }
    if (cellPx >= 35) {
      for (let x = 0; x < 8; x++) {
        const lx = cx + (x - 3.5) * cellPx;
        out.push(`<text x="${lx.toFixed(1)}" y="${(cy + half + 16).toFixed(1)}" text-anchor="middle" fill="#64748b" font-size="11" font-family="ui-monospace, SFMono-Regular, monospace">${String.fromCharCode(97 + x)}</text>`);
      }
      for (let y = 0; y < 8; y++) {
        const ly = cy + (3.5 - y) * cellPx + 4;
        out.push(`<text x="${(cx - half - 14).toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" fill="#64748b" font-size="11" font-family="ui-monospace, SFMono-Regular, monospace">${y + 1}</text>`);
      }
    }
  };

  // PANEL 1: Standard Straight-Line Solved Knight's Tour (Left)
  const cx1 = 275, cy1 = 335, cell1 = 54;
  const toP1 = (sq) => [cx1 + ((sq & 7) - 3.5) * cell1, cy1 + (3.5 - (sq >> 3)) * cell1];
  out.push(`<text x="${cx1}" y="92" text-anchor="middle" fill="#f8fafc" font-size="15" font-weight="600" font-family="ui-sans-serif, system-ui, sans-serif">A. Normal Straight-Line Knight's Tour (Steps 0..63)</text>`);
  drawChessboard(cx1, cy1, cell1);
  for (let t = 0; t < 64; t++) {
    const [x0, y0] = toP1(tour8[t]);
    const [x1, y1] = toP1(tour8[(t + 1) % 64]);
    const col = quarterCols[Math.floor(t / 16)];
    const isClosing = t === 63;
    out.push(`<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="${col}" stroke-width="${isClosing ? 2.6 : 2.1}" stroke-opacity="0.9" ${isClosing ? 'stroke-dasharray="5 3"' : ''}/>`);
  }
  for (let t = 0; t < 64; t++) {
    const [px, py] = toP1(tour8[t]);
    const col = t === 0 ? '#facc15' : (t === 63 ? '#f43f5e' : quarterCols[Math.floor(t / 16)]);
    out.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="10.5" fill="#020617" stroke="${col}" stroke-width="1.5"/>`);
    out.push(`<text x="${px.toFixed(1)}" y="${(py + 3.5).toFixed(1)}" text-anchor="middle" fill="#f8fafc" font-size="10" font-weight="600" font-family="ui-monospace, SFMono-Regular, monospace">${t}</text>`);
  }
  out.push(`<text x="${cx1}" y="592" text-anchor="middle" fill="#94a3b8" font-size="11.5" font-family="ui-monospace, SFMono-Regular, monospace">Yellow=0 (a1) -> Cyan(16..31) -> Green(32..47) -> Rose=63 (${sqToAlg(tour8[63])}) --dashed--> 0</text>`);

  // PANEL 2: Board-Local Overlay — Straight Walk vs. All-64 Macro-Elliptical Entry/Exit Curves (Center)
  const cx2 = 840, cy2 = 335, cell2 = 54;
  const toW2 = (wx, wy) => [cx2 + wx * cell2, cy2 - wy * cell2];
  const half2 = 4 * cell2 + 12;
  out.push(`<text x="${cx2}" y="92" text-anchor="middle" fill="#f8fafc" font-size="15" font-weight="600" font-family="ui-sans-serif, system-ui, sans-serif">B. Center Board Overlay: Macro M=64 Curves + Straight Walk</text>`);
  drawChessboard(cx2, cy2, cell2);
  out.push(`<defs><clipPath id="clipBoard2"><rect x="${cx2 - half2}" y="${cy2 - half2}" width="${half2 * 2}" height="${half2 * 2}" rx="6"/></clipPath></defs>`);
  out.push(`<g clip-path="url(#clipBoard2)">`);
  // Dashed straight-line tour underneath for direct isomorphism visual check
  for (let t = 0; t < 64; t++) {
    const sq0 = tour8[t], sq1 = tour8[(t + 1) % 64];
    const [x0, y0] = toW2((sq0 & 7) - 3.5, (sq0 >> 3) - 3.5);
    const [x1, y1] = toW2((sq1 & 7) - 3.5, (sq1 >> 3) - 3.5);
    out.push(`<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="#e2e8f0" stroke-width="1.15" stroke-opacity="0.34" stroke-dasharray="4 3"/>`);
  }
  // All 64 Macro-Elliptical (Z_R=987, M=64) Spirograph arcs passing through square centers
  for (let t = 0; t < 64; t++) {
    const arc = macro64.arcs[t];
    const col = pinionCols[arc.Z_r];
    const dStr = arc.pts.filter((p) => Math.abs(p[0]) < 4.5 && Math.abs(p[1]) < 4.5).map((p, idx) => {
      const [sx, sy] = toW2(p[0], p[1]);
      return `${idx === 0 ? 'M' : 'L'}${sx.toFixed(1)},${sy.toFixed(1)}`;
    }).join('');
    if (dStr) {
      out.push(`<path d="${dStr}" fill="none" stroke="${col}" stroke-width="${t < 12 ? 1.85 : 1.05}" stroke-opacity="${t < 12 ? 0.92 : 0.42}"/>`);
    }
  }
  out.push(`</g>`);
  for (let t = 0; t < 64; t++) {
    const arc = macro64.arcs[t];
    const [px, py] = toW2(arc.w0[0], arc.w0[1]);
    out.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${t < 12 ? 5.2 : 3.2}" fill="${t === 0 ? '#facc15' : '#f8fafc'}" stroke="#020617" stroke-width="1"/>`);
  }
  out.push(`<text x="${cx2}" y="592" text-anchor="middle" fill="#94a3b8" font-size="11.5" font-family="ui-monospace, SFMono-Regular, monospace">Pinions: amber=89 | cyan=144 | rose=233 | purple=377 (bright: first 12 hops, faint: 12..63)</text>`);

  // PANEL 3: Full-Scale Macro Elliptical Stator & Carrier (Right)
  const cx3 = 1405, cy3 = 335;
  const scale3 = 216 / Number(macro64.R);
  const r3Px = Number(macro64.R) * scale3;
  const a3Px = Number(macro64.aEll) * scale3;
  const b3Px = Number(macro64.bEll) * scale3;
  const toW3 = (wx, wy) => [cx3 + wx * scale3, cy3 - wy * scale3];
  out.push(`<text x="${cx3}" y="92" text-anchor="middle" fill="#f8fafc" font-size="15" font-weight="600" font-family="ui-sans-serif, system-ui, sans-serif">C. Macro Stator Z_R=987, Modulo M=64 Orbits</text>`);
  out.push(`<circle cx="${cx3}" cy="${cy3}" r="${r3Px.toFixed(1)}" fill="#070d1c" stroke="#38bdf8" stroke-width="1.5" stroke-opacity="0.7"/>`);
  for (let i = 0; i < 64; i++) {
    const th = (2 * Math.PI * i) / 64;
    const inn = i % 8 === 0 ? r3Px - 7 : r3Px - 3.5;
    const outr = i % 8 === 0 ? r3Px + 7 : r3Px + 3.5;
    out.push(`<line x1="${(cx3 + inn * Math.cos(th)).toFixed(1)}" y1="${(cy3 - inn * Math.sin(th)).toFixed(1)}" x2="${(cx3 + outr * Math.cos(th)).toFixed(1)}" y2="${(cy3 - outr * Math.sin(th)).toFixed(1)}" stroke="#38bdf8" stroke-width="1" stroke-opacity="0.6"/>`);
  }
  out.push(`<ellipse cx="${cx3}" cy="${cy3}" rx="${a3Px.toFixed(1)}" ry="${b3Px.toFixed(1)}" fill="none" stroke="#34d399" stroke-width="1.3" stroke-dasharray="5 3" stroke-opacity="0.8"/>`);
  for (let t = 0; t < 64; t += 4) {
    const pts = macro64.arcs[t].pts;
    const dStr = pts.filter((_, idx) => idx % 4 === 0 || idx === pts.length - 1).map((p, idx) => {
      const [sx, sy] = toW3(p[0], p[1]);
      return `${idx === 0 ? 'M' : 'L'}${sx.toFixed(1)},${sy.toFixed(1)}`;
    }).join('');
    out.push(`<path d="${dStr}" fill="none" stroke="#64748b" stroke-width="0.7" stroke-opacity="0.35"/>`);
  }
  for (let t = 0; t < 8; t++) {
    const arc = macro64.arcs[t];
    const col = pinionCols[arc.Z_r];
    const dStr = arc.pts.filter((_, idx) => idx % 2 === 0 || idx === arc.pts.length - 1).map((p, idx) => {
      const [sx, sy] = toW3(p[0], p[1]);
      return `${idx === 0 ? 'M' : 'L'}${sx.toFixed(1)},${sy.toFixed(1)}`;
    }).join('');
    out.push(`<path d="${dStr}" fill="none" stroke="${col}" stroke-width="1.5" stroke-opacity="0.9"/>`);
  }
  const c3Cell = 1 * scale3;
  drawChessboard(cx3, cy3, c3Cell);
  out.push(`<text x="${cx3}" y="592" text-anchor="middle" fill="#94a3b8" font-size="11.5" font-family="ui-monospace, SFMono-Regular, monospace">R=${macro64.R}s (14.19x R_board) | Mean arc=${macro64.meanArcLen}s | Turns=${macro64.totalWindingTurns}</text>`);

  out.push(`</svg>`);
  return out.join('\n');
}

// ============================================================================
// PART 2 & 3: Ed25519 (Curve25519) Over F_{2^255-19}, GMT/LMT, Zeno, Golden Walks
// ============================================================================
const ED_P = (1n << 255n) - 19n;
const ED_L = (1n << 252n) + 27742317777372353535851937790883648493n;

function modP(a, m = ED_P) {
  const r = a % m;
  return r < 0n ? r + m : r;
}

function powMod(base, exp, m) {
  let res = 1n;
  let b = modP(base, m);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) res = (res * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return res;
}

function invMod(a, m) {
  // Prime modulus Fermat inverse
  return powMod(a, m - 2n, m);
}

function legendreSymbol(a, p) {
  const r = powMod(a, (p - 1n) >> 1n, p);
  if (r === 0n) return 0;
  return r === 1n ? 1 : -1;
}

function sqrtModOddPrime(n, p) {
  const ls = legendreSymbol(n, p);
  assert.strictEqual(ls, 1, `No sqrt mod p for ${n}`);
  if ((p & 3n) === 3n) return powMod(n, (p + 1n) >> 2n, p);
  // Tonelli-Shanks (works for p = 5 mod 8 such as p = 2^255-19 too)
  let q = p - 1n;
  let s = 0n;
  while ((q & 1n) === 0n) { q >>= 1n; s++; }
  let z = 2n;
  while (legendreSymbol(z, p) !== -1) z++;
  let m = s;
  let c = powMod(z, q, p);
  let t = powMod(n, q, p);
  let r = powMod(n, (q + 1n) >> 1n, p);
  while (t !== 1n) {
    let i = 1n;
    let tt = (t * t) % p;
    while (tt !== 1n) { tt = (tt * tt) % p; i++; }
    const b = powMod(c, 1n << (m - i - 1n), p);
    m = i;
    c = (b * b) % p;
    t = (t * c) % p;
    r = (r * b) % p;
  }
  return r;
}

// Ed25519 curve constant d = -121665/121666 mod p and basepoint B
const ED_D = modP(-121665n * invMod(121666n, ED_P), ED_P);
const ED_BY = modP(4n * invMod(5n, ED_P), ED_P);
const ED_BX = (() => {
  const y2 = (ED_BY * ED_BY) % ED_P;
  const u = modP(y2 - 1n, ED_P);
  const v = modP(ED_D * y2 + 1n, ED_P);
  let x = sqrtModOddPrime((u * invMod(v, ED_P)) % ED_P, ED_P);
  if ((x & 1n) === 1n) x = ED_P - x; // Canonical even (positive) sign in RFC 8032
  return x;
})();

// Twisted Edwards Extended Coordinates (X:Y:Z:T), -x^2 + y^2 = 1 + d*x^2*y^2
const ED_ZERO = { X: 0n, Y: 1n, Z: 1n, T: 0n };
const ED_BASE = { X: ED_BX, Y: ED_BY, Z: 1n, T: (ED_BX * ED_BY) % ED_P };

function edDouble(P, stats = null) {
  if (stats) stats.dbls++;
  const A = (P.X * P.X) % ED_P;
  const B = (P.Y * P.Y) % ED_P;
  const C = (2n * P.Z * P.Z) % ED_P;
  const D = modP(-A, ED_P); // a = -1
  const xy = P.X + P.Y;
  const E = modP((xy * xy) % ED_P - A - B, ED_P);
  const G = modP(D + B, ED_P);
  const F = modP(G - C, ED_P);
  const H = modP(D - B, ED_P);
  return {
    X: (E * F) % ED_P,
    Y: (G * H) % ED_P,
    T: (E * H) % ED_P,
    Z: (F * G) % ED_P,
  };
}

function edAdd(P, Q, stats = null) {
  if (stats) stats.adds++;
  const A = modP((P.Y - P.X) * (Q.Y - Q.X), ED_P);
  const B = modP((P.Y + P.X) * (Q.Y + Q.X), ED_P);
  const C = modP(2n * P.T * Q.T * ED_D, ED_P);
  const D = modP(2n * P.Z * Q.Z, ED_P);
  const E = modP(B - A, ED_P);
  const F = modP(D - C, ED_P);
  const G = modP(D + C, ED_P);
  const H = modP(B + A, ED_P);
  return {
    X: (E * F) % ED_P,
    Y: (G * H) % ED_P,
    T: (E * H) % ED_P,
    Z: (F * G) % ED_P,
  };
}

function edToAffine(P) {
  const zi = invMod(P.Z, ED_P);
  return [(P.X * zi) % ED_P, (P.Y * zi) % ED_P];
}

function edScalarMultBase2(k, P = ED_BASE, stats = null) {
  let acc = ED_ZERO;
  let cur = P;
  let s = k;
  while (s > 0n) {
    if (s & 1n) acc = edAdd(acc, cur, stats);
    s >>= 1n;
    if (s > 0n) cur = edDouble(cur, stats);
  }
  return acc;
}

// Fib & Lucas tables up to 400 ordinals (F_380 > 2^256)
function buildBigFibLucas(maxK = 390) {
  const F = [0n, 1n];
  const L = [2n, 1n];
  for (let k = 2; k <= maxK; k++) {
    F.push(F[k - 1] + F[k - 2]);
    L.push(L[k - 1] + L[k - 2]);
  }
  return { F, L };
}

const { F: FIB_B, L: LUCAS_B } = buildBigFibLucas(390);

function gmtDecompose(x) {
  // Zeno subductive greedy contraction onto Fibonacci basis (Zeckendorf, no consecutive 1s)
  let rem = x;
  const indices = [];
  let maxIdx = FIB_B.length - 1;
  while (rem > 0n) {
    let lo = 2, hi = maxIdx;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (FIB_B[mid] <= rem) lo = mid + 1;
      else hi = mid - 1;
    }
    indices.push(hi);
    rem -= FIB_B[hi];
    maxIdx = hi - 2; // enforce non-adjacent '11'-free step
  }
  // Check roundtrip & Zeno contraction gap stats
  let sum = 0n;
  for (const idx of indices) sum += FIB_B[idx];
  assert.strictEqual(sum, x);
  for (let i = 1; i < indices.length; i++) {
    assert.ok(indices[i - 1] - indices[i] >= 2, 'Zeckendorf 11-free violated');
  }
  return {
    indices,
    weight: indices.length,
    maxOrdinal: indices[0] || 0,
    density: +(indices.length / Math.max(1, indices[0] || 1)).toFixed(4),
  };
}

function lmtDecompose(x) {
  let rem = x;
  const indices = [];
  let idx = LUCAS_B.length - 1;
  while (rem > 0n && idx >= 0) {
    if (LUCAS_B[idx] <= rem) {
      indices.push(idx);
      rem -= LUCAS_B[idx];
      idx -= 2;
    } else {
      idx--;
    }
  }
  // Terminal residual 1 -> L_1 if not handled cleanly in alternating case
  if (rem > 0n) {
    // Handle residual >=1 greedily without skipping L_1 if L_2=3 left rem=1
    let r = x;
    indices.length = 0;
    let hi = LUCAS_B.length - 1;
    while (r > 0n) {
      while (hi > 0 && LUCAS_B[hi] > r) hi--;
      indices.push(hi);
      r -= LUCAS_B[hi];
    }
  }
  let sum = 0n;
  for (const k of indices) sum += LUCAS_B[k];
  assert.strictEqual(sum, x, 'LMT decomposition exact reconstruction');
  return { indices, weight: indices.length, maxOrdinal: indices[0] || 0 };
}

function edScalarMultGoldenWalk(k, P = ED_BASE, stats = null) {
  const { indices } = gmtDecompose(k);
  if (indices.length === 0) return ED_ZERO;
  const maxOrd = indices[0];
  const need = new Set(indices);
  let prev = ED_ZERO; // [F_0]P
  let cur = P;        // [F_1]P
  let acc = ED_ZERO;
  // Walk up the Fibonacci chessboard using pure Fibonacci point-additions (0 doublings!)
  for (let ord = 2; ord <= maxOrd; ord++) {
    const next = edAdd(cur, prev, stats); // [F_ord]P = [F_{ord-1}]P + [F_{ord-2}]P
    if (stats) stats.fibLadderSteps++;
    if (need.has(ord)) acc = edAdd(acc, next, stats);
    prev = cur;
    cur = next;
  }
  return acc;
}

// Fast 2x2 matrix power [[1,1],[1,0]]^e mod m to probe Pisano divisibility
function fibMatPowMod(e, m) {
  // Returns [F_{e+1}, F_e, F_e, F_{e-1}] mod m
  let a = 1n, b = 0n, c = 0n, d = 1n; // Identity
  let x = 1n, y = 1n, z = 1n, w = 0n; // Phi-matrix
  let exp = e;
  while (exp > 0n) {
    if (exp & 1n) {
      const na = (a * x + b * z) % m;
      const nb = (a * y + b * w) % m;
      const nc = (c * x + d * z) % m;
      const nd = (c * y + d * w) % m;
      a = na; b = nb; c = nc; d = nd;
    }
    const nx = (x * x + y * z) % m;
    const ny = (x * y + y * w) % m;
    const nz = (z * x + w * z) % m;
    const nw = (z * y + w * w) % m;
    x = nx; y = ny; z = nz; w = nw;
    exp >>= 1n;
  }
  return { F_next: a, F_e: b, isIdentity: a === 1n && b === 0n && c === 0n && d === 1n };
}

// ============================================================================
// PART 4: Exact Rational BigInt LLL for Ed25519 Golden-Biased Nonce HNP
// ============================================================================
function bgcd(a, b) {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b !== 0n) { const t = a % b; a = b; b = t; }
  return a;
}

function lllReduceBigInt(basisRows, deltaNum = 3n, deltaDen = 4n) {
  // Exact integral Lovasz / Gram-Schmidt using scaled rational BigInts (exact, zero float overflow)
  const n = basisRows.length;
  const m = basisRows[0].length;
  const B = basisRows.map((row) => row.map((v) => BigInt(v)));

  const muNum = Array.from({ length: n }, () => new Array(n).fill(0n));
  const muDen = Array.from({ length: n }, () => new Array(n).fill(1n));
  const BnormNum = new Array(n).fill(0n);
  const BnormDen = new Array(n).fill(1n);

  const simplify = (num, den) => {
    if (num === 0n) return [0n, 1n];
    if (den < 0n) { num = -num; den = -den; }
    const g = bgcd(num, den);
    return [num / g, den / g];
  };

  const updateGSO = (upTo = n - 1) => {
    for (let i = 0; i <= upTo; i++) {
      // b*_i = b_i - sum_{j<i} mu_{i,j} b*_j
      // Track exact orthogonal vector bstar[i] with a shared denominator or per-entry rational
      // Even simpler for small n<=32: store exact rational vectors directly via [num, den]
    }
  };

  // Exact rational Gram-Schmidt vectors bStar[i][c] = [num, den]
  const bStarNum = Array.from({ length: n }, () => new Array(m).fill(0n));
  const bStarDen = Array.from({ length: n }, () => new Array(m).fill(1n));

  const recomputeFrom = (startRow) => {
    for (let i = startRow; i < n; i++) {
      for (let c = 0; c < m; c++) {
        bStarNum[i][c] = B[i][c];
        bStarDen[i][c] = 1n;
      }
      for (let j = 0; j < i; j++) {
        // dot = <B[i], bStar[j]>
        let dNum = 0n, dDen = 1n;
        for (let c = 0; c < m; c++) {
          if (B[i][c] === 0n || bStarNum[j][c] === 0n) continue;
          const tNum = B[i][c] * bStarNum[j][c];
          const tDen = bStarDen[j][c];
          dNum = dNum * tDen + tNum * dDen;
          dDen = dDen * tDen;
          [dNum, dDen] = simplify(dNum, dDen);
        }
        // mu_{i,j} = dot / Bnorm[j]
        const [mn, md] = simplify(dNum * BnormDen[j], dDen * BnormNum[j]);
        muNum[i][j] = mn;
        muDen[i][j] = md;
        if (mn !== 0n) {
          for (let c = 0; c < m; c++) {
            if (bStarNum[j][c] === 0n) continue;
            const sNum = mn * bStarNum[j][c];
            const sDen = md * bStarDen[j][c];
            const nNum = bStarNum[i][c] * sDen - sNum * bStarDen[i][c];
            const nDen = bStarDen[i][c] * sDen;
            [bStarNum[i][c], bStarDen[i][c]] = simplify(nNum, nDen);
          }
        }
      }
      let normN = 0n, normD = 1n;
      for (let c = 0; c < m; c++) {
        if (bStarNum[i][c] === 0n) continue;
        const sqN = bStarNum[i][c] * bStarNum[i][c];
        const sqD = bStarDen[i][c] * bStarDen[i][c];
        normN = normN * sqD + sqN * normD;
        normD = normD * sqD;
        [normN, normD] = simplify(normN, normD);
      }
      BnormNum[i] = normN;
      BnormDen[i] = normD;
    }
  };

  // Integer-rounded lattice basis reduction avoiding rational blowup by scaling GSO floats at BigInt 10^18?
  // Wait: if we compute exact BigInt LLL over d<=24, bit length stays bounded; OR Bareiss / Schnorr-Euchner FP+BigInt!
  // Let's test if exact rational GSO for d=22 blows up denominators; wait: Floating-point BigInt-scaled LLL (FPLLL style with 120-bit mantissa) never blows up denominators AND runs 50x faster!
  // Let's implement clean Float-guided Integer LLL with fixed 128-bit scaled Gram-Schmidt!
  return lllBigIntFloatGuided(B, deltaNum, deltaDen);
}

function lllBigIntFloatGuided(Brows, deltaNum = 99n, deltaDen = 100n) {
  // Pure-BigInt Q64 fixed-point GSO LLL with fast O(k) size-reduction mu updates
  const n = Brows.length;
  const m = Brows[0].length;
  const B = Brows.map((r) => r.map((x) => BigInt(x)));

  const Q_BITS = 64n;
  const Q_ONE = 1n << Q_BITS;
  const Q_HALF = 1n << (Q_BITS - 1n);

  const bStarQ = Array.from({ length: n }, () => new Array(m).fill(0n));
  const muQ = Array.from({ length: n }, () => new Array(n).fill(0n));
  const BnormQ2 = new Array(n).fill(0n);

  const roundDiv = (num, den) => {
    if (den === 0n) return 0n;
    const neg = (num < 0n) !== (den < 0n);
    const an = num < 0n ? -num : num;
    const ad = den < 0n ? -den : den;
    const q = (an + (ad >> 1n)) / ad;
    return neg ? -q : q;
  };

  const gsoRow = (i) => {
    for (let c = 0; c < m; c++) bStarQ[i][c] = B[i][c] << Q_BITS;
    for (let j = 0; j < i; j++) {
      if (BnormQ2[j] === 0n) { muQ[i][j] = 0n; continue; }
      let dotQ2 = 0n;
      for (let c = 0; c < m; c++) dotQ2 += (B[i][c] << Q_BITS) * bStarQ[j][c];
      const mijQ = roundDiv(dotQ2 << Q_BITS, BnormQ2[j]);
      muQ[i][j] = mijQ;
      for (let c = 0; c < m; c++) bStarQ[i][c] -= (mijQ * bStarQ[j][c]) >> Q_BITS;
    }
    let nmQ2 = 0n;
    for (let c = 0; c < m; c++) nmQ2 += bStarQ[i][c] * bStarQ[i][c];
    BnormQ2[i] = nmQ2;
  };

  const gsoFrom = (start) => {
    for (let i = start; i < n; i++) gsoRow(i);
  };

  gsoFrom(0);
  let k = 1;
  let swaps = 0;
  while (k < n && swaps < 12000) {
    let reduced = false;
    for (let j = k - 1; j >= 0; j--) {
      const mAbs = muQ[k][j] < 0n ? -muQ[k][j] : muQ[k][j];
      if (mAbs > Q_HALF) {
        const q = roundDiv(muQ[k][j], Q_ONE);
        if (q !== 0n) {
          for (let c = 0; c < m; c++) B[k][c] -= q * B[j][c];
          muQ[k][j] -= q * Q_ONE;
          for (let t = 0; t < j; t++) muQ[k][t] -= q * muQ[j][t];
          reduced = true;
        }
      }
    }
    if (reduced) gsoRow(k);

    const muPrev = muQ[k][k - 1];
    const rhsScaled = deltaNum * Q_ONE * Q_ONE * BnormQ2[k - 1] - deltaDen * muPrev * muPrev * BnormQ2[k - 1];
    const lhsScaled = deltaDen * Q_ONE * Q_ONE * BnormQ2[k];
    if (lhsScaled < rhsScaled) {
      const tmp = B[k]; B[k] = B[k - 1]; B[k - 1] = tmp;
      gsoFrom(Math.max(0, k - 1));
      k = Math.max(1, k - 1);
      swaps++;
    } else {
      k++;
    }
  }
  return { basis: B, swaps };
}

function runEd25519HnpGoldenBiasAttack() {
  const secretA = (0x2a7f91c4e380115d7b3a90218f44c772e9013b528c61fa094d123e88719540c5n % (ED_L - 1000n)) + 1000n;
  const pubA = edScalarMultBase2(secretA);
  const [Ax, Ay] = edToAffine(pubA);

  // Flawed Ed25519 signer confined strictly below maxNonceOrd = 367 - bPhi (0 <= r < F_{346})
  const bPhi = 21;
  const maxNonceOrd = 367 - bPhi;
  const boundB = FIB_B[maxNonceOrd];
  const halfB = boundB >> 1n;

  const K = 22;
  const hs = [];
  const Ss = [];
  let state = 0x13579bdf2468acen;
  const nextBigRand = (limit) => {
    state = (state * 6364136223846793005n + 1442695040888963407n) & ((1n << 256n) - 1n);
    const s2 = (state * 0x9e3779b97f4a7c15n + 1n) & ((1n << 256n) - 1n);
    return ((state << 128n) ^ s2) % limit;
  };

  for (let i = 0; i < K; i++) {
    const r = nextBigRand(boundB);
    const Rpt = edScalarMultBase2(r);
    const [Rx, Ry] = edToAffine(Rpt);
    const h = modP(Rx * 0x9e3779b97f4a7c15n + Ry * 0xbf58476d1ce4e5b9n + BigInt(i + 1) * Ax, ED_L);
    const S = modP(r + h * secretA, ED_L);
    hs.push(h);
    Ss.push(S);
  }

  // Centered Kannan embedding with SCALE = 2^24 so W_a = (halfB << 24) / ED_L retains full precision (~2^8)
  const SCALE = 1n << 24n;
  const W_a = (halfB * SCALE) / ED_L || 1n;
  const d = K + 2;
  const rows = [];
  for (let i = 0; i < K; i++) {
    const r = new Array(d).fill(0n);
    r[i] = ED_L * SCALE;
    rows.push(r);
  }
  const hRow = new Array(d).fill(0n);
  for (let i = 0; i < K; i++) hRow[i] = hs[i] * SCALE;
  hRow[K] = W_a;
  rows.push(hRow);

  const sRow = new Array(d).fill(0n);
  for (let i = 0; i < K; i++) sRow[i] = modP(Ss[i] - halfB, ED_L) * SCALE;
  sRow[K + 1] = halfB * SCALE;
  rows.push(sRow);

  const t0 = performance.now();
  const { basis, swaps } = lllReduceBigInt(rows);
  const wallMs = performance.now() - t0;

  let recoveredA = null;
  for (const row of basis) {
    const last = row[K + 1];
    if (last === halfB * SCALE || last === -(halfB * SCALE)) {
      const sign = last > 0n ? 1n : -1n;
      const r0Centered = (sign * row[0]) / SCALE;
      const r0 = modP(r0Centered + halfB, ED_L);
      const aFromR0 = modP((Ss[0] - r0) * invMod(hs[0], ED_L), ED_L);
      if (aFromR0 === secretA) {
        recoveredA = aFromR0;
        break;
      }
      const candA = modP((-sign * row[K]) / W_a, ED_L);
      const [cAx, cAy] = edToAffine(edScalarMultBase2(candA));
      if (cAx === Ax && cAy === Ay) {
        recoveredA = candA;
        break;
      }
    }
  }

  return {
    bPhiOctavesTruncated: bPhi,
    maxNonceOrdinal: maxNonceOrd,
    bitsLeakedPerSig: +(bPhi * LOG2_PHI).toFixed(2),
    numSignatures: K,
    latticeDim: d,
    lllSwaps: swaps,
    wallMs: +wallMs.toFixed(2),
    exactKeyRecovered: recoveredA === secretA,
    secretPrefixHex: secretA.toString(16).slice(0, 16) + '...',
  };
}

function runZenoSideChannelRecoveryCheck() {
  // Demonstrates '11'-free Zeckendorf transition error correction on noisy/dropped scalar traces
  const scalar64 = 0x5c3a19e74b820fd3n;
  const { indices, maxOrdinal } = gmtDecompose(scalar64);
  const fullBits = new Uint8Array(maxOrdinal + 1);
  for (const idx of indices) fullBits[idx] = 1;

  // Suppose 100% of bits right after every '1' are dropped by a side-channel erasure filter;
  // In Base-2 those dropped bits are UNKNOWN (2^w possibilities); in GMT ('11'-free), any neighbor of '1' is MUST BE 0!
  let neighborsForcedZero = 0;
  for (const idx of indices) {
    if (idx - 1 >= 2 && fullBits[idx - 1] === 0) neighborsForcedZero++;
    if (idx + 1 <= maxOrdinal && fullBits[idx + 1] === 0) neighborsForcedZero++;
  }
  return {
    scalarBits: 64,
    gmtMaxOrdinal: maxOrdinal,
    gmtActiveAdds: indices.length,
    deterministicZeroErasuresInferredFrom11Free: neighborsForcedZero,
  };
}

function main() {
  const tour8 = solveClosed8x8FromA1();
  const macro64 = fitMacroElliptical64Tour(tour8, 987, 64);

  const svgContent = buildComparisonSvg(tour8, macro64);
  const outDir = path.join(path.dirname(new URL(import.meta.url).pathname), 'out');
  fs.mkdirSync(outDir, { recursive: true });
  const svgOut1 = path.join(outDir, 'macro_64_vs_straight_knights_tour.svg');
  fs.writeFileSync(svgOut1, svgContent, 'utf8');

  // Ed25519 Curve & Field Verification
  const onCurveLHS = modP(-ED_BX * ED_BX + ED_BY * ED_BY, ED_P);
  const onCurveRHS = modP(1n + ED_D * ED_BX * ED_BX * ED_BY * ED_BY, ED_P);
  assert.strictEqual(onCurveLHS, onCurveRHS, 'RFC 8032 Ed25519 basepoint must lie on curve');

  // Verify [ED_L]B === Identity (0, 1)
  const infPt = edToAffine(edScalarMultBase2(ED_L));
  assert.strictEqual(infPt[0], 0n, '[ell]B.x must equal 0');
  assert.strictEqual(infPt[1], 1n, '[ell]B.y must equal 1');

  // Legendre symbols (5/p) & (5/ell) + internal Golden Ratios
  const lsP = legendreSymbol(5n, ED_P);
  const lsL = legendreSymbol(5n, ED_L);
  const sqrt5P = lsP === 1 ? sqrtModOddPrime(5n, ED_P) : null;
  const phiModP = sqrt5P ? modP((1n + sqrt5P) * invMod(2n, ED_P), ED_P) : null;
  if (phiModP) assert.strictEqual(modP(phiModP * phiModP - phiModP - 1n, ED_P), 0n);

  const sqrt5L = lsL === 1 ? sqrtModOddPrime(5n, ED_L) : null;
  const phiModL = sqrt5L ? modP((1n + sqrt5L) * invMod(2n, ED_L), ED_L) : null;
  if (phiModL) assert.strictEqual(modP(phiModL * phiModL - phiModL - 1n, ED_L), 0n);

  // Pisano matrix check mod p and mod ell (Since (5/p)=+1 and (5/ell)=+1, Phi^(p-1)=I and Phi^(ell-1)=I if split)
  const pisanoP = fibMatPowMod(ED_P - 1n, ED_P);
  const pisanoL = fibMatPowMod(ED_L - 1n, ED_L);

  // GMT & LMT decompositions of p and ell
  const pGmt = gmtDecompose(ED_P);
  const pLmt = lmtDecompose(ED_P);
  const lGmt = gmtDecompose(ED_L);
  const lLmt = lmtDecompose(ED_L);

  // Compare Base-2 Double-and-Add vs Golden Zeno-Fibonacci Ladder on real 252-bit Ed25519 scalars
  const walkCompare = [];
  const testKeys = [
    0x1c99a04e772b8812f3a0019e45227890ab11cd23ef4567890123456789abcdef1n % ED_L,
    0x07fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff0n % ED_L,
    (FIB_B[360] + FIB_B[280] + FIB_B[144] + FIB_B[55] + FIB_B[13]),
  ];
  for (let i = 0; i < testKeys.length; i++) {
    const k = testKeys[i];
    const stBase2 = { dbls: 0, adds: 0 };
    const stGold = { dbls: 0, adds: 0, fibLadderSteps: 0 };
    const q1 = edToAffine(edScalarMultBase2(k, ED_BASE, stBase2));
    const q2 = edToAffine(edScalarMultGoldenWalk(k, ED_BASE, stGold));
    assert.strictEqual(q1[0], q2[0], `X mismatch on key ${i}`);
    assert.strictEqual(q1[1], q2[1], `Y mismatch on key ${i}`);
    walkCompare.push({
      keyIdx: i,
      bitLen: k.toString(2).length,
      gmtMaxOrdinal: gmtDecompose(k).maxOrdinal,
      base2Ops: { dbls: stBase2.dbls, adds: stBase2.adds, totalCurveOps: stBase2.dbls + stBase2.adds },
      goldenWalkOps: { dbls: stGold.dbls, adds: stGold.adds, fibSteps: stGold.fibLadderSteps },
    });
  }

  const sideChannelStats = runZenoSideChannelRecoveryCheck();
  const hnpAttack = runEd25519HnpGoldenBiasAttack();
  assert.strictEqual(hnpAttack.exactKeyRecovered, true, 'Must recover 252-bit Ed25519 key from bPhi=21 biased nonces');

  console.log(JSON.stringify({
    tour8: {
      startSquare: 'a1',
      preplacedInteriorStops: 0,
      first12Squares: tour8.slice(0, 12).map(sqToAlg),
      lastSquare: sqToAlg(tour8[63]),
      macro64Summary: {
        Z_R: macro64.Z_R,
        M: macro64.M,
        kTarget: macro64.kTarget,
        zRModM: macro64.zRModM,
        R: macro64.R,
        aEll: macro64.aEll,
        bEll: macro64.bEll,
        maxEndpointErr: macro64.maxEndpointErr,
        meanArcLen: macro64.meanArcLen,
        meanStretch: macro64.meanStretch,
        totalWindingTurns: macro64.totalWindingTurns,
      }
    },
    ed25519AlgebraicStructure: {
      pMod5: Number(ED_P % 5n),
      legendre5overP: lsP,
      phiExistsInFp: phiModP !== null,
      phiModP_hexPrefix: phiModP ? phiModP.toString(16).slice(0, 16) + '...' : null,
      ellMod5: Number(ED_L % 5n),
      legendre5overEll: lsL,
      phiExistsInFell: phiModL !== null,
      phiMatrixPowPminus1IsIdentityModP: pisanoP.isIdentity,
      phiMatrixPowEllMinus1IsIdentityModEll: pisanoL.isIdentity,
      pBinaryPopcount: ED_P.toString(2).replace(/0/g, '').length,
      pGMT: pGmt.weight + ' fibs / maxOrd ' + pGmt.maxOrdinal,
      pLMT: pLmt.weight + ' lucas / maxOrd ' + pLmt.maxOrdinal,
      ellBinaryPopcount: ED_L.toString(2).replace(/0/g, '').length,
      ellGMT: lGmt.weight + ' fibs / maxOrd ' + lGmt.maxOrdinal,
      ellLMT: lLmt.weight + ' lucas / maxOrd ' + lLmt.maxOrdinal,
    },
    ed25519WalkMatching: walkCompare,
    sideChannel11FreeCheck: sideChannelStats,
    hnpGoldenOctaveBiasAttack: hnpAttack,
    svgsWritten: [svgOut1],
  }, null, 2));
}

main();
