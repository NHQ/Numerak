# Golden State-Space CSP & Loop Synthesis API

Pure-integer constraint induction, factored Fibonacci state-word evaluation, equilibrium hotness cooling, and two-level recurrent logic synthesis exposed on `NumerakMathAPI` (`math.csp*`) and exported directly from `numerak.js` / `deep_learning/GoldenCSP.js`.

All methods currently run synchronously on CPU (`{ backend: 'cpu' }`, default) and accept `{ backend: 'cpu' | 'webgpu' }` so upcoming WebGPU MWN megakernel implementations slot in without signature changes.

For architectural background and benchmarks, see the [Golden State-Space Constraint Solver Whitepaper](/examples/csp-viz/guide) or open the [Interactive Visualizer](/examples/csp-viz/).

---

## State-Word Algebra (`F_50`, `F_25`, `F_2`)

Every `(node, channel)` pair packs three separated Fibonacci ordinal dimensions into one 64-bit unsigned integer (`BigInt`):

$$S(p, c) = \text{Fixed}(p, c) \cdot F_{50} + \text{Sampled}(p, c) \cdot F_{25} + \text{Ray}(p, c) \cdot F_{2}$$

### `math.cspPackStateWord(fixed, sampled, ray, options?)`
Packs integer `(fixed, sampled, ray)` coefficients into a single `BigInt` Golden state word.

### `math.cspDecodeStateWord(word, options?)`
Extracts `{ fixed, sampled, ray, collision, constants }` from a `BigInt` state word, where `collision` is the exact bilinear collision energy $C(p, c) = P(p, c) \cdot R(p, c)$ (`0n` when valid, `m * F_50 * F_2` on a fixed-piece collision).

### `math.cspEvaluateStateWords(numNodes, numChannels, peers, fixedSlots, options?)`
Evaluates live Golden state words across an entire board for a list of clamped `{ node, ch }` slots.

* **Returns:** `{ words, coolCounts, raySums, nodeCollisions, totalCollisionEnergy, conflictNodes }`.

---

## Zero-Backprop Constraint Induction

### `math.cspInduceBlindGraph(numNodes, validSequences, options?)`
Blind flat-token zero-co-occurrence inducer requiring zero geometric prior (no coordinates, rows, columns, or boxes). Two positions `(a, b)` receive an inhibitory peer ray iff they never hold the same channel value across `validSequences`.

* **Returns:** `{ peers, totalEdges }`.

### `math.cspExtractCliques(numNodes, peers, targetSize, options?)`
Blindly extracts all maximal cliques of size `targetSize` directly from an induced `peers` adjacency list (for example, recovering all 27 row/column/box cliques on $9 \times 9$ Sudoku or 48 cliques on $16 \times 16$ Hexadoku).

* **Returns:** `Array<Int32Array>`.

### `math.cspInduceRelations(examples, options?)`
Relational zero-co-occurrence inducer for cross-size zero-shot transfer. Each example provides `{ allNodes, activeSlots, relKey(a, b) }`.

* **Options:** `{ minOpportunities = 12, backend = 'cpu' }`.
* **Returns:** `{ forbidden: Set<string>, seenCount: number }`.

### `math.cspCompileProjection(numNodes, relKeyFn, forbiddenKeys, options?)`
Compiles an induced `forbiddenKeys` set into a sparse peer projection operator `{ peers, totalEdges }` for any target problem size.

### `math.cspBoardRayKey(r1, c1, r2, c2)`
Returns the size-invariant primitive integer ray direction `(dr/g, dc/g)` between two 2D board coordinates (used for zero-shot $8 \times 8 \to N \times N$ N-Queens transfer).

---

## Unified Solvers

### `math.cspSolve(problem, options?)`
Domain-agnostic pure-integer Golden State-Word CSP solver combining primal–dual equilibrium cooling, primal–dual MRV branching, a zero-allocation `BigUint64Array` undo trail, and a Fibonacci restart schedule.

* **`problem`:** `{ numNodes, numChannels, peers, cliques?, fixedSlots, mutableGroups }`.
* **Options:** `{ maxProbes = 20000, seed = 42, backend = 'cpu' }`.
* **Returns:** `{ solved, reason, probes, cooledRoot, ms, slots }`.

```js
import { NumerakMathAPI } from 'numerak';

const math = new NumerakMathAPI();
const { peers } = math.cspInduceBlindGraph(81, validBoards);
const cliques = math.cspExtractCliques(81, peers, 9);
const result = math.cspSolve(
  { numNodes: 81, numChannels: 9, peers, cliques, fixedSlots, mutableGroups },
  { maxProbes: 20000 }
);
```

### `math.cspSolveMaze(gridArr, size, options?)`
Solves an `size × size` grid maze (`'#'` wall, `' '` open, `'S'` start, `'G'` goal) via degree-2 dead-end cooling and uniform `+1` linear shortest-path wave resolution.

* **Returns:** `{ solved, reason, pathLength, cooledCells, path, cooledSet, words, ms }`.

---

## Two-Level Logic Pathway & Loop Synthesis

### `math.cspSynthesizeLogicLoop(task, options?)`
Synthesizes minimal gate-colored recurrent tiles (`'adder' | 'subtractor' | 'comparator'`) directly on an 8-step Loop State Board with zero 1-bit or carry/borrow supervision.

* **Options:** `{ maxSolutions = 4, backend = 'cpu' }`.
* **Returns:** `{ task, numGates, solutions, tested, ms }`.

### `math.cspEvaluateLogicLoop(pathway, A, B, options?)`
Executes any discovered pathway across an arbitrary zero-shot loop horizon (`bitWidth = 8, 16, 32, ...`) and returns per-step Golden state words, hidden state transitions `s[t]`, terminus `T[bitWidth]`, and collision count.

* **Options:** `{ bitWidth = 8, task = 'adder', backend = 'cpu' }`.
* **Returns:** `{ steps, outVal, expectedOut, terminus, expectedTerm, termMismatch, totalCollision, conflictSteps }`.

```js
const synth = math.cspSynthesizeLogicLoop('adder', { maxSolutions: 4 });
const trace32 = math.cspEvaluateLogicLoop(synth.solutions[0], 1000000, 234567, {
  bitWidth: 32,
  task: 'adder'
});
// trace32.outVal === 1234567n, trace32.conflictSteps === 0
```
