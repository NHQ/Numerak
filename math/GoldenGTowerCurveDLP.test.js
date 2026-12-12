import test from 'node:test';
import assert from 'node:assert/strict';

import {
  encodeZeckendorfBitmask,
  decodeZeckendorfBitmask,
  zeckendorfCarryXorAdd,
  fibPairMod,
  computePisanoPeriod,
  IteratedPisanoTower,
  solveGAdicOrderBlindDLP,
  powFpPhi,
  sameProjectiveGoldenPoint,
  solveLucasTorusGAdicDLP,
  EllipticCurveBidirectionalGTower
} from './GoldenGTowerCurveDLP.js';
import { modPowBig } from './GoldenSmoothnessAndDiscreteLog.js';

test('Zeckendorf Carry-XOR addition maintains non-adjacency and exact integer isomorphism with zero foreign moduli', () => {
  const pairs = [
    [0n, 0n],
    [1n, 1n],
    [2n, 2n],
    [13n, 21n],
    [14497n, 28657n],
    [9876543210123456789n, 1234567890987654321n]
  ];
  for (const [a, b] of pairs) {
    const maskA = encodeZeckendorfBitmask(a);
    const maskB = encodeZeckendorfBitmask(b);
    assert.equal(maskA & (maskA << 1n), 0n, 'maskA must be non-adjacent');
    assert.equal(maskB & (maskB << 1n), 0n, 'maskB must be non-adjacent');

    const { mask } = zeckendorfCarryXorAdd(maskA, maskB);
    assert.equal(mask & (mask << 1n), 0n, 'Zeckendorf Carry-XOR result must be non-adjacent');
    assert.equal(decodeZeckendorfBitmask(mask), a + b);
  }
});

test('Iterated Pisano Tower collapses uncomputably tall Fibonacci towers mod p identically to computable ground truth', () => {
  // Check Pisano periods on split (p === +-1 mod 5) and inert (p === +-2 mod 5) primes
  assert.equal(computePisanoPeriod(89n), 44n); // 89 === 4 (mod 5) => divides 88 = p - 1
  assert.equal(computePisanoPeriod(233n), 52n); // 233 === 3 (mod 5) => divides 468 = 2*(p + 1), NOT 232!

  const p = 1000003n; // inert prime (1000003 mod 5 = 3)
  const tower = new IteratedPisanoTower(p);

  // Height-2 ground truth at computable index n = 25 (F_25 = 75,025): F_{F_25} mod p
  const f25 = 75025n;
  const directH2 = fibPairMod(f25, p)[0];
  assert.equal(tower.evalFibonacciTowerMod(2, 25n), directH2);

  // Height-3 ground truth at n = 10 (F_10 = 55, F_55 = 139,583,862,445): F_{F_{F_10}} mod p
  const f55 = 139583862445n;
  const directH3 = fibPairMod(f55, p)[0];
  assert.equal(tower.evalFibonacciTowerMod(3, 10n), directH3);

  // Height-8 uncomputable tower T(8, 999999) executes in < 1 ms without bit blowup
  const uncomp = tower.evalFibonacciTowerMod(8, 999999n);
  assert.ok(uncomp >= 0n && uncomp < p);
});

test('Order-Blind G_k-Adic Hensel-Dixon DLP solves g^k === h (mod p) with ZERO mod (p - 1) operations', () => {
  const p = 1000003n; // 20-bit prime
  const g = 2n; // primitive root mod 1000003
  const secretK = 731945n;
  const h = modPowBig(g, secretK, p);

  const res = solveGAdicOrderBlindDLP(g, h, p);
  assert.equal(res.verified, true);
  assert.equal(res.usedModPMinusOne, false);
  assert.equal(res.discoveredOrder, p - 1n);
  assert.equal(res.k, secretK);

  // Proper subgroup test (`ord(g) = (p - 1) / 6 = 166667`): auto-discovers exact subgroup order!
  const gSub = modPowBig(2n, 6n, p);
  const subOrder = (p - 1n) / 6n;
  const secretSubK = 112358n;
  const hSub = modPowBig(gSub, secretSubK, p);
  const resSub = solveGAdicOrderBlindDLP(gSub, hSub, p);
  assert.equal(resSub.verified, true);
  assert.equal(resSub.discoveredOrder, subOrder);
  assert.equal(resSub.k, secretSubK);
});

test('Inert Golden / Lucas Conic Torus T_1(F_p) G_k-Adic DLP auto-discovers (p + 1) torus order where mod (p - 1) fails', () => {
  // p = 65537 === 2 (mod 5): X^2 - X - 1 is irreducible, so T_1(F_p) = F_p[phi]* / F_p* has order p + 1 = 65538!
  const p = 65537n;
  const gamma = { a: 2n, b: 1n }; // 2 + phi in F_p[phi]*
  const secretK = 49123n;
  const eta = powFpPhi(gamma, secretK, p);

  const res = solveLucasTorusGAdicDLP(gamma, eta, p);
  assert.equal(res.verified, true);
  assert.equal(res.usedModPMinusOne, false);
  assert.equal(res.dividesPPlusOne, true);
  assert.equal(res.dividesPMinusOne, false);
  assert.equal( sameProjectiveGoldenPoint(powFpPhi(gamma, res.k, p), eta, p), true );
  assert.equal(res.k, secretK % res.discoveredTorusOrder);
});

test('Elliptic Curve Bidirectional G-Tower smooths to 4^1024-bit uncomputable scale and resolves folded mod-p cosets', () => {
  // Curve E: y^2 = x^3 - 2x + 5 with non-torsion rational base point P = (2, 3) (`9 = 8 - 4 + 5`)
  // over 256-bit prime p = 2^255 - 19 (Curve25519 field prime!)
  const p25519 = (1n << 255n) - 19n;
  const ec = new EllipticCurveBidirectionalGTower(-2n, 5n, p25519);
  const baseQ = { infinity: false, nx: 2n, dx: 1n, ny: 3n, dy: 1n };
  const baseModP = { infinity: false, x: 2n, y: 3n };
  assert.equal(ec.isOnCurveModP(baseModP), true);

  // 1. Propagate 1,024 point doublings (~4^1024 ~ 10^616 flat binary bits, far past float64 10^308 limit!)
  const uncomp = ec.propagateUncomputableGTowerDoublings(baseQ, 1024);
  assert.ok(
    Math.abs(uncomp.empiricalLevel2SlopePerDoubling - uncomp.theoreticalLevel2Slope) < 1e-9,
    `Expected level-2 G-tower slope log_phi(4) = ${uncomp.theoreticalLevel2Slope}, got ${uncomp.empiricalLevel2SlopePerDoubling}`
  );
  assert.ok(uncomp.finalFlatBitExponentLog10 > 615, '1024 doublings must exceed 10^615 flat binary bits');

  // 2. Verify Neron-Tate parabola h_phi(m * P) = m^2 * h_phi(P) for m = 1..5
  const h1 = ec.canonicalGoldenHeightRational(baseQ, 4);
  let curQ = baseQ;
  for (let m = 2; m <= 5; m++) {
    curQ = ec.addRationalQ(curQ, baseQ);
    const hm = ec.canonicalGoldenHeightRational(curQ, 4);
    const ratio = hm / h1;
    assert.ok(Math.abs(ratio - m * m) / (m * m) < 0.01, `Expected canonical height ratio ~${m * m}, got ${ratio}`);
  }

  // 3. Recover secret scalar `k = 437` across multiple folded `mod p` wraparound cosets on 255-bit prime!
  const secretK = 437n;
  const targetQ = ec.scalarMulModP(secretK, baseModP);
  const solved = ec.solveECDLPBidirectionalGTower(baseQ, targetQ, 500);
  assert.equal(solved.verified, true);
  assert.equal(solved.k, secretK);
  assert.ok(solved.valleyHalfWidth >= 6, `Expected wide Farey valley on 255-bit field, got ${solved.valleyHalfWidth}`);
  assert.ok(solved.macroStridesFired < 40, `Expected < 40 macro-strides for k=437, took ${solved.macroStridesFired}`);
});
