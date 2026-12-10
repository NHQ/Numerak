#!/usr/bin/env node
/**
 * tests/webgpu/golden_harmonic_subexp_breakpoint_gpu.js
 *
 * Sub-Exponential L_C[1/2] 30-Second Break-Point Climb for `GoldenHarmonicLogSieveWebGPU`
 * (Base-H_i / Gloat Parallel L1-SRAM Harmonic Log-Sieve in the Least Reaches + 1LP + F_3-Adic GF(2)).
 *
 * Uses the EXACT SAME honest wide-separated semiprime generator (`q / p ~ 1.54`, `|q - p| ~ 0.44 * sqrt(C)`)
 * as `golden_breakpoint_benchmark_gpu.js`, starting right at the 99-bit semiprime that timed out
 * at 30.02s under direct single-pinhole hole-firing!
 */

import assert from 'node:assert/strict';
import { initWebGPU, runtime } from '../../runtime_init.js';
import { isProbablePrimeBig, GoldenHarmonicLogSieveWebGPU } from '../../numerak.js';

function nextPrime(n) {
  let cand = n % 2n === 0n ? n + 1n : n;
  while (!isProbablePrimeBig(cand)) cand += 2n;
  return cand;
}

function makeHonestWideSemiprime(bits) {
  const halfFloor = Math.floor(bits / 2);
  const oddBit = bits % 2 === 1;
  const scaleShift = BigInt(Math.max(0, halfFloor - 16));
  const baseScale = oddBit ? 92682n : 65536n;

  const jitterP = BigInt(((bits * 28657) ^ 1597) & 511);
  const jitterQ = BigInt(((bits * 514229) ^ 3571) & 511);

  const rawP = (((baseScale * (52760n + jitterP)) >> 16n) << scaleShift) | 1n;
  const rawQ = (((baseScale * (81400n + jitterQ)) >> 16n) << scaleShift) | 1n;

  const p = nextPrime(rawP);
  const q = nextPrime(rawQ);
  const C = p * q;
  const actualBits = C.toString(2).length;
  return { bitsRequested: bits, actualBits, p, q, C };
}

async function main() {
  const ok = await initWebGPU();
  assert.equal(ok, true, 'WebGPU failed to initialize');

  const sieve = new GoldenHarmonicLogSieveWebGPU(runtime.device);
  const TIMEOUT_MS = Number(process.argv[2] || 60_000);
  const START_B = Number(process.argv[3] || 189); // b = 189 -> 190-bit semiprime
  const timeoutSecStr = (TIMEOUT_MS / 1000).toFixed(1);

  console.log('===================================================================================================');
  console.log(` SUB-EXPONENTIAL L1-SRAM HARMONIC-GLOAT LOG-SIEVE — ${timeoutSecStr}s UNBOUNDED BREAK-POINT LADDER`);
  console.log(' (Starting directly at 190-bit and climbing unboundedly until hitting the wall-clock timeout!)');
  console.log('===================================================================================================\n');

  const summary = [];
  let b = START_B;

  while (true) {
    const sample = makeHonestWideSemiprime(b);
    const digits = sample.C.toString(10).length;
    const res = await sieve.factorSubExponentialGPU(sample.C, {
      timeoutMs: TIMEOUT_MS
    });

    if (res.factored) {
      assert.equal(res.p * res.q, sample.C);
      const match = (res.p === sample.p && res.q === sample.q) || (res.p === sample.q && res.q === sample.p);
      assert.equal(match, true);

      console.log(
        `[PASS ${String(sample.actualBits).padStart(3)}-bit (${String(digits).padStart(2)}d)] ` +
          `Time=${(res.elapsedMs / 1000).toFixed(3).padStart(6)}s | ` +
          `k=${String(res.ksMultiplier).padStart(3)} | ` +
          `GTower=${res.holesPerWave}xq^${res.towerOrder} (${res.polysPerWave}wg, Holes=${String(res.macroHolesFired).padStart(3)}) | ` +
          `FB=${String(res.factorBaseSize).padStart(5)} | ` +
          `Slack=${res.initialSlackOctaves.toFixed(2)}->${res.finalSlackOctaves.toFixed(2)} | ` +
          `Rels=${String(res.fullRelations).padStart(5)}/${res.factorBaseSize} (1LP=${res.lpMatches})`
      );
      console.log(
        `                     Overlapped(${res.workerThreads}w)=${res.timingBreakdownMs.setupMs}ms(prep)/${res.timingBreakdownMs.gpuMs}ms(gpu)/${res.timingBreakdownMs.verifyMs}ms(ver) | C = ${sample.C} = ${res.p} * ${res.q}`
      );

      summary.push({
        bits: sample.actualBits,
        digits,
        solved: true,
        elapsedSec: res.elapsedMs / 1000,
        ksMultiplier: res.ksMultiplier,
        towerOrder: res.towerOrder,
        macroHoles: res.macroHolesFired,
        fbSize: res.factorBaseSize,
        polys: res.polynomialsSieved,
        slotsM: res.slotsSieved / 1e6,
        rels: res.fullRelations,
        lpMatches: res.lpMatches
      });

      // +2 bits while < 30% of timeout, then +1 bit precision all the way to the exact break point!
      const ratio = res.elapsedMs / TIMEOUT_MS;
      const step = ratio < 0.15 ? 4 : ratio < 0.30 ? 2 : 1;
      b += step;
    } else {
      const pctRels = ((res.fullRelations / res.factorBaseSize) * 100).toFixed(1);
      console.log(
        `\n[NEW SUB-EXP BREAK POINT HIT @ ${sample.actualBits}-bit (${digits} decimal digits)!] ` +
          `Timed out at ${(res.elapsedMs / 1000).toFixed(2)}s (>= ${timeoutSecStr}s limit)`
      );
      console.log(
        `  Sieved ${res.polynomialsSieved} least-reaches parabolas (${(res.slotsSieved / 1e6).toFixed(1)}M slots, ` +
          `FB=${res.factorBaseSize}, pMax=${res.pMax}) -> collected ${res.fullRelations}/${res.factorBaseSize} ` +
          `smooth relations (${pctRels}% of F_3-adic nullspace threshold, including ${res.lpMatches} 1LP birthday collisions)!`
      );
      summary.push({
        bits: sample.actualBits,
        digits,
        solved: false,
        elapsedSec: res.elapsedMs / 1000,
        fbSize: res.factorBaseSize,
        rels: res.fullRelations,
        pctRels: Number(pctRels)
      });
      break;
    }
  }

  console.log('\n===================================================================================================');
  console.log(` SUB-EXPONENTIAL BREAK-POINT SUMMARY (${timeoutSecStr}s LIMIT)`);
  console.log('===================================================================================================');
  const highest = [...summary].reverse().find((s) => s.solved);
  const broken = summary.find((s) => !s.solved);
  if (highest) {
    console.log(
      `Highest Honest Semiprime Cracked < ${timeoutSecStr}s : ${highest.bits}-bit (${highest.digits} decimal digits) ` +
        `in ${highest.elapsedSec.toFixed(3)}s (only ${highest.slotsM.toFixed(1)}M least-reaches slots!)`
    );
  }
  if (broken) {
    console.log(
      `New ${timeoutSecStr}s Break Point                  : ${broken.bits}-bit (${broken.digits} decimal digits) ` +
        `— collected ${broken.rels}/${broken.fbSize} (${broken.pctRels}%) relations in ${broken.elapsedSec.toFixed(2)}s`
    );
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
