# Golden Neural Networks & Symbolic Layers

The `deep_learning/` module implements neural network layers, Kolmogorov-Arnold Network (KAN) spline approximators, self-attention blocks, and spectral analyzers that operate directly on `GoldenDorf` polynomials. Instead of floating-point gradient descent with approximate learning rates, weights and biases are updated via **Symbolic Zeckendorf Division** ($\Delta \Phi = \lfloor L / X \rfloor$, $\Delta B = L \bmod X$).

---

## `GoldenLinear` (`deep_learning/GoldenLinear.js`)

A 1D piecewise-linear / KAN spline layer that maps a carrier input $X$ (`GoldenDorf`) across `numSegments` independent `GoldenDorf` weight grammars $\Phi_i$ and optional remainder biases $B_i$:

$$Y_i = \Phi_i \cdot X + B_i \quad (0 \le i < \text{numSegments})$$

```javascript
import { GoldenLinear } from './deep_learning/GoldenLinear.js';
import { GoldenDorf } from './engine/GoldenDorf.js';
import { CalculusParser } from './engine/CalculusParser.js';
```

### Constructor

#### `new GoldenLinear(numSegments, initialWeightRoot, useBias)`
* **Parameters:**
  * `numSegments` (`number`): Number of discrete spatial segments along the 1D domain.
  * `initialWeightRoot` (`number`, default `2`): Initial Fibonacci root index for each segment weight $\Phi_i = F_{\text{initialWeightRoot}}$.
  * `useBias` (`boolean`, default `true`): Whether to maintain a per-segment bias `GoldenDorf` $B_i$ to capture the division remainder $R_i = L_i \bmod X$.

### Methods

#### `layer.forward(inputX)`
Evaluates $Y_i = \Phi_i \cdot X + B_i$ for each segment $i \in [0, \text{numSegments} - 1]$ and caches `lastInput` and `lastOutputs`.
* **Parameters:**
  * `inputX` (`GoldenDorf`): Carrier signal Dorf.
* **Returns:** `GoldenDorf[]` (array of length `numSegments`).

#### `layer.backward(targetSegments, lrDorf)`
Computes the exact algebraic residual $L_i = T_i - Y_i$ for each segment and updates $\Phi_i$ and $B_i$ via Euclidean Zeckendorf division:

$$Q_i = \lfloor L_i / X \rfloor, \quad R_i = L_i \bmod X$$

If a symbolic learning rate denominator `lrDorf` ($F_{\text{lr}} > 1$) is provided, the weight and bias updates are damped by $\lfloor Q_i / F_{\text{lr}} \rfloor$ and $\lfloor R_i / F_{\text{lr}} \rfloor$, enabling multi-epoch trajectory analysis.When `lrDorf` is omitted or equals $F_2 = 1$, the layer converges to the exact quotient and remainder in a single step.
* **Parameters:**
  * `targetSegments` (`GoldenDorf[]`): Target `GoldenDorf` array of length `numSegments`.
  * `lrDorf` (`GoldenDorf`, optional): Symbolic learning rate denominator.
* **Returns:** `boolean` (`true` if any segment had non-zero residual loss $L_i \ne 0$, `false` once converged).

---

## `GoldenLayer` (`deep_learning/GoldenLayer.js`)

A fully connected $M \times N$ multi-input, multi-output dense layer over `GoldenDorf` vectors:

$$Y_i = \sum_{j=0}^{N-1} W_{i,j} X_j + B_i \quad (0 \le i < M)$$

### Constructor

#### `new GoldenLayer(inputSize, outputSize, initialWeight, useBias, backend)`
* **Parameters:**
  * `inputSize` (`number`): Number of input features $N$.
  * `outputSize` (`number`): Number of output neurons $M$.
  * `initialWeight` (`number`, default `3`): Base Fibonacci root index for initializing $W_{i,j}$.
  * `useBias` (`boolean`, default `true`): Enables additive bias vector $B_i$.
  * `backend` (`'cpu' | 'webgpu'`, default `'cpu'`): Execution backend.

### Methods

#### `layer.forward(X)`
Computes the Zeckendorf dot product for all $M$ output neurons. Positive and negative root contributions from all $W_{i,j} X_j$ products are accumulated into dual lists (`posRoots`, `negRoots`), collapsed via `GoldenDorf.reduceZeckendorf`, and subtracted once per output neuron.
* **Parameters:**
  * `X` (`GoldenDorf[]`): Input vector of length `inputSize`.
* **Returns:** `GoldenDorf[]` of length `outputSize`.

#### `layer.backward(targetOutputs)`
Distributes each output neuron's residual $L_i = T_i - Y_i$ evenly across the $N$ fan-in weights ($\Delta W_{i,j} = \lfloor (L_i / N) / X_j \rfloor$) and routes the unattributed remainder $L_i \bmod N$ into the bias $B_i$.
* **Parameters:**
  * `targetOutputs` (`GoldenDorf[]`): Target vector of length `outputSize`.
* **Returns:** `boolean` (`true` if any parameter was updated).

---

## `GoldenSelfAttention` (`deep_learning/GoldenAttention.js`)

Single-head self-attention mechanism operating strictly over exact `GoldenDorf` representations without floating-point exponentiation or normalization drift.

### Constructor

#### `new GoldenSelfAttention(embedSize, headSize, backend)`
Initializes three bias-free `GoldenLayer` projections (`this.wq`, `this.wk`, `this.wv`) of shape `embedSize -> headSize`.

### `attention.forward(X_seq)`
Given a sequence of $L$ token vectors (`GoldenDorf[][]` of shape $L \times D$):
1. Projects each token into query $Q_i$, key $K_i$, and value $V_i$ vectors of length `headSize`.
2. Computes exact Zeckendorf inner-product scores $S_{i,j} = Q_i \cdot K_j$.
3. Applies `ReLU` masking to clamp negative scores to the empty Dorf (`0`), followed by `AlgebraicSoftmax` to form the exact fractional distribution $\{ \text{numerators}: S_{i,*}, \text{denominator}: \sum_j S_{i,j} \}$.
4. Accumulates the numerator-weighted value sum $\sum_j S_{i,j} V_{j,d}$ and executes a single terminal Zeckendorf division `.div(totalScore)` per head dimension $d$.

* **Parameters:**
  * `X_seq` (`GoldenDorf[][]`): Sequence of $L$ embedding vectors.
* **Returns:** `GoldenDorf[][]` of shape $L \times \text{headSize}$.

---

## `LossAnalyzer` & `GoldenPerceptron`

### `LossAnalyzer.calculateGradient(target, output, input, lrDorf)` *(static)*
Computes the symbolic residual `loss = target.sub(output)`, the exact structural gradient `gradient = loss.div(input).quotient`, and the learning-rate damped step `correction = gradient.div(lrDorf).quotient`.

### `LossAnalyzer.mutateEdgeShape(edgeDorf, lossDorf)` *(static)*
Inspects the minimum root index of `lossDorf`. When high-frequency error components are present ($\min(\text{lossRoots}) < 10$), automatically fractures the smallest AST in `edgeDorf` via `.subduct(path)` to increase local spline resolution.

### `GoldenPerceptron` (`deep_learning/Perceptron.js`)
Single-neuron affine unit $Y = W \cdot X + B$ supporting both algebraic forward evaluation (`forward(inputDorf)`), RLE waveform unrolling (`geometricForward(inputDorf)`), bias-only error correction (`train(inputX, targetY)`), and joint quotient/remainder weight-bias fitting (`train_weight(inputX, targetY)`).

---

## Pure-Integer Associative Memory & Weightless Attention (`math.*`)

For high-dimensional 32-bit integer associative memories (`GoldenBoltzmann`), post-hoc fixed-width collision repair (`math.boltzmannSuperpose`), parameter-free 4D-torus curvature self-attention (`math.weightlessSelfAttention`), Fibonacci–Hadamard signatures (`math.fibonacciHadamard`), and 24-bit Golay $(24, 12, d=8)$ verified classification (`math.trainUnifiedClassifier`), see **[Boltzmann, Hadamard, KAN & Golay ECC API](/api/deep_learning/boltzmann_unified)**.

