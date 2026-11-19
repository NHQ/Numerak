---
outline: [2, 3]
title: Boltzmann, Hadamard, KAN & Golay ECC API
---

# Pure-Integer Boltzmann, Hadamard, KAN & Golay ECC API

Numerak exposes a suite of **100% discrete 32-bit integer** associative-memory, spectral-signature, Kolmogorov–Arnold spline, weightless self-attention, and error-correcting code methods directly on `NumerakMathAPI` (`math.*`) as well as standalone ESM exports from `numerak.js`.

```javascript
import { NumerakMathAPI, GoldenBoltzmann } from './numerak.js';

const math = new NumerakMathAPI();
```

::: info Execution Backend Contract (`backend: 'cpu' | 'webgpu'`)
Every method on this page accepts an optional `{ backend = 'cpu' }` flag:
* **`'cpu'` *(default, active)***: Executes synchronously in JavaScript over typed integer arrays (`Int32Array`, `Int16Array`, `Uint8Array`) using exact 32-bit integer arithmetic (`Math.imul`, Euclidean division, bit shifts—zero floats, zero `Math.exp`).
* **`'webgpu'` *(reserved)***: Reserved for upcoming `MWN` / `GraphCompiler` WebGPU megakernel dispatches using the exact same call signatures and fixed-width integer buffer layouts.
:::

---

## 1. Tandem Unified Classifier (`NumerakMathAPI`)

High-level end-to-end training and verified inference combining **3-Tier Deconflicted Bus Packing**, **Weightless $Q = K = V = X$ Curvature**, **Multi-Receptive-Field Fibonacci–Hadamard**, **Golden-KAN Outer Splines**, and **24-Bit Golay $(24, 12, d=8)$ Error Correction**.

### `math.trainUnifiedClassifier(classBatches, options)`
Imprints per-class binary image batches in one shot and compiles them into a single fixed-width `[V × hiddenSize]` unified bus.

* **Parameters:**
  * `classBatches` (`Array<Array<Uint8Array | number[]>>`): Array of `1..15` class training arrays, each containing binary `dim × dim` vectors (`0` / `1`).
  * `options.backend` (`'cpu' | 'webgpu'`, default `'cpu'`): Execution backend.
  * `options.dim` (`number`, default `28`): Spatial grid width/height (`gridSize = dim * dim`).
  * `options.hiddenSize` (`number`, default `3136`): Total hidden columns across the 4 spatial receptive-field banks (`784` columns/bank).
  * `options.deconflicted` (`boolean`, default `true`): Enables 3-tier fixed-width collision repair (Even Weyl Relocation $\to$ Rival-Class Odd Packing $\to$ Quantum-Conserved Prototype Coalescing). Pass `false` for raw elementwise `W_0 + … + W_{C-1}` addition.
  * `options.qkvActivation` (`'relu_cone' | 'golden_softmax' | 'golden_sigmoid' | 'kan_mexican_hat' | 'none'`, default `'relu_cone'`): Weightless 4D-torus curvature kernel.
  * `options.fibHadamardOrder` (`number`, default `4`): Exact integer Fibonacci–Hadamard butterfly order $k \in \{1, 2, 3, 4\}$ (`1` = classical `[1, 1; 1, -1]`, `4` = Golden `[5, 3; 3, -5]`).
  * `options.useKan` (`boolean`, default `true`): Applies super-linear Golden-KAN outer spline $\Phi_{\text{KAN}}(u)$ to active hidden dot products.
  * `options.kanPasses` (`number`, default `3`): Disjoint Zeckendorf octave chord-peeling passes (`1..3`).
  * `options.quantumPos` (`number`, default `4181` = $F_{19}$): Conserved positive Fibonacci excitation quantum per sample.
  * `options.inhibQuantum` (`number`, default `21` = $F_8$): Base negative background inhibition quantum.
  * `options.seed` (`number`, default `4000`): Deterministic Golden Weyl (`0x9E3779B9`) carrier seed.
* **Returns:** Compiled `UnifiedClassifierModel` object.

### `math.inferUnifiedClassifier(model, inputImage, options)`
Classifies a single `dim × dim` binary input vector and runs Golay $(24, 12)$ syndrome verification.

* **Parameters:**
  * `model` (`UnifiedClassifierModel`): Model returned by `math.trainUnifiedClassifier`.
  * `inputImage` (`Uint8Array | number[]`): Flat `dim * dim` binary vector.
  * `options.trackGains` (`number[] | Int32Array | null`, optional): Per-class integer gain/mute mask (`0` = mute class, `1` = active) applied dynamically without retraining.
  * `options.backend` (`'cpu' | 'webgpu'`, optional): Overrides `model.backend`.
* **Returns:**
  ```javascript
  {
    predictedClass, // number (0 .. numClasses - 1, or -1 if blank)
    goodEnough,     // boolean: true when Golay (<=3 bit flips) & Hadamard consensus agree
    scores,         // Int32Array(numClasses): summed 4-window Fibonacci-softmax votes
    ecc,            // { ok, status: 'EXACT'|'CORRECTED'|'UNCORRECTABLE'|'SILENT', errorsCorrected, classId }
    rawEccBits      // Uint8Array(24): reconstructed 24-bit codeword before repair
  }
  ```

```javascript
const model = math.trainUnifiedClassifier(trainBatches, {
  hiddenSize: 3136,
  deconflicted: true,
  qkvActivation: 'relu_cone',
  fibHadamardOrder: 4,
  kanPasses: 3,
  quantumPos: 4181
});

const res = math.inferUnifiedClassifier(model, unseenDigit);
// res.predictedClass => 7, res.goodEnough => true, res.ecc.status => 'EXACT'
```

---

## 2. Golden Boltzmann & Deconflicted Superposition

 Underlying module: `deep_learning/GoldenBoltzmann.js` (`GoldenBoltzmann`, `GoldenIntRNG`, `FIB_I32`).

### `math.goldenBoltzmann(inputSize, hiddenSize, options)` *(alias `math.boltzmann`)*
Constructs a pure-integer `GoldenBoltzmann` machine backed by `Int32Array(inputSize * hiddenSize)` synapses with hard-core Zeckendorf lateral inhibition ($h_j \cdot h_{j+1} = 0$).

* **Parameters:**
  * `inputSize` (`number`, default `784`): Number of visible units $V$.
  * `hiddenSize` (`number`, default `3136`): Number of hidden columns $H$.
  * `options` (`{ seed = 1, resonantModes = 8, zeroInit = false, backend = 'cpu' }`).
* **Key Instance Methods on `GoldenBoltzmann`:**
  * `bm.trainOneShot(batch, { quantumPos = 2584, inhibQuantum = 21, modesPerSample = 8 })`: Conserved-quantum 1-shot attractor imprinting.
  * `bm.trainJointOneShot(primaryBatch, signatureBits, opts)`: Joint sensory + appended open-state signature imprinting (`[v || sig]`).
  * `bm.trainMultiReceptiveOneShot(primaryBatch, windowSignatureBits, receptiveFields, opts)`: Partitioned multi-window spatial imprinting.
  * `bm.trainCD(batch, { stepGain = 8, topK })`: Lossless Euclidean quotient-remainder Contrastive Divergence (`pas - nas`).
  * `bm.query(vBinary, { topK, stochastic = false, allowNegativePeak = false })`: Forward pass `v -> h` returning `{ result, prob, activeIndices }`.
  * `bm.activate(hBinary, { stochastic = false, modeGains = null })`: Backward reconstruction `h -> v` with optional KAN column gains.
  * `bm.settle(vBinary, steps = 1, queryOpts)`: Iterative energy settling `v -> h -> v`.
  * `bm.resonanceScore(vBinary, topK)`: Sum of top non-adjacent integer resonances.
  * `GoldenBoltzmann.hiddenToGoldenDorf(hBinary)` / `GoldenBoltzmann.hiddenToBigInt(hBinary)`: Converts a non-adjacent hidden vector into its canonical `GoldenDorf` or `BigInt` value $\sum_{j} h_j F_{j+2}$.

### `math.boltzmannSuperpose(brains, options)`
Combines an array of `GoldenBoltzmann` specialist matrices of equal shape `[V, H]` into a single `[V, H]` master machine.

* **Parameters:**
  * `brains` (`GoldenBoltzmann[]`): Specialist instances trained independently.
  * `options.deconflicted` (`boolean`, default `true`):
    * When `true`, invokes `GoldenBoltzmann.superposeDeconflicted(brains, options)`—repairing column collisions via Even Weyl Relocation (`2s`), Rival-Class Odd Interleaving (`2s + 1`), and Quantum-Conserved Prototype Coalescing (`> H` overload).
    * When `false`, invokes raw elementwise `GoldenBoltzmann.superpose(brains, options.trackGains)`.
  * `options.trackGains` (`number[] | Int32Array | null`, default `null`): Per-brain integer fader gains (`0` = mute, `1` = unity).
  * `options.receptiveFields` (`Array<Int32Array | number[]> | null`, default `null`): Optional per-bank pixel index lists for multi-bank matrices.
  * `options.useOddSlots` (`boolean`, default `true`): Enables rival-interleaved odd-slot packing up to full `H`.
  * `options.conserveQuantum` (`boolean`, default `true`): Re-scales positive sensory weights on coalesced prototypes back to `quantumPos`.
  * `options.backend` (`'cpu' | 'webgpu'`, default `'cpu'`).
* **Returns:** `GoldenBoltzmann` (`[V, H]`).

### `math.goldenSigmoid(actInt, scaleDiv, options)`
Evaluates the exact Fibonacci rational sigmoid anchored at $M = 20$ ($F_{20} = 6765$):

$$\sigma_\varphi(k) = \frac{F_{20 + k}}{F_{20} + F_{20 + k}}, \qquad k = \operatorname{clamp}\!\bigl(\lfloor \text{actInt} / \text{scaleDiv} \rfloor, -19, 20\bigr)$$

* **Returns:** `{ numer: number, denom: number, stepK: number }`.

---

## 3. Walsh–Hadamard & Fibonacci–Hadamard Transforms

Underlying module: `deep_learning/GoldenHadamard.js`.

### `math.fwht(vec, options)` & `math.fibonacciHadamard(vec, order, options)`
Evaluates the radix-2 butterfly transform of length $N = 2^m$ in pure 32-bit integers:
* **`order = 1` *(Classical Walsh–Hadamard)***: $H_2 = \begin{bmatrix} 1 & 1 \\ 1 & -1 \end{bmatrix}$, satisfying $H_N^2 = N \cdot I_N$.
* **`order = k >= 2` *(Exact Integer Fibonacci–Hadamard)***:

  $$\tilde{G}_2^{(k)} = \begin{bmatrix} F_{k+1} & F_k \\ F_k & -F_{k+1} \end{bmatrix}, \qquad \bigl(\tilde{G}_N^{(k)}\bigr)^2 = F_{2k+1}^{\log_2 N} \, I_N$$

* **Parameters:**
  * `vec` (`Int32Array | number[]`): Input vector of power-of-2 length.
  * `options.order` (`number`, default `1` in `fwht`, `2` in `fibonacciHadamard`): Butterfly order $k \ge 1$.
  * `options.inPlace` (`boolean`, default `false`): Mutates `vec` in place when `true` and `vec` is an `Int32Array`; otherwise returns a new `Int32Array`.
  * `options.backend` (`'cpu' | 'webgpu'`, default `'cpu'`).
* **Returns:** `Int32Array`.

### `math.encodeHadamard(slotIndex, length, options)`
Generates an orthogonal class signature of power-of-2 `length` (default `16`):
* Returns binary `{0, 1}` `Uint8Array` when `options.order === 1` (and `options.waveform !== true`).
* Returns multi-level bipolar `Int32Array` when `options.order >= 2` (or `options.waveform === true`).

### `math.decodeHadamard(reconstructed, options)`
Correlates a reconstructed vector against all `numClasses` slots (`slotOffset = 1` skips DC slot `0`) via `fwhtInt32` or `fwhtFibonacciInt32`.
* **Parameters:** `options` (`{ order = 1, numClasses = 10, slotOffset = 1, ternary = false, backend = 'cpu' }`).
* **Returns:** `{ predictedClass, peakScore, scores, spectrum }`.

### `math.multiScaleReceptiveFields(dim, options)`
Returns 4 complementary spatial pixel-index `Int32Array` windows (`Horizontal Halves`, `Vertical Halves`, `Center Fovea`, `Outer Periphery`) for a `dim × dim` image (default `dim = 28`).

---

## 4. Golden-KAN Splines & Octave Chord Peeling

Underlying module: `deep_learning/GoldenKAN.js` (`GOLDEN_KAN_KNOTS_X`, `GOLDEN_KAN_KNOTS_Y`, `OCTAVE_KAN_SPLINES_Y`, `GoldenKanCurve`).

### `math.goldenKanSpline(u, knotsX, knotsY, options)` *(alias `math.kanSpline`)*
Evaluates a 1D piecewise-linear Kolmogorov–Arnold spline anchored at Fibonacci knots (`[0, 377, 610, 987, 1220, 1597, 1974, 2584] -> [0, 1, 5, 34, 89, 233, 610, 987]` by default), suppressing weak cross-talk overlaps while super-linearly amplifying strong matches.
* **Parameters:**
  * `u` (`number | Int32Array | number[]`): Scalar integer pre-activation or vector of pre-activations.
  * `knotsX`, `knotsY` (`Int32Array`, optional): Monotonic integer knot coordinates and values.
* **Returns:** `number` (when `u` is a scalar) or `Int32Array` (when `u` is an array/typed array).

### `math.goldenKanCurve(knotsX, knotsY, options)`
Returns a `GoldenKanCurve` instance exposing `.eval(u)` and `.evalVector(intArray)`.

### `math.goldenWindowSoftmax(mags, options)`
Applies a pure-integer rank-gap softmax across window correlation magnitudes, assigning Fibonacci vote weights (`F_9 = 34`, `F_7 = 13`, `F_5 = 5`, `F_3 = 2`) scaled by the runner-up margin.

### `math.peelKanChords(unifiedBM, primaryInput, options)`
Extracts `passes` (`1..3`) **disjoint** Zeckendorf hidden chords from the *same* `GoldenBoltzmann` weight matrix by masking previously active columns and weighting each pass `p` through its $\varphi^{-p}$-decayed octave spline `OCTAVE_KAN_SPLINES_Y[p]`.

---

## 5. Weightless `Q = K = V = X` Self-Attention Curvature

Underlying module: `deep_learning/GoldenSelfAttention.js` (`TORUS_COS_28`, `TORUS_SIN_28`).

### `math.weightlessSelfAttention(image, options)` *(alias `math.qkvCurvature`)*
Lifts active foreground pixels onto a constant-norm 4D integer torus $x_a = [\cos c_a, \sin c_a, \cos r_a, \sin r_a] \in \mathbb{Z}^4$, evaluates the parameter-free Gram matrix $G = X X^\top$, and computes the intrinsic tangent offset $\operatorname{Attn}(X) - X$. Along straight strokes, symmetric neighbors cancel 1st derivatives to exact `0`, isolating pure 2nd-derivative curvature (corners, bends, and endpoints).

* **Parameters:**
  * `image` (`Uint8Array | number[]`): Flat `dim * dim` binary vector.
  * `options.activation` (`'golden_softmax' | 'golden_sigmoid' | 'relu_cone' | 'kan_mexican_hat'`, default `'golden_softmax'`).
  * `options.tau` (`number`, default `40960`): Integer neighborhood scale.
  * `options.passes` (`number`, default `2`): Pass 1 extracts curvature $|x''|$; Pass 2 extracts biharmonic $|x^{(4)}|$.
  * `options.dim` (`number`, default `28`).
  * `options.backend` (`'cpu' | 'webgpu'`, default `'cpu'`).
* **Returns:** `{ activeTokens, dxMap, dyMap, magMap, biharmonicMap, featureBits }`.

---

## 6. 24-Bit Dodecahedral Golay `(24, 12, d=8)` ECC

Underlying module: `deep_learning/GoldenECC.js`.

### `math.golayCodebook(numClasses, options)`
Constructs an Extended Binary Golay $(24, 12, d = 8)$ codebook backed by a `4,096`-entry syndrome lookup table (`16 KB`) that deterministically repairs any `1`-, `2`-, or `3`-bit error in $O(1)$ time and flags $\ge 4$-bit corruption as `'UNCORRECTABLE'`. Class codewords are chosen from balanced weight-12 **dodecads** (`12` ones, `12` zeros) with pairwise Hamming distance $d_{\min} = 12$.

* **Returned Codebook Methods:**
  * `book.encodeClass(classId)` $\to$ `Uint8Array(24)` (`{0, 1}` bits)
  * `book.decodeBits(bits24)` $\to$ `{ ok, status, errorsCorrected, classId, codeword24 }`
  * `book.decodeWord(word24)` $\to$ `{ ok, status, errorsCorrected, classId, codeword24 }`

### `math.golayEncode(msg12, options)` & `math.golaySyndrome(word24, options)`
Low-level 32-bit integer helpers encoding a 12-bit message (`0..4095`) into a 24-bit systematic Golay word and computing its 12-bit parity-check syndrome (`0` when error-free).
