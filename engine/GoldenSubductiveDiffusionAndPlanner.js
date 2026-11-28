import { GoldenDorf } from './GoldenDorf.js';
import { GoldenIntRNG } from '../deep_learning/GoldenBoltzmann.js';
import { PHI } from '../codec/GoldenLogBridge.js';

/**
 * Discrete Subductive Golden Diffusion & Ultrametric G_k-Adic Active-Inference Tree Planner.
 *
 *  1. Forward Subductive Diffusion (`diffuseSubductive`): stochastically splits Fibonacci indices
 *     F_n -> F_{n-1} + F_{n-2} down the Zeckendorf lattice, spreading sparse peaks into dense
 *     multi-scale step clouds while conserving exact algebraic mass (or controlled noise injection).
 *  2. Reverse Superductive Denoising (`sampleReverseDiffusion`): coalesces split step clouds
 *     F_{n-1} + F_{n-2} -> F_n and removes small noise quanta via G_k-adic prior attraction.
 *  3. Ultrametric G_k-Adic Tree Metric (`gValuation`, `lcaTreeMetric`, `planUltrametricTree`):
 *     d_k(x, y) = phi^{-v_{F_k}(x - y)} satisfies the strong ultrametric inequality
 *     d_k(x, z) <= max(d_k(x, y), d_k(y, z)), guiding branch-and-bound active-inference search.
 */

export function fibRadixBigInt(k) {
  const idx = Math.max(3, k | 0); // k >= 3 ensures F_k >= 2
  let a = 1n;
  let b = 1n;
  for (let i = 3; i <= idx; i++) {
    const c = a + b;
    a = b;
    b = c;
  }
  return b;
}

/**
 * Exact G_k-adic valuation v_{F_k}(value): largest integer exponent r >= 0 such that (F_k)^r divides |value|.
 * Returns `Infinity` when `value == 0`.
 */
export function gValuation(value, k = 5) {
  let v = typeof value === 'bigint' ? value : BigInt(Math.trunc(value));
  if (v === 0n) return Infinity;
  if (v < 0n) v = -v;
  const radix = fibRadixBigInt(k); // Default k = 5 => F_5 = 5
  let exp = 0;
  while (v % radix === 0n) {
    v /= radix;
    exp += 1;
  }
  return exp;
}

/**
 * Ultrametric G_k-adic Lowest-Common-Ancestor tree distance:
 *   d_k(x, y) = 0 if x == y else phi^{-gValuation(x - y, k)}.
 * Satisfies strong ultrametricity: d_k(x, z) <= max(d_k(x, y), d_k(y, z)).
 */
export function lcaTreeMetric(x, y, k = 5) {
  const bx = typeof x === 'bigint' ? x : BigInt(Math.trunc(x));
  const by = typeof y === 'bigint' ? y : BigInt(Math.trunc(y));
  if (bx === by) return 0;
  const val = gValuation(bx - by, k);
  return Math.pow(PHI, -val);
}

/**
 * Forward Subductive Golden Diffusion over `t` steps.
 * Takes a BigInt, Number, GoldenDorf, or array of Fibonacci indices and iteratively splits
 * active indices n >= 4 into (n - 1, n - 2) with optional integer noise quanta.
 */
export function diffuseSubductive(planState, steps = 3, {
  seed = 89,
  splitProbPct = 75,
  noiseQuanta = 0
} = {}) {
  const rng = new GoldenIntRNG(seed);
  let indices;
  let baseValue;

  if (planState instanceof GoldenDorf) {
    baseValue = planState.getBigIntValue();
    indices = [...planState.getRoots()];
  } else if (Array.isArray(planState)) {
    indices = [...planState];
    baseValue = GoldenDorf.decodeZeckendorf(indices);
  } else {
    baseValue = BigInt(planState);
    indices = GoldenDorf.factorIntegerToZeckendorf(baseValue < 0n ? -baseValue : baseValue);
  }

  const splitTrace = [];
  let current = [...indices];

  for (let t = 0; t < steps; t++) {
    const next = [];
    let splitsThisStep = 0;
    for (const idx of current) {
      if (idx >= 4 && rng.nextMod(100) < splitProbPct) {
        next.push(idx - 1);
        next.push(idx - 2 === 1 ? 2 : idx - 2);
        splitsThisStep += 1;
      } else {
        next.push(idx);
      }
    }
    for (let q = 0; q < noiseQuanta; q++) {
      next.push(2 + rng.nextMod(3)); // Small high-frequency F_2..F_4 dust
    }
    splitTrace.push(splitsThisStep);
    current = next;
  }

  return {
    diffusedIndices: current,
    termCount: current.length,
    conservedMass: noiseQuanta === 0 ? GoldenDorf.decodeZeckendorf(current) === (baseValue < 0n ? -baseValue : baseValue) : false,
    splitTrace
  };
}

/**
 * Reverse Superductive Denoising Sampler.
 * Collapses subducted index clouds back to canonical minimal Zeckendorf roots via
 * `GoldenDorf.reduceZeckendorf` and optionally snaps onto the closest G_k-adic prior anchor.
 */
export function sampleReverseDiffusion(diffusedOrIndices, {
  priorAnchors = null,
  k = 5
} = {}) {
  const rawIndices = Array.isArray(diffusedOrIndices)
    ? diffusedOrIndices
    : diffusedOrIndices.diffusedIndices;
  const canonicalRoots = GoldenDorf.reduceZeckendorf(rawIndices);
  let value = GoldenDorf.decodeZeckendorf(canonicalRoots);

  if (Array.isArray(priorAnchors) && priorAnchors.length > 0) {
    let bestAnchor = BigInt(priorAnchors[0]);
    let bestDist = lcaTreeMetric(value, bestAnchor, k);
    let bestArchimedean = value >= bestAnchor ? value - bestAnchor : bestAnchor - value;

    for (let i = 1; i < priorAnchors.length; i++) {
      const cand = BigInt(priorAnchors[i]);
      const d = lcaTreeMetric(value, cand, k);
      const arch = value >= cand ? value - cand : cand - value;
      if (d < bestDist - 1e-12 || (Math.abs(d - bestDist) <= 1e-12 && arch < bestArchimedean)) {
        bestDist = d;
        bestArchimedean = arch;
        bestAnchor = cand;
      }
    }
    value = bestAnchor;
    return {
      roots: GoldenDorf.factorIntegerToZeckendorf(value < 0n ? -value : value),
      value,
      ultrametricDistance: bestDist
    };
  }

  return { roots: canonicalRoots, value, ultrametricDistance: 0 };
}

/**
 * Active-Inference Ultrametric Branch-and-Bound Tree Planner.
 * Finds a minimal-expected-free-energy action trajectory from `startState` to `goalState`
 * using candidate integer transitions `actions` guided by `lcaTreeMetric(s, goalState, k)`.
 */
export function planUltrametricTree(startState, goalState, actions = [1n, -1n, 5n, -5n, 25n, -25n], {
  k = 5,
  stepPenalty = 0.01,
  maxExpansions = 512
} = {}) {
  const start = BigInt(startState);
  const goal = BigInt(goalState);
  const actBig = actions.map((a) => BigInt(a));

  if (start === goal) {
    return { reached: true, path: [start], actionsTaken: [], expansions: 0, finalDistance: 0 };
  }

  // Priority queue ordered by Expected Free Energy G = d_k(s, goal) + 1e-6 * |s - goal| + stepPenalty * depth
  const open = [
    {
      state: start,
      path: [start],
      actionsTaken: [],
      efe: lcaTreeMetric(start, goal, k)
    }
  ];
  const visited = new Map([[start, 0]]);
  let bestNode = open[0];
  let expansions = 0;

  while (open.length > 0 && expansions < maxExpansions) {
    open.sort((a, b) => a.efe - b.efe);
    const cur = open.shift();
    expansions += 1;

    if (cur.state === goal) {
      return {
        reached: true,
        path: cur.path,
        actionsTaken: cur.actionsTaken,
        expansions,
        finalDistance: 0
      };
    }

    const nextDepth = cur.actionsTaken.length + 1;
    for (const delta of actBig) {
      const nxt = cur.state + delta;
      const prevDepth = visited.get(nxt);
      if (prevDepth !== undefined && prevDepth <= nextDepth) continue;
      visited.set(nxt, nextDepth);

      const dUltra = lcaTreeMetric(nxt, goal, k);
      const archScale = Number(nxt >= goal ? nxt - goal : goal - nxt) * 1e-6;
      const efe = dUltra + archScale + stepPenalty * nextDepth;
      const node = {
        state: nxt,
        path: [...cur.path, nxt],
        actionsTaken: [...cur.actionsTaken, delta],
        efe
      };
      if (dUltra < lcaTreeMetric(bestNode.state, goal, k)) {
        bestNode = node;
      }
      open.push(node);
    }
  }

  return {
    reached: bestNode.state === goal,
    path: bestNode.path,
    actionsTaken: bestNode.actionsTaken,
    expansions,
    finalDistance: lcaTreeMetric(bestNode.state, goal, k)
  };
}
    
