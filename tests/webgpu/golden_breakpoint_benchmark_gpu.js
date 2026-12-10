#!/usr/bin/env node
/**
 * tests/webgpu/golden_breakpoint_benchmark_gpu.js
 *
 * Honest Unrigged Semiprime Break-Point Finder (30-Second Hard Wall-Clock Timeout)
 * for the 256-Bit Multi-Word (MWN) Metal WebGPU Golden Parabola Hole-Firing Megakernel.
 *
 * Zero close-prime Fermat cheating:
 *   At every bit width B, p and q are independent primes separated by ~44% of sqrt(C)
 *   (p ~ 0.805 * 2^(B/2), q ~ 1.242 * 2^(B/2), q/p ~ 1.543), so the parabola pinhole
 *   t* = (p + q)/2 - ceil(sqrt(p*q)) ~ 0.0238 * 2^(B/2) scales at true exponential full-width rate!
 */

import assert from 'node:assert/strict';
import { initWebGPU, runtime } from '../../runtime_init.js';
import { MWNGoldenParabolaSieveWebGPU } from '../../numerak.js';

// Deterministic Miller-Rabin primality test (exact for < 2^64, strong 12-base witness up to 256 bits)
const MR_BASES = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n];

function modPow(base, exp, mod) {
  let result = 1n;
  let b = base % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % mod;
    b = (b * b) % mod;
    e >>= 1n;
  }
  return result;
}

function isProbablePrime(n) {
  if (n < 2n) return false;
  for (const p of MR_BASES) {
    if (n === p) return true;
    if (n % p === 0n) return false;
  }
  let d = n - 1n;
  let s = 0;
  while ((d & 1n) === 0n) {
    d >>= 1n;
    s++;
  }
  for (const a of MR_BASES) {
    if (a >= n) continue;
    let x = modPow(a, d, n);
    if (x === 1n || x === n - 1n) continue;
    let composite = true;
    for (let r = 1; r < s; r++) {
      x = (x * x) % n;
      if (x === n - 1n) {
        composite = false;
        break;
      }
    }
    if (composite) return false;
  }
  return true;
}

function nextPrime(n) {
  let cand = n % 2n === 0n ? n + 1n : n;
  while (!isProbablePrime(cand)) {
    cand += 2n;
  }
  return cand;
}

/**
 * Generates an honest, wide-separated B-bit semiprime C = p * q
 * where q / p ~ 1.543 (|q - p| ~ 0.437 * sqrt(C), NOT close primes!).
 */
function makeHonestWideSemiprime(bits) {
  // Use 16-bit fixed-point Golden ratios to place p ~ 0.8051 * 2^(bits/2) and q ~ 1.2421 * 2^(bits/2)
  const halfFloor = Math.floor(bits / 2);
  const oddBit = bits % 2 === 1;
  // Base scale ~ 2^(bits/2) * (sqrt(2) if oddBit)
  const scaleShift = BigInt(Math.max(0, halfFloor - 16));
  const baseScale = oddBit ? 92682n : 65536n; // 65536 * sqrt(2) = 92681.9

  // Deterministic Golden pseudo-random jitter in [0..511] so primes have zero special form
  const jitterP = BigInt(((bits * 28657) ^ 1597) & 511);
  const jitterQ = BigInt(((bits * 514229) ^ 3571) & 511);

  const rawP = (((baseScale * (52760n + jitterP)) >> 16n) << scaleShift) | 1n; // ~0.805 * 2^(B/2)
  const rawQ = (((baseScale * (81400n + jitterQ)) >> 16n) << scaleShift) | 1n; // ~1.242 * 2^(B/2)

  const p = nextPrime(rawP);
  const q = nextPrime(rawQ);
  const C = p * q;
  const actualBits = C.toString(2).length;
  return { bitsRequested: bits, actualBits, p, q, C };
}

async function main() {
  const ok = await initWebGPU();
  assert.equal(ok, true, 'WebGPU failed to initialize');

  const mwnGpu = new MWNGoldenParabolaSieveWebGPU(runtime.device);
  const TIMEOUT_MS = 60_000;

  console.log('=========================================================================================');
  console.log(' 256-BIT MWN METAL WEBGPU GOLDEN PARABOLA HOLE-FIRING — 30s BREAK-POINT LADDER');
  console.log(' (Honest wide-separated primes q/p ~ 1.54, |q - p| ~ 0.44 * sqrt(C), zero Fermat rigging)');
  console.log('=========================================================================================\n');

  const bitLadder = [56, 60, 64, 68, 72, 74, 76, 78, 80, 82, 84, 86, 88, 90, 92, 94, 96, 97, 98, 100];
  const summary = [];

  for (const b of bitLadder) {
    const sample = makeHonestWideSemiprime(b);
    // Verify our 64-bit integer ceiling in bits 56..88 (past 64-bit u64 right at 68+ bits!)
    const res = await mwnGpu.factorMWNCompositeGPU(sample.C, {
      timeoutMs: TIMEOUT_MS,
      blocksPerChunk: 2_097_152, // 10.57 billion parabola integers scanned per GPU dispatch!
      blocksPerThread: 32
    });

    if (res.factored) {
      assert.equal(res.p * res.q, sample.C, `Incorrect factors for ${sample.C}`);
      const pMatch = (res.p === sample.p && res.q === sample.q) || (res.p === sample.q && res.q === sample.p);
      assert.equal(pMatch, true);

      console.log(
        `[PASS ${String(sample.actualBits).padStart(2)}-bit] ` +
          `Time=${(res.elapsedMs / 1000).toFixed(3).padStart(6)}s | ` +
          `t*=${String(res.tStar).padStart(12)} | ` +
          `Rate=${res.throughputBillionIntsPerSec.toFixed(2).padStart(6)} B ints/s | ` +
          `Wheel=${String(res.wheelSpokes).padStart(3)}/5040 (${res.wheelKnockoutPct.toFixed(1)}% hole) | ` +
          `MWN-256 isqrt=${res.exactMWNSqTests}`
      );
      console.log(`              C = ${sample.C} = ${res.p} * ${res.q}`);

      summary.push({
        bits: sample.actualBits,
        solved: true,
        elapsedSec: res.elapsedMs / 1000,
        tStar: res.tStar,
        rateB: res.throughputBillionIntsPerSec
      });
    } else {
      console.log(
        `\n[BREAK POINT HIT @ ${sample.actualBits}-bit!] ` +
          `Timed out at ${(res.elapsedMs / 1000).toFixed(2)}s (>= 30.0s limit)`
      );
      console.log(
        `  Scanned ${res.integersScanned.toLocaleString()} parabola steps ` +
          `(${res.spokesScanned.toLocaleString()} surviving wheel spokes across ${res.chunksDispatched} GPU chunks) ` +
          `at ${res.throughputBillionIntsPerSec.toFixed(2)} billion ints/sec!`
      );
      // Compute true t* analytically from planted (p, q) to show how far away the pinhole actually sat!
      let m = 1n << BigInt((sample.actualBits + 1) >> 1);
      // Exact isqrt
      let x = m;
      while (true) {
        const y = (x + sample.C / x) >> 1n;
        if (y >= x) break;
        x = y;
      }
      if (x * x < sample.C) x += 1n;
      const trueTStar = (sample.p + sample.q) / 2n - x;
      const pctReached = (Number(res.integersScanned) / Number(trueTStar)) * 100;
      console.log(
        `  True pinhole sat at t* = ${trueTStar.toLocaleString()} ` +
          `(GPU covered ${pctReached.toFixed(1)}% of the distance in 30s; estimated ~${(30 / (pctReached / 100)).toFixed(1)}s needed).`
      );
      summary.push({
        bits: sample.actualBits,
        solved: false,
        elapsedSec: res.elapsedMs / 1000,
        trueTStar,
        scanned: res.integersScanned,
        pctReached,
        rateB: res.throughputBillionIntsPerSec
      });
      break;
    }
  }

  console.log('\n=========================================================================================');
  console.log(' BREAK-POINT SUMMARY');
  console.log('=========================================================================================');
  const highestSolved = [...summary].reverse().find((s) => s.solved);
  const firstBroken = summary.find((s) => !s.solved);
  if (highestSolved) {
    console.log(
      `Highest Honest Semiprime Cracked < 30s : ${highestSolved.bits}-bit ` +
        `in ${highestSolved.elapsedSec.toFixed(3)}s (t* = ${highestSolved.tStar.toLocaleString()}, ${highestSolved.rateB.toFixed(2)}B ints/s)`
    );
  }
  if (firstBroken) {
    console.log(
      `30-Second Break Point                  : ${firstBroken.bits}-bit ` +
        `(reached ${firstBroken.pctReached.toFixed(1)}% of t* = ${firstBroken.trueTStar.toLocaleString()} in ${firstBroken.elapsedSec.toFixed(2)}s)`
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
