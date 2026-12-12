#!/usr/bin/env node
/**
 * tests/repl/test_factorial_gtower_smoothness_vs_steepness.js
 *
 * Telemetry Experiment: Smoothness at G-Tower Magnitude `X` vs. Bit-Wall Steepness `kappa(b)`
 * under Cyclic Relative Base-Factorial Numerics (`factLog`, `factExp`, `fBandJump`, `hLog`).
 */

import {
  computeNumeralBaseElasticity,
  cyclicFactorialEncode,
  cyclicFactorialDecode,
  analyzeGTowerSmoothnessVsWallSteepness,
  solveSuperRatioForTargetSteepness,
  analyzeEllipticCurveFactorialTowerSmoothness
} from '../../math/GoldenFactorialTowerSmoothnessAnalyzer.js';

function main() {
  console.log('===================================================================================================================');
  console.log(' G-TOWER MAGNITUDE SMOOTHNESS vs. BIT-WALL STEEPNESS — CYCLIC RELATIVE BASE-FACTORIAL ANALYZER');
  console.log('===================================================================================================================\n');

  // 1. Numeral Base Elasticity Comparison
  console.log('[1] Scaling Elasticity E(x) = d(ln F)/d(ln x) — Why "Nothing Scales Quite Like Base-Factorial"');
  console.log('    (Note: d/dx ln(x!) = psi(x + 1) = H_x - gamma => Elasticity = x * (H_x - gamma) ~ x * ln(x))');
  for (const x of [4, 16, 64, 256, 1024]) {
    const el = computeNumeralBaseElasticity(x);
    console.log(
      `    x=${String(x).padStart(4)} | Poly(x^2)=${el.poly2Elasticity.toFixed(1)} | ` +
      `Golden(phi^x)=${String(el.goldenExpElasticity.toFixed(2)).padStart(7)} | ` +
      `BaseFactorial(x!)=${String(el.factorialExpElasticity.toFixed(2)).padStart(8)} ` +
      `(${el.factorialOverGoldenRatio.toFixed(2)}x steeper than phi^x, bandStep=${el.bandStepOctaves.toFixed(2)} oct)`
    );
  }

  // 2. Cyclic Relative Renormalization ("Scaling the Scaling" -> keeping all coordinates in [0, 1))
  console.log('\n[2] Cyclic Relative Base-Factorial Renormalization ("Keep All Numerics Relative in theta in [0, 1)")');
  for (const [label, gOrd] of [
    ['256-bit (G1=368.8)', 368.8],
    ['16,384-bit (G1=23,601)', 23601.0],
    ['~7e8-bit (G1=10^9)', 1e9],
    ['~7e14-bit (G1=10^15)', 1e15]
  ]) {
    const enc = cyclicFactorialEncode({ goldenOrdinal: gOrd }, { apexCeiling: 10 });
    const dec = cyclicFactorialDecode(enc);
    const phasesStr = enc.relativePhases.map((t) => t.toFixed(5)).join(', ');
    const relErr = Math.abs(dec.goldenOrdinal - gOrd) / gOrd;
    console.log(
      `    ${label.padEnd(22)} -> cycles=${enc.cycleDepth}, apexN=${enc.apexBandN}, ` +
      `relativePhases=[${phasesStr}] (reconstructed relErr=${relErr.toExponential(2)})`
    );
  }

  // 3. Smoothness at G-Tower Magnitude X vs. Bit-Wall Steepness kappa(b) = d(ln Omega)/db
  console.log('\n[3] Smoothness at G-Tower Magnitude X = 2^b vs. Bit-Wall Steepness kappa(b) = d(ln Ops)/db (nats/bit)');
  console.log('    Bits |  G1(oct) | FactBand N_! | -ln(rho)/ln(u!) | log10(Smoothness rho): [Static | SqrtF | CubeTower] | Steepness kappa: [Static | SqrtWalk | SqrtFact | CubeTower]');
  console.log('    -----+----------+--------------+-----------------+-----------------------------------------------------+------------------------------------------------------------');
  const ladder = analyzeGTowerSmoothnessVsWallSteepness([64, 96, 128, 192, 256, 384, 512, 768, 1024]);
  for (const r of ladder) {
    const s = r.smoothnessLog10;
    const k = r.steepnessNatsPerBit;
    const fmtK = (v) => (v === null ? '   ---' : v.toFixed(4));
    console.log(
      `    ${String(r.bits).padStart(4)} | ${String(r.gTowerG1.toFixed(1)).padStart(8)} | ` +
      `${String(r.factorialBandN.toFixed(2)).padStart(12)} | ` +
      `${String(r.dickmanVsFactorialRatio.toFixed(4)).padStart(15)} | ` +
      `   [${String(s.staticB64k).padStart(7)} | ${String(s.sqrtFactorial).padStart(6)} | ${String(s.cubeTowerFactorial).padStart(6)}]         | ` +
      `  [${fmtK(k.staticNoRescale)} |   ${fmtK(k.birthdaySqrtWalk)} |   ${fmtK(k.sqrtFactorialRescale)} |    ${fmtK(k.cubeTowerRescale)}]`
    );
  }

  // 4. Inverse Meta-Scaling Prescription: Required Super-Ratio to Hold Bit-Wall Below Target Steepness
  console.log('\n[4] Inverse Meta-Law: Required Tower Compression & Super-Ratio Scaling to Prevent Steepness Wall (kappa_max = 0.065)');
  for (const bits of [64, 128, 256, 300, 512]) {
    const p = solveSuperRatioForTargetSteepness(bits, 0.065);
    console.log(
      `    ${String(bits).padStart(3)}b | Input N_!=${String(p.inputFactorialBandN.toFixed(2)).padStart(6)} ` +
      `-> Required Tower/Divisor Order d*=${p.requiredTowerCompressionOrderD.toFixed(2)} ` +
      `| Scale log2(B*)=${String(p.optimalFactorBaseLog2).padStart(5)}b (Scale N_!=${p.scaleFactorialBandN.toFixed(2)}, u*=${p.optimalDickmanU.toFixed(2)}) ` +
      `| Super-Ratio d(ln B*)/d(ln b) = ${p.scaleToBitElasticityRatio.toFixed(3)}x (>1!)`
    );
  }

  // 5. Elliptic-Curve Lifted G-Tower Smoothing vs. mod-p Shadow Cliff & Chained Factorial [M!]P
  console.log('\n[5] Elliptic Curve E(F_p) (61-bit Mersenne Field): Lifted G-Tower Smoothing vs. Mod-p Shadow Cliff');
  const ecProbe = analyzeEllipticCurveFactorialTowerSmoothness();
  for (const snap of ecProbe.liftedSnapshots) {
    console.log(
      `    Doubling n=${String(snap.doubling).padStart(3)} (~10^${snap.flatBitsLog10.toFixed(2).padStart(6)} flat bits) ` +
      `| G2=${snap.towerLevel2G2.toFixed(3).padStart(8)} | log10(Roughness)=${String(snap.log10SurfaceRoughness).padStart(8)} ` +
      `| CyclicFactorial(${snap.promotedToLevel2Factorial ? 'Lvl2-Promoted' : 'Lvl1-Direct  '}): ` +
      `cycles=${snap.cyclicDepth}, apex=${snap.cyclicApex}, theta_0=${snap.relativeTheta0.toFixed(4)}`
    );
  }
  const sc = ecProbe.shadowSmoothnessComparison;
  console.log(
    `\n    Mod-p Shadow 127-Smoothness Rate: Warm G-Tower Farey Valley = ${(sc.warmValleySmoothRate * 100).toFixed(1)}% ` +
    `(${sc.warmValleySmoothHits}/${sc.warmValleyPoints})  vs.  Cold Post-Cliff Cosets = ${(sc.coldCosetSmoothRate * 100).toFixed(1)}% ` +
    `(${sc.coldCosetSmoothHits}/${sc.coldCosetSmoothPoints ?? sc.coldCosetPoints})`
  );
  console.log('    Chained Base-Factorial Scalar Amplification P_m = [m!] * P_0 on E(F_p):');
  for (const cs of ecProbe.chainedFactorialScalarWalk.samples) {
    console.log(
      `      [${String(cs.m).padStart(2)}!] * P_0 (lifted height ~10^${String(cs.liftedEquivalentHeightBitsLog10).padStart(6)} bits) ` +
      `-> mod-p shadow clamped at FactBand N_!=${cs.shadowFactBandN}, relative theta=${cs.shadowRelativeTheta.toFixed(4)}`
    );
  }
}

main();
