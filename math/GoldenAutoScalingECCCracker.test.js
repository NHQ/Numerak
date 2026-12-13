import test from 'node:test';
import assert from 'node:assert/strict';

import { initWebGPU, runtime } from '../runtime_init.js';
import { modPosBig, modPowBig } from './GoldenSmoothnessAndDiscreteLog.js';
import { EllipticCurveBidirectionalGTower } from './GoldenGTowerCurveDLP.js';
import {
  isProbablePrimeEC,
  optimizeGoldenECCModel,
  GoldenAutoScalingECCCrackerWebGPU
} from './GoldenAutoScalingECCCracker.js';

function findPointOnCurve(a, b, p, seedStart = 2n) {
  const pBig = BigInt(p);
  for (let x = seedStart; x < seedStart + 2000n; x++) {
    const xm = modPosBig(x, pBig);
    const rhs = modPosBig(xm * xm * xm + BigInt(a) * xm + BigInt(b), pBig);
    if (rhs === 0n) continue;
    if (modPowBig(rhs, (pBig - 1n) >> 1n, pBig) === 1n) {
      let y = null;
      if ((pBig & 3n) === 3n) {
        y = modPowBig(rhs, (pBig + 1n) >> 2n, pBig);
      } else {
        // Tonelli-Shanks
        let q = pBig - 1n;
        let s = 0n;
        while ((q & 1n) === 0n) { q >>= 1n; s++; }
        let z = 2n;
        while (modPowBig(z, (pBig - 1n) >> 1n, pBig) !== pBig - 1n) z++;
        let m = s;
        let c = modPowBig(z, q, pBig);
        let t = modPowBig(rhs, q, pBig);
        let r = modPowBig(rhs, (q + 1n) >> 1n, pBig);
        while (t !== 1n) {
          let i = 1n;
          let tmp = (t * t) % pBig;
          while (tmp !== 1n && i < m) { tmp = (tmp * tmp) % pBig; i++; }
          const bPow = modPowBig(c, 1n << (m - i - 1n), pBig);
          m = i;
          c = (bPow * bPow) % pBig;
          t = (t * c) % pBig;
          r = (r * bPow) % pBig;
        }
        y = r;
      }
      if (y !== null && modPosBig(y * y, pBig) === rhs) {
        return { infinity: false, x: xm, y };
      }
    }
  }
  throw new Error('Failed to sample point on curve');
}

function isqrtLocal(n) {
  let x = 1n << BigInt((n.toString(2).length + 1) >> 1);
  while (true) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

function makePrimeOrderGaussCurve(bits) {
  // Eisenstein CM (`4p = A^2 + 27*B^2` with `A, B` odd => `p` is odd AND `l = p + 1 - A` is odd!)
  let B = isqrtLocal((1n << BigInt(bits)) / 27n) | 1n;
  let A = (isqrtLocal((1n << BigInt(bits + 1)) - 27n * B * B) + 1n) | 1n;
  while (true) {
    const p = (A * A + 27n * B * B) >> 2n;
    const l = p + 1n - A;
    if (p.toString(2).length >= bits && isProbablePrimeEC(p) && isProbablePrimeEC(l)) {
      for (let b = 1n; b < 150n; b++) {
        const ec = new EllipticCurveBidirectionalGTower(0n, b, p);
        const G = findPointOnCurve(0n, b, p, 3n + b);
        if (ec.scalarMulModP(l, G).infinity) {
          return { a: 0n, b, p, l, ec, G };
        }
      }
    }
    A += 2n;
  }
}

function make256BitAnomalousCurve() {
  // Construct 256-bit prime `p = (27 * B^2 + 1) / 4` (`trace t = 1 => #E(F_p) === p` on twist `y^2 = x^3 + b`)
  let B = (1n << 126n) + 14497n;
  if ((B & 1n) === 0n) B += 1n;
  while (true) {
    const num = 27n * B * B + 1n;
    if ((num & 3n) === 0n) {
      const p = num >> 2n;
      if (isProbablePrimeEC(p)) {
        for (let s = 1n; s < 100n; s++) {
          const b = ((s * 0x9e3779b97f4a7c15n) % (p - 2n)) + 1n;
          const ec = new EllipticCurveBidirectionalGTower(0n, b, p);
          const G = findPointOnCurve(0n, b, p, 2n + s);
          if (ec.scalarMulModP(p, G).infinity) {
            return { a: 0n, b, p, ec, G };
          }
        }
      }
    }
    B += 2n;
  }
}

test('GoldenAutoScalingECCCracker — Auto-scales limbs (L=2->3->8), batch width B(L), G-Tower rungs, walkers, and Gloat DP bits', () => {
  const m28 = optimizeGoldenECCModel(1n << 28n, (1n << 28n) - 57n);
  const m40 = optimizeGoldenECCModel(1n << 40n, (1n << 40n) - 87n);
  const m54 = optimizeGoldenECCModel(1n << 54n, (1n << 54n) - 33n);
  const m66 = optimizeGoldenECCModel(1n << 65n, (1n << 65n) - 49n);
  const m254 = optimizeGoldenECCModel((1n << 253n) - 9n, (1n << 253n) - 55n);

  assert.equal(m40.limbCount, 2);
  assert.equal(m40.walkersPerThread, 8);
  assert.equal(m66.limbCount, 3);
  assert.equal(m66.walkersPerThread, 8);
  assert.equal(m254.limbCount, 8);
  assert.equal(m254.walkersPerThread, 3);

  assert.ok(m28.towerRungs <= m40.towerRungs && m40.towerRungs <= m54.towerRungs && m54.towerRungs <= m66.towerRungs);
  assert.ok(m28.totalWalkers < m40.totalWalkers && m40.totalWalkers < m54.totalWalkers);
  assert.ok(m28.gloatDpBits < m54.gloatDpBits);
});

test('GoldenAutoScalingECCCrackerWebGPU — Synthesized 4-Stage Meta-Scaling Recovery (256b Anomalous, 255b Farey, 34b GLV6, & 65b 3-Limb MWN WebGPU)', async () => {
  const ok = await initWebGPU();
  assert.equal(ok, true, 'WebGPU failed to initialize');
  const cracker = new GoldenAutoScalingECCCrackerWebGPU(runtime.device);

  // 1. Stage 1: Crack a full-entropy 256-bit private key on an anomalous curve (`#E(F_p) === p`) BLIND
  const anom = make256BitAnomalousCurve();
  const secret256 = (anom.p * 6180339887498948482n) / 10000000000000000000n;
  const Q256 = anom.ec.scalarMulModP(secret256, anom.G);
  const resAnom = await cracker.crackPrivateKeyGPU({
    a: anom.a,
    b: anom.b,
    p: anom.p,
    G: anom.G,
    Q: Q256,
    generatorOrder: null
  });
  assert.equal(resAnom.cracked, true);
  assert.equal(resAnom.stageUsed, 'stage1_anomalous_padic_smart_lift');
  assert.equal(resAnom.privateKey, secret256);
  assert.ok(resAnom.smoothnessAtScale.factorialBandN > 50);

  // 2. Stage 0: Crack a folded-coset Farey-valley private key on a 255-bit Curve25519-field Weierstrass curve
  const p25519 = (1n << 255n) - 19n;
  const ecFarey = new EllipticCurveBidirectionalGTower(-2n, 5n, p25519);
  const gFarey = { infinity: false, x: 2n, y: 3n };
  const secretFarey = 314n;
  const qFarey = ecFarey.scalarMulModP(secretFarey, gFarey);
  const resFarey = await cracker.crackPrivateKeyGPU(
    { a: -2n, b: 5n, p: p25519, G: gFarey, Q: qFarey },
    { maxFareyMacroStrides: 40 }
  );
  assert.equal(resFarey.cracked, true);
  assert.equal(resFarey.stageUsed, 'stage0_bidirectional_gtower_farey_parabola');
  assert.equal(resFarey.privateKey, secretFarey);

  // 3. Stage 3 (L=2, B=12, 6-Fold GLV Quotient): Crack a blind 34-bit strictly prime-order ECC key on WebGPU
  const c34 = makePrimeOrderGaussCurve(34);
  const secret34 = (c34.l * 6180339887n) / 10000000000n;
  const Q34 = c34.ec.scalarMulModP(secret34, c34.G);
  const res34 = await cracker.crackPrivateKeyGPU(
    { a: c34.a, b: c34.b, p: c34.p, G: c34.G, Q: Q34, generatorOrder: null },
    { maxFareyMacroStrides: 0, timeoutMs: 15_000 }
  );
  assert.equal(res34.cracked, true);
  assert.equal(res34.orderWasBlind, true);
  assert.equal(res34.discoveredOrder, c34.l);
  assert.equal(res34.autoScaledModel.limbCount, 2);
  assert.equal(res34.autoScaledModel.symmetryFold, 6);
  assert.equal(res34.privateKey, secret34);
  assert.ok(res34.smoothnessAtScale.empiricalGloatSmoothCoveragePct !== null);

  // 4. Stage 3 Cross-Wall Numeric Limb Promotion (`L = 3` 96-bit MWN WGSL on a >64-bit prime field `p > 2^64`!):
  const q30 = 1073741827n;
  let multEven = (1n << 34n) + 2n;
  let p65 = 0n;
  while (true) {
    const candP = multEven * q30 - 1n;
    if (candP % 3n === 2n && candP.toString(2).length >= 65 && isProbablePrimeEC(candP)) {
      p65 = candP;
      break;
    }
    multEven += 2n;
  }
  const ec65 = new EllipticCurveBidirectionalGTower(0n, 1n, p65);
  const rawPt65 = findPointOnCurve(0n, 1n, p65, 7n);
  const G65 = ec65.scalarMulModP((p65 + 1n) / q30, rawPt65);
  assert.equal(G65.infinity, false);
  assert.equal(ec65.scalarMulModP(q30, G65).infinity, true);

  const secret65 = 663608941n;
  const Q65 = ec65.scalarMulModP(secret65, G65);
  const res65 = await cracker.crackPrivateKeyGPU(
    { a: 0n, b: 1n, p: p65, G: G65, Q: Q65, generatorOrder: q30 },
    { maxFareyMacroStrides: 0, timeoutMs: 15_000 }
  );
  assert.equal(res65.cracked, true);
  assert.equal(res65.fieldBits >= 65, true);
  assert.equal(res65.autoScaledModel.limbCount, 3);
  assert.equal(res65.autoScaledModel.walkersPerThread, 8);
  assert.equal(res65.privateKey, secret65);

  const report = cracker.getMetaScalingReport();
  assert.ok(report.pipelinesCompiled.includes('2_8_6'));
  assert.ok(report.pipelinesCompiled.some((k) => k.startsWith('3_8_')));
});

test('Canonical Ethereum/Bitcoin secp256k1 (256-bit L=9 MWN Montgomery WebGPU) — Recovers synthetic 256-bit key from 220 hint bits (36 unknown corridor bits)', async () => {
  const { SECP256K1_PARAMS, detectEisensteinGLV6 } = await import('./GoldenMetaScalingEngine.js');
  const ok = await initWebGPU();
  assert.equal(ok, true, 'WebGPU failed to initialize');

  const ec = new EllipticCurveBidirectionalGTower(
    SECP256K1_PARAMS.a,
    SECP256K1_PARAMS.b,
    SECP256K1_PARAMS.p
  );
  assert.equal(ec.isOnCurveModP(SECP256K1_PARAMS.G), true);
  assert.equal(ec.scalarMulModP(SECP256K1_PARAMS.n, SECP256K1_PARAMS.G).infinity, true);

  // Verify secp256k1 Eisenstein GLV6 endomorphism (`phi(x, y) = (beta*x, y) = lambda*G`)
  const glv6 = detectEisensteinGLV6(ec, SECP256K1_PARAMS.G, SECP256K1_PARAMS.G, SECP256K1_PARAMS.n);
  assert.equal(glv6.enabled, true);

  // Synthetic 256-bit test scalar with 220 known hint bits (36-bit unknown corridor `[-2^35, +2^35]`)
  const secretK =
    (SECP256K1_PARAMS.n * 6180339887498948482n) / 10000000000000000000n;
  const Q = ec.scalarMulModP(secretK, SECP256K1_PARAMS.G);
  const unknownBits = 36;
  const signedOffset = 0x5a3c9e71bn; // +24.22B inside [-2^35, +2^35]
  const centerK = modPosBig(secretK - signedOffset, SECP256K1_PARAMS.n);

  const cracker = new GoldenAutoScalingECCCrackerWebGPU(runtime.device);
  const res = await cracker.crackPrivateKeyGPU(
    {
      a: SECP256K1_PARAMS.a,
      b: SECP256K1_PARAMS.b,
      p: SECP256K1_PARAMS.p,
      G: SECP256K1_PARAMS.G,
      Q,
      generatorOrder: null // Auto-resolved to SECP256K1_PARAMS.n
    },
    {
      maxFareyMacroStrides: 0,
      timeoutMs: 20_000,
      corridor: {
        centerK,
        corridorWidthBits: unknownBits
      }
    }
  );

  assert.equal(res.cracked, true);
  assert.equal(res.fieldBits, 256);
  assert.equal(res.autoScaledModel.limbCount, 9);
  assert.equal(res.privateKey, secretK);
});

