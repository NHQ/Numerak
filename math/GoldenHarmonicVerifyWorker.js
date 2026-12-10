/**
 * GoldenHarmonicVerifyWorker.js
 *
 * Persistent multi-core CPU worker thread for:
 *  1. Parallel SIQS G-Tower Macro-Hole Initialization (`prep_hole`): populates `baseR1`,
 *     `baseR2`, `deltas`, and `polyMetaF32` directly into zero-copy `SharedArrayBuffer`
 *     ring slots across multiple cores in parallel (zero main-thread blocking!).
 *  2. Parallel 2-Phase Candidate Verification (`verify_slice`): scans backward-shifted
 *     Gray-code roots and performs exact BigInt `Q(t)` trial division concurrently
 *     underneath Metal WebGPU multi-hole dispatches.
 */

import { parentPort } from 'node:worker_threads';

function ctz32(v) {
  return 31 - Math.clz32(v & -v);
}

function gcdBig(a, b) {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

/**
 * Fast pure-32-bit V8 SMI extended Euclidean modular inverse `a^{-1} mod m` (`gcd(a, m) == 1`).
 * ~2.5x faster than binary exponentiation `a^(m-2) mod m` because average iterations ~ 0.843 * ln(m).
 */
function invMod32(a, m) {
  let t = 0;
  let newT = 1;
  let r = m;
  let newR = a;
  while (newR !== 0) {
    const q = (r / newR) | 0;
    const tmpT = t - q * newT;
    t = newT;
    newT = tmpT;
    const tmpR = r - q * newR;
    r = newR;
    newR = tmpR;
  }
  return t < 0 ? t + m : t;
}

function bigIntScaledFloat(vBig, shiftBits) {
  if (vBig === 0n) return 0.0;
  const sign = vBig < 0n ? -1.0 : 1.0;
  const mag = vBig < 0n ? -vBig : vBig;
  const bLen = mag.toString(2).length;
  const drop = Math.max(0, bLen - 52);
  const mant = Number(mag >> BigInt(drop));
  return sign * mant * Math.pow(2, drop - shiftBits);
}

// Persistent per-composite state inside worker
let cBig = 0n;
let nBig = 0n;
let halfWidth = 0;
let pMaxBig = 0n;
let K = 0;
let sieveSize = 0;
let polysPerHole = 1;
let numFlips = 0;
let normShift = 0;
let halfShift = 0;
let twoBScale = 1.0;
let nNorm = 0.0;
let normLnOffset = 0.0;

let primes = null;
let primeLog2Scaled = null;
let sieveModuli = null;
let sieveSqrt = null;
let ringViews = null;

const hitScratch = new Int32Array(256);
const activeFlipRows = new Int32Array(24);
const qRemScratch = new Int32Array(24);
const prefScratch = new Int32Array(24);

parentPort.on('message', (msg) => {
  if (msg.type === 'init_sieve') {
    cBig = BigInt(msg.cBigStr);
    nBig = BigInt(msg.nBigStr);
    halfWidth = msg.halfWidth;
    pMaxBig = BigInt(msg.pMax);
    K = msg.K;
    sieveSize = msg.sieveSize;
    polysPerHole = msg.polysPerHole;
    numFlips = msg.numFlips;
    normShift = msg.normShift;
    halfShift = normShift >>> 1;
    twoBScale = Math.pow(2, -halfShift);
    nNorm = msg.nNorm;
    normLnOffset = msg.normLnOffset;

    primes = new Int32Array(msg.primesSAB, 0, K);
    primeLog2Scaled = new Uint16Array(msg.log2SAB, 0, K);
    sieveModuli = new Int32Array(msg.sieveModuliSAB, 0, sieveSize);
    sieveSqrt = new Int32Array(msg.sieveSqrtSAB, 0, sieveSize);

    ringViews = msg.ringSABs.map((s) => ({
      baseR1: new Int32Array(s.baseR1SAB),
      baseR2: new Int32Array(s.baseR2SAB),
      deltas: new Int32Array(s.deltasSAB),
      polyMetaF32: new Float32Array(s.polyMetaSAB),
      hits: new Uint32Array(s.hitsSAB)
    }));

    parentPort.postMessage({ type: 'init_ack', jobId: msg.jobId });
    return;
  }

  if (msg.type === 'prep_hole') {
    const { jobId, slotIdx, hIdx, aFactorIndices } = msg;
    const slot = ringViews[slotIdx];
    const baseR1Out = slot.baseR1;
    const baseR2Out = slot.baseR2;
    const deltasOut = slot.deltas;
    const polyMetaF32 = slot.polyMetaF32;

    const r = aFactorIndices.length;
    const qList = new Array(r);
    const towerSet = new Set(aFactorIndices);
    let A = 1n;
    for (let m = 0; m < r; m++) {
      const q = primes[aFactorIndices[m]];
      qList[m] = q;
      A *= BigInt(q);
    }

    const gammaList = new Int32Array(r);
    const twoBTermStrs = new Array(numFlips);
    const twoBmScaled = new Array(numFlips);
    let B0 = 0n;

    for (let m = 0; m < r; m++) {
      const q = qList[m];
      const tRoot = sieveSqrt[aFactorIndices[m]];
      const Am = A / BigInt(q);
      const amModQ = Number(Am % BigInt(q));
      const invAm = invMod32(amModQ, q);
      let gamma = (tRoot * invAm) % q;
      if (gamma > q >>> 1) gamma = q - gamma;
      gammaList[m] = gamma;
      const Bm = Am * BigInt(gamma);
      B0 += Bm;
      if (m >= 1) {
        const twoBm = Bm << 1n;
        twoBTermStrs[m - 1] = twoBm.toString();
        twoBmScaled[m - 1] = bigIntScaledFloat(twoBm, halfShift);
      }
    }

    const holeBaseOff = hIdx * sieveSize;
    const holeDeltaBase = hIdx * numFlips * sieveSize;

    baseR1Out[holeBaseOff + 0] = (1 ^ Number(B0 & 1n) ^ (halfWidth & 1)) & 1;
    baseR2Out[holeBaseOff + 0] = -1;
    for (let b = 0; b < numFlips; b++) {
      deltasOut[holeDeltaBase + b * sieveSize + 0] = 0;
    }

    for (let i = 1; i < sieveSize; i++) {
      if (i < K && towerSet.has(i)) {
        baseR1Out[holeBaseOff + i] = -1;
        baseR2Out[holeBaseOff + i] = -1;
        for (let b = 0; b < numFlips; b++) {
          deltasOut[holeDeltaBase + b * sieveSize + i] = 0;
        }
        continue;
      }

      const mod = sieveModuli[i];
      const s = sieveSqrt[i];
      const hwMod = halfWidth < mod ? halfWidth : halfWidth % mod;

      let aMod = 1;
      for (let m = 0; m < r; m++) {
        const qr = qList[m] < mod ? qList[m] : qList[m] % mod;
        qRemScratch[m] = qr;
        aMod = (aMod * qr) % mod;
      }

      const invA = invMod32(aMod, mod);

      let b0Mod = 0;
      let prefix = 1;
      for (let m = 0; m < r; m++) {
        prefScratch[m] = prefix;
        prefix = (prefix * qRemScratch[m]) % mod;
      }
      let suffix = 1;
      for (let m = r - 1; m >= 0; m--) {
        const amMod = (prefScratch[m] * suffix) % mod;
        suffix = (suffix * qRemScratch[m]) % mod;
        const gMod = gammaList[m] < mod ? gammaList[m] : gammaList[m] % mod;
        const bmMod = (amMod * gMod) % mod;
        b0Mod += bmMod;
        if (b0Mod >= mod) b0Mod -= mod;

        if (m >= 1) {
          let twoBmMod = bmMod << 1;
          if (twoBmMod >= mod) twoBmMod -= mod;
          deltasOut[holeDeltaBase + (m - 1) * sieveSize + i] = (twoBmMod * invA) % mod;
        }
      }

      const diff1 = s >= b0Mod ? s - b0Mod : s - b0Mod + mod;
      let negS = mod - s;
      if (negS === mod) negS = 0;
      const diff2 = negS >= b0Mod ? negS - b0Mod : negS - b0Mod + mod;

      const t1 = (diff1 * invA) % mod;
      const t2 = (diff2 * invA) % mod;
      let o1 = t1 + hwMod;
      if (o1 >= mod) o1 -= mod;
      let o2 = t2 + hwMod;
      if (o2 >= mod) o2 -= mod;

      baseR1Out[holeBaseOff + i] = o1;
      baseR2Out[holeBaseOff + i] = o2 === o1 ? -1 : o2;
    }

    const aNorm = bigIntScaledFloat(A, normShift);
    const bScaled0 = bigIntScaledFloat(B0, halfShift);
    const invARaw = 1.0 / bigIntScaledFloat(A, 0);

    let bScaled = bScaled0;
    const metaHoleBase = hIdx * polysPerHole * 4;
    polyMetaF32[metaHoleBase + 0] = aNorm;
    polyMetaF32[metaHoleBase + 1] = 2.0 * bScaled * twoBScale;
    polyMetaF32[metaHoleBase + 2] = (bScaled * bScaled - nNorm) * invARaw;
    polyMetaF32[metaHoleBase + 3] = normLnOffset;

    for (let v = 1; v < polysPerHole; v++) {
      const b = ctz32(v);
      const gray = v ^ (v >>> 1);
      if (((gray >>> b) & 1) === 1) {
        bScaled -= twoBmScaled[b];
      } else {
        bScaled += twoBmScaled[b];
      }
      const mOff = metaHoleBase + v * 4;
      polyMetaF32[mOff + 0] = aNorm;
      polyMetaF32[mOff + 1] = 2.0 * bScaled * twoBScale;
      polyMetaF32[mOff + 2] = (bScaled * bScaled - nNorm) * invARaw;
      polyMetaF32[mOff + 3] = normLnOffset;
    }

    parentPort.postMessage({
      type: 'prep_done',
      jobId,
      hIdx,
      holeMeta: {
        AStr: A.toString(),
        B0Str: B0.toString(),
        twoBTermStrs,
        aFactorIndices,
        qList,
        aNorm,
        bScaled0,
        twoBmScaled,
        nNorm,
        invARaw,
        twoBScale,
        normShift
      }
    });
    return;
  }

  if (msg.type === 'verify_slice') {
    const {
      jobId,
      slotIdx,
      startHit,
      endHit,
      holesMeta,
      lpBoundStr,
      lpMaxBits64
    } = msg;

    const lpBoundBig = BigInt(lpBoundStr);
    const slot = ringViews[slotIdx];
    const baseR1 = slot.baseR1;
    const baseR2 = slot.baseR2;
    const deltas = slot.deltas;
    const hits = slot.hits;

    const parsedHoles = holesMeta.map((hm) => ({
      A: BigInt(hm.AStr),
      B0: BigInt(hm.B0Str),
      twoBTerms: hm.twoBTermStrs.map((s) => BigInt(s)),
      aFactorIndices: hm.aFactorIndices,
      qListBig: hm.qList.map((q) => BigInt(q)),
      aNorm: hm.aNorm,
      bScaled0: hm.bScaled0,
      twoBmScaled: hm.twoBmScaled,
      nNorm: hm.nNorm,
      invARaw: hm.invARaw,
      twoBScale: hm.twoBScale,
      normShift: hm.normShift
    }));

    const polyBigCache = new Map();

    let phaseAPassed = 0;
    let directFactorStr = null;
    const relations = [];

    for (let hIdx = startHit; hIdx < endHit; hIdx++) {
      const polyIdx = hits[hIdx * 3 + 0];
      const winIdx = hits[hIdx * 3 + 1];
      const packedScore = hits[hIdx * 3 + 2];

      const holeIdx = Math.floor(polyIdx / polysPerHole);
      const v = polyIdx - holeIdx * polysPerHole;
      const gray = v ^ (v >>> 1);
      const hole = parsedHoles[holeIdx];

      const holeBaseOff = holeIdx * sieveSize;
      const holeDeltaBase = holeIdx * numFlips * sieveSize;

      let nActive = 0;
      let g = gray;
      let bScaled = hole.bScaled0;
      while (g !== 0) {
        const b = ctz32(g);
        g &= g - 1;
        activeFlipRows[nActive++] = holeDeltaBase + b * sieveSize;
        bScaled -= hole.twoBmScaled[b];
      }

      const tNum = winIdx - halfWidth;
      const twoBNorm = 2.0 * bScaled * hole.twoBScale;
      const dNorm = (bScaled * bScaled - hole.nNorm) * hole.invARaw;
      const qTermA = hole.aNorm * tNum * tNum;
      const qScaled = qTermA + twoBNorm * tNum + dNorm;
      const maxMag = Math.abs(qTermA) + Math.abs(dNorm);

      let nHit = 0;
      let log2Sum64 = 0;

      if (nActive === 0) {
        for (let i = 0; i < K; i++) {
          const br1 = baseR1[holeBaseOff + i];
          if (br1 < 0) continue;
          const p = primes[i];
          const remIdx = winIdx < p ? winIdx : winIdx % p;
          if (remIdx === br1 || remIdx === baseR2[holeBaseOff + i]) {
            if (nHit < 256) hitScratch[nHit++] = i;
            log2Sum64 += primeLog2Scaled[i];
          }
        }
      } else {
        for (let i = 0; i < K; i++) {
          const br1 = baseR1[holeBaseOff + i];
          if (br1 < 0) continue;
          let shift = 0;
          for (let f = 0; f < nActive; f++) {
            shift += deltas[activeFlipRows[f] + i];
          }
          const p = primes[i];
          const targetBr = (winIdx + (p << 4) - shift) % p;
          if (targetBr === br1 || targetBr === baseR2[holeBaseOff + i]) {
            if (nHit < 256) hitScratch[nHit++] = i;
            log2Sum64 += primeLog2Scaled[i];
          }
        }
      }

      if (Math.abs(qScaled) > 1e-5 * maxMag && Math.abs(qScaled) > 0) {
        const approxQtBits64 = Math.round((Math.log2(Math.abs(qScaled)) + hole.normShift) * 64);
        if (log2Sum64 + lpMaxBits64 + 1536 < approxQtBits64) {
          continue;
        }
      }

      phaseAPassed++;

      let bd = polyBigCache.get(polyIdx);
      if (!bd) {
        let B = hole.B0;
        let gm = gray;
        while (gm !== 0) {
          const b = ctz32(gm);
          gm &= gm - 1;
          B -= hole.twoBTerms[b];
        }
        const D = (B * B - nBig) / hole.A;
        bd = { B, D };
        polyBigCache.set(polyIdx, bd);
      }

      const tBig = BigInt(tNum);
      const Qt = hole.A * tBig * tBig + 2n * bd.B * tBig + bd.D;
      if (Qt === 0n) {
        const gFactor = gcdBig(hole.A * tBig + bd.B, cBig);
        if (gFactor > 1n && gFactor < cBig) {
          directFactorStr = gFactor.toString();
          break;
        }
        continue;
      }

      const sign = Qt < 0n ? 1 : 0;
      let rem = Qt < 0n ? -Qt : Qt;
      const expPairs = [];

      const qListBig = hole.qListBig;
      const aFactorIndices = hole.aFactorIndices;
      for (let m = 0; m < qListBig.length; m++) {
        const qBig = qListBig[m];
        let e = 1;
        while (rem % qBig === 0n) {
          rem /= qBig;
          e++;
        }
        expPairs.push([aFactorIndices[m], e]);
      }

      if (rem > 1n) {
        for (let h = 0; h < nHit; h++) {
          const i = hitScratch[h];
          const pBig = BigInt(primes[i]);
          let e = 0;
          while (rem % pBig === 0n) {
            rem /= pBig;
            e++;
          }
          if (e > 0) {
            expPairs.push([i, e]);
            if (rem === 1n) break;
          }
        }
      }

      if (rem > lpBoundBig) continue;

      if (rem === 1n || rem > pMaxBig) {
        const uModC = ((hole.A * tBig + bd.B) % cBig + cBig) % cBig;
        relations.push({
          kind: rem === 1n ? 1 : 2,
          remStr: rem === 1n ? '' : rem.toString(),
          uModCStr: uModC.toString(),
          sign,
          expPairs,
          packedScore
        });
      }
    }

    parentPort.postMessage({
      type: 'verify_done',
      jobId,
      phaseAPassed,
      directFactorStr,
      relations
    });
  }
});
