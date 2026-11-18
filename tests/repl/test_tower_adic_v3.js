import assert from 'node:assert';
import {
  towerMathAPI,
  cpuLucas,
  evalTowerBasePower,
  evaluateTowerV3
} from '../../visualizer/shared/towerAdicEngine.js';

let passed = 0;

function check(name, fn) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log('=== Testing Tower G-adic & φ-adic v3 Engine ===');

// 1. Brute-force verification on computable 2-level towers
check('Exact match with brute-force Fibonacci on 2-level towers (G-adic & φ-adic)', () => {
  // [7, 2] => F_{F_7 + 2} = F_{13 + 2} = F_15 = 610
  // [8, -1] => F_{F_8 - 1} = F_{21 - 1} = F_20 = 6765
  const cases = [
    { tower: [7, 2], exactN: 15n },
    { tower: [8, -1], exactN: 20n },
    { tower: [8, 3], exactN: 24n }
  ];

  for (const { tower, exactN } of cases) {
    const exactFib = towerMathAPI._cpuFib(exactN);

    for (const k of [3, 4, 5, 6, 7]) {
      const fk = towerMathAPI._cpuFib(BigInt(k));
      const mod = fk ** 12n;
      const res = evalTowerBasePower(tower, fk, 12);
      assert.strictEqual(res.residue, exactFib % mod, `G-adic mismatch for ${tower} mod F_${k}^12`);
    }

    for (const k of [2, 3, 4, 5, 6, 7]) {
      const lk = cpuLucas(k);
      const mod = lk ** 12n;
      const res = evalTowerBasePower(tower, lk, 12);
      assert.strictEqual(res.residue, exactFib % mod, `φ-adic mismatch for ${tower} mod L_${k}^12`);
    }
  }
});

// 2. Cross-check single-level towers [N] against canonical math_api.gZoneWindow(..., 'zone3')
check('Single-level tower [N] matches math_api.gZoneWindow(N, k, D, "zone3") across bases', () => {
  const indices = [24, 54, 60, 125, 240, 338];
  for (const N of indices) {
    for (const k of [3, 4, 5, 6, 7, 8]) {
      const win = towerMathAPI.gZoneWindow(N, k, 16, 'zone3');
      const v3 = evaluateTowerV3({ tower: [N], adicKind: 'g', baseIndex: k, numDigits: 16 });
      assert.strictEqual(v3.v1Zeros, win.zeroBoundary, `v1 mismatch at N=${N}, k=${k}`);
      assert.strictEqual(v3.v2SigLen, win.signatureLength, `v2 mismatch at N=${N}, k=${k}`);
      assert.strictEqual(v3.v3Start, win.innovationBoundary, `v3Start mismatch at N=${N}, k=${k}`);
      assert.deepStrictEqual(
        v3.v3Digits.map((d) => BigInt(d.digit)),
        win.digits,
        `v3 digit stream mismatch at N=${N}, k=${k}`
      );
    }
  }
});

// 3. Cross-check multi-level towers against math_api.gAdic
check('Multi-level superpower towers match math_api.gAdic at offset v3Start', () => {
  const multiCases = [
    { tower: [24, 0, 0, 0], k: 4, expV1: 5, expV2: 9, expStart: 14 },
    { tower: [12, 0, 0, 0], k: 3, expV1: 10, expV2: 17, expStart: 27 },
    { tower: [15, 3, 7, 0], k: 7, expV1: 1, expV2: 2, expStart: 3 },
    { tower: [15, 2, 7, 0], k: 7, expV1: 0, expV2: 0, expStart: 0 },
    { tower: [120, 0, 0, 0], k: 8, expV1: 4, expV2: 7, expStart: 11 }
  ];

  for (const c of multiCases) {
    const v3 = evaluateTowerV3({ tower: c.tower, adicKind: 'g', baseIndex: c.k, numDigits: 20 });
    assert.strictEqual(v3.v1Zeros, c.expV1, `v1 mismatch on ${c.tower} k=${c.k}`);
    assert.strictEqual(v3.v2SigLen, c.expV2, `v2 mismatch on ${c.tower} k=${c.k}`);
    assert.strictEqual(v3.v3Start, c.expStart, `v3Start mismatch on ${c.tower} k=${c.k}`);

    const raw = towerMathAPI.gAdic(c.tower, c.k, c.expStart + 20);
    const expectedSlice = raw.digits.slice(c.expStart, c.expStart + 20).map(Number);
    assert.deepStrictEqual(
      v3.v3Digits.map((d) => d.digit),
      expectedSlice,
      `Multi-level G-adic slice mismatch on ${c.tower}`
    );
  }
});

// 4. Verify φ-adic (Lucas L_k) 3-Zone Boundary Law
check('φ-adic (Lucas L_k) 3-Zone Boundary bypasses exact v1 zeros and v2 frozen signature', () => {
  for (const k of [2, 3, 4, 5, 6, 7]) {
    const lk = Number(cpuLucas(k));
    // Construct single-level Fibonacci index N = 2*k * lk^2 => exact v1 = 3 zeros in base L_k!
    const n3 = 2 * k * lk * lk;
    const n4 = 2 * k * lk * lk * lk;
    const res3 = evaluateTowerV3({ tower: [n3], adicKind: 'phi', baseIndex: k, numDigits: 12 });
    const res4 = evaluateTowerV3({ tower: [n4], adicKind: 'phi', baseIndex: k, numDigits: 12 });

    assert.strictEqual(res3.v1Zeros, 3, `Expected 3 trailing zeros in base L_${k}=${lk}`);
    assert.strictEqual(res4.v1Zeros, 4, `Expected 4 trailing zeros in base L_${k}=${lk}`);
    const expectedSig3 = lk % 3 === 0 ? 5 : 6;
    assert.strictEqual(res3.v2SigLen, expectedSig3, `Unexpected φ-adic v2 length for L_${k}=${lk}`);

    // Verify first v2SigLen digits after zeros are indeed frozen between v=3 and v=4,
    // AND the very first v3 digit at v=3 innovates (differs from the lifted signature digit)!
    const raw3 = evalTowerBasePower([n3], BigInt(lk), 3 + expectedSig3 + 2);
    const raw4 = evalTowerBasePower([n4], BigInt(lk), 4 + expectedSig3 + 2);
    const digs3 = [];
    const digs4 = [];
    let t3 = raw3.residue / (BigInt(lk) ** 3n);
    let t4 = raw4.residue / (BigInt(lk) ** 4n);
    for (let i = 0; i < expectedSig3 + 1; i++) {
      digs3.push(Number(t3 % BigInt(lk)));
      digs4.push(Number(t4 % BigInt(lk)));
      t3 /= BigInt(lk);
      t4 /= BigInt(lk);
    }
    assert.deepStrictEqual(
      digs3.slice(0, expectedSig3),
      digs4.slice(0, expectedSig3),
      `Zone 2 digits were not frozen for L_${k}`
    );
    assert.notStrictEqual(
      digs3[expectedSig3],
      digs4[expectedSig3],
      `Zone 3 first digit failed to innovate at boundary ${3 + expectedSig3} for L_${k}`
    );
    assert.strictEqual(res3.v3Digits[0].digit, digs3[expectedSig3]);
  }
});

// 5. High-precision unbounded 2,500-digit & large-k tower checks
check('Evaluates 2,500 digits (unbounded D) and large base k=30 & k=90 cleanly', () => {
  const res2500 = evaluateTowerV3({
    tower: [24, 0, 0, 0],
    adicKind: 'g',
    baseIndex: 7,
    numDigits: 2500
  });
  assert.strictEqual(res2500.v3Digits.length, 2500);
  const checkSlice = towerMathAPI.gAdic([24, 0, 0, 0], 7, res2500.v3Start + 30);
  assert.deepStrictEqual(
    res2500.v3Digits.slice(0, 30).map((d) => d.digit),
    checkSlice.digits.slice(res2500.v3Start, res2500.v3Start + 30).map(Number)
  );

  const resLargeK = evaluateTowerV3({
    tower: [90, 0],
    adicKind: 'g',
    baseIndex: 90,
    numDigits: 12
  });
  assert.strictEqual(resLargeK.v3Digits.length, 12);
  assert.ok(resLargeK.v3Digits.every((d) => Number.isFinite(d.normalized) && d.normalized >= 0 && d.normalized <= 1));
});

// 6. Base-2 bit length estimation
check('Computes exact and power-tower Base-2 bit lengths across tower depths', () => {
  const b1 = evaluateTowerV3({ tower: [24], adicKind: 'g', baseIndex: 4, numDigits: 8 });
  const b2 = evaluateTowerV3({ tower: [24, 0], adicKind: 'g', baseIndex: 4, numDigits: 8 });
  const b4 = evaluateTowerV3({ tower: [24, 0, 0, 0], adicKind: 'g', baseIndex: 4, numDigits: 8 });
  assert.strictEqual(b1.bitLengthLabel, '16 bits');
  assert.strictEqual(b2.bitLengthLabel, '32,190 bits');
  assert.ok(b4.bitLengthLabel.startsWith('~2^(2^'), `Unexpected 4-tower bit label: ${b4.bitLengthLabel}`);
});

console.log(`\nALL ${passed} TOWER ADIC V3 ENGINE TESTS PASSED!`);
