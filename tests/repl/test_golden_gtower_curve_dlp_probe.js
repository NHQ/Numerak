#!/usr/bin/env node
/**
 * tests/repl/test_golden_gtower_curve_dlp_probe.js
 *
 * Interactive Telemetry Probe for Pure-Golden Curve & Discrete-Logarithm Alternatives:
 *  1. Zeckendorf Carry-XOR ("Advance + XOR + Golden Carry") & Iterated Pisano Tower
 *  2. Zero-`mod (p - 1)` Order-Blind Discrete Log via Prime-Fibonacci G_k-Adic Hensel-Dixon
 *  3. Inert Golden / Lucas Conic Torus `T_1(F_p)` DLP (`p === +-2 mod 5`, order divides `p + 1`)
 *  4. Elliptic Curve Bidirectional G-Tower Smoothing at Uncomputable `4^1024`-bit Scale
 *     + Farey-Valley `mod p` Coset Capture Surface on Curve25519's 255-bit Prime Field
 */

import { performance } from 'node:perf_hooks';
import {
  encodeZeckendorfBitmask,
  decodeZeckendorfBitmask,
  zeckendorfCarryXorAdd,
  IteratedPisanoTower,
  solveGAdicOrderBlindDLP,
  powFpPhi,
  solveLucasTorusGAdicDLP,
  EllipticCurveBidirectionalGTower
} from '../../math/GoldenGTowerCurveDLP.js';
import { modPowBig } from '../../math/GoldenSmoothnessAndDiscreteLog.js';

function main() {
  console.log('===================================================================================================');
  console.log(' PURE-GOLDEN G-TOWER CURVE SMOOTHING & ZERO-mod(p-1) G_k-ADIC DISCRETE-LOG SANDBOX');
  console.log('===================================================================================================\n');

  // 1. Zeckendorf Carry-XOR + Iterated Pisano Tower
  console.log('[1] Zeckendorf Carry-XOR ("Advance + XOR + Golden Carry") & Iterated Pisano G-Tower');
  const aVal = 1449789233n;
  const bVal = 28657514229n;
  const maskA = encodeZeckendorfBitmask(aVal);
  const maskB = encodeZeckendorfBitmask(bVal);
  const zSum = zeckendorfCarryXorAdd(maskA, maskB);
  console.log(
    `    ${aVal} + ${bVal} = ${decodeZeckendorfBitmask(zSum.mask)} ` +
    `(XOR folds=${zSum.xorSteps}, Golden carries=${zSum.goldenCarries}, non-adjacent=${(zSum.mask & (zSum.mask << 1n)) === 0n})`
  );

  const pInert = 1000003n; // 1000003 mod 5 = 3 (inert in Z[phi])
  const pisanoTower = new IteratedPisanoTower(pInert, 16);
  console.log(`    Iterated Pisano Chain from p=${pInert}: ${pisanoTower.chain.join(' -> ')}`);
  console.log(
    `    Uncomputable Height-10 Fibonacci G-Tower T(10, 999999) mod ${pInert} = ${pisanoTower.evalFibonacciTowerMod(10, 999999n)}\n`
  );

  // 2. Zero-mod(p-1) Order-Blind F_p* Discrete Log via Prime-Fibonacci G_k-Adic Hensel-Dixon
  console.log('[2] Zero-mod(p-1) Order-Blind F_p* DLP via Prime-Fibonacci G_k-Adic Hensel-Dixon');
  const pSplit = 16777259n; // 24-bit prime
  const gSub = modPowBig(2n, 2n, pSplit); // index-2 quadratic residue subgroup (order = (p - 1)/2 = 8,388,629)
  const secretK1 = 6180339n;
  const h1 = modPowBig(gSub, secretK1, pSplit);
  const t1 = performance.now();
  const dlp1 = solveGAdicOrderBlindDLP(gSub, h1, pSplit);
  const dt1 = (performance.now() - t1).toFixed(2);
  console.log(
    `    p=${pSplit} (24b), secret k=${secretK1} -> recovered k=${dlp1.k} in ${dt1}ms ` +
    `[auto-discovered order=${dlp1.discoveredOrder} (p-1=${pSplit - 1n}), FibRadix=F_13(${dlp1.fibonacciRadixUsed}), ` +
    `HenselSteps=${dlp1.henselStepsTotal}, usedModPMinusOne=${dlp1.usedModPMinusOne}]\n`
  );

  // 3. Inert Golden / Lucas Conic Torus T_1(F_p) DLP (p === +-2 mod 5, order divides p + 1!)
  console.log('[3] Inert Golden / Lucas Conic Torus T_1(F_p) DLP (p === +-2 mod 5 -> order divides p + 1, NOT p - 1!)');
  const pLucas = 104723n; // 104723 mod 5 = 3 => inert in Z[phi]; torus order divides p + 1 = 104724!
  const gamma = { a: 3n, b: 1n }; // 3 + phi
  const secretK2 = 77777n;
  const eta = powFpPhi(gamma, secretK2, pLucas);
  const t2 = performance.now();
  const dlp2 = solveLucasTorusGAdicDLP(gamma, eta, pLucas);
  const dt2 = (performance.now() - t2).toFixed(2);
  console.log(
    `    p=${pLucas} (p mod 5 = ${pLucas % 5n}), secret k=${secretK2} -> recovered k=${dlp2.k} ` +
    `(secret mod ord = ${secretK2 % dlp2.discoveredTorusOrder}) in ${dt2}ms`
  );
  console.log(
    `    Auto-discovered Torus Order=${dlp2.discoveredTorusOrder} | (p+1)=${dlp2.dividesPPlusOne} | (p-1)=${dlp2.dividesPMinusOne} ` +
    `[FibRadix=${dlp2.fibonacciRadixUsed}, Z[phi] cols=${dlp2.factorBaseSize}, usedModPMinusOne=${dlp2.usedModPMinusOne}]\n`
  );

  // 4. Prime-Field Elliptic Curve Bidirectional G-Tower at Uncomputable 4^1024-bit Scale
  console.log('[4] Elliptic Curve E(F_p): y^2 = x^3 - 2x + 5 over p = 2^255 - 19 (Bidirectional G-Tower)');
  const p25519 = (1n << 255n) - 19n;
  const ec = new EllipticCurveBidirectionalGTower(-2n, 5n, p25519);
  const baseQ = { infinity: false, nx: 2n, dx: 1n, ny: 3n, dy: 1n };
  const baseModP = { infinity: false, x: 2n, y: 3n };

  const towerRun = ec.propagateUncomputableGTowerDoublings(baseQ, 1024);
  console.log(
    `    Canonical Golden Height h_hat_phi(P) = ${towerRun.canonicalHeightPhi.toFixed(8)} octaves`
  );
  console.log(
    `    1,024 Doublings (~10^${towerRun.finalFlatBitExponentLog10.toFixed(2)} flat binary bits — overflows float64 by >308 orders!):`
  );
  console.log(
    `    Level-2 G-Tower Slope/Doubling = ${towerRun.empiricalLevel2SlopePerDoubling.toFixed(12)} ` +
    `(exact log_phi(4) = ${towerRun.theoreticalLevel2Slope.toFixed(12)})`
  );
  for (const row of towerRun.trajectory) {
    if ([0, 2, 4, 8, 32, 256, 512, 1024].includes(row.doubling)) {
      const g1Str = !Number.isFinite(row.towerLevel1G1)
        ? `phi^${row.towerLevel2G2.toFixed(1)}`
        : row.towerLevel1G1 < 1e8
          ? row.towerLevel1G1.toFixed(3)
          : row.towerLevel1G1.toExponential(4);
      const bitsStr = `10^${row.flatBitsLog10.toFixed(2)}b`;
      const shadowPrefix = row.modShadowX.toString(16).slice(0, 14);
      console.log(
        `      n=${String(row.doubling).padStart(4)} | flatBits=${bitsStr.padStart(10)} | G1=${g1Str.padStart(12)} | ` +
        `G2=${row.towerLevel2G2.toFixed(6).padStart(11)} | x(2^n P) mod p = 0x${shadowPrefix}...`
      );
    }
  }

  // Surface scan across k = 1..16 showing smooth Neron-Tate parabola inside Farey valley & cliff transition
  console.log('\n    Surface Scan of Observable E(F_p) Shadow -> Farey Rational Lift -> G-Tower Parabola:');
  const hBase1 = towerRun.canonicalHeightPhi;
  for (let k = 1; k <= 12; k++) {
    const qModP = ec.scalarMulModP(BigInt(k), baseModP);
    const lift = ec.tryFareyLiftPointToQ(qModP);
    if (lift) {
      const kFromParabola = Math.sqrt(lift.heightPhi / hBase1);
      console.log(
        `      k=${String(k).padStart(2)} | WARM G-TOWER BASIN | h_phi=${lift.heightPhi.toFixed(4).padStart(9)} ` +
        `| sqrt(h_phi / h_1) = ${kFromParabola.toFixed(5)} -> snaps to k=${Math.round(kFromParabola)}`
      );
    } else {
      console.log(
        `      k=${String(k).padStart(2)} | COLD MOD-P COSET   | lifted height exceeded sqrt(p/2) -> folded across mod-p cliff`
      );
    }
  }

  const secretEC = 1337n;
  const targetEC = ec.scalarMulModP(secretEC, baseModP);
  const t3 = performance.now();
  const ecSolved = ec.solveECDLPBidirectionalGTower(baseQ, targetEC, 1000);
  const dt3 = (performance.now() - t3).toFixed(2);
  console.log(
    `\n    Bidirectional G-Tower Macro-Stride ECDLP (secret k=${secretEC} across folded 255-bit cosets):`
  );
  console.log(
    `    Recovered k=${ecSolved.k} in ${dt3}ms using ONLY ${ecSolved.macroStridesFired} macro-strides ` +
    `(Farey valley width = ${ecSolved.valleyFullWidth} [-${ecSolved.valleyHalfWidth}..+${ecSolved.valleyHalfWidth}], ` +
    `parabola offset delta=${ecSolved.deltaFromParabola}, ${ecSolved.speedupOverUnitWalk}x stride compression!)`
  );
}

main();
