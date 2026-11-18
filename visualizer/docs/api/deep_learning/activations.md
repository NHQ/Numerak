# Non-Linear Activations & Mixed-Domain Analysis

The `deep_learning/GoldenActivations.js` and `deep_learning/MixedDomainAnalyzer.js` modules provide polymorphic activation functions (`ReLU`, `AlgebraicSoftmax`, `Modulo`) and spectral root-density analyzers that bridge continuous floating-point signals and discrete Zeckendorf polynomials.

```javascript
import { ReLU, AlgebraicSoftmax, Modulo } from './deep_learning/GoldenActivations.js';
import { MixedDomainAnalyzer } from './deep_learning/MixedDomainAnalyzer.js';
```

---

## Polymorphic Activations (`deep_learning/GoldenActivations.js`)

All three activation functions inspect the runtime type of their input elements and operate polymorphically across `GoldenDorf[]`, `BigInt[]`, and standard `number[]` arrays.

### `ReLU(X)`
Rectified Linear Unit activation: clamps negative elements to zero while passing non-negative elements unchanged.

* **Behavior by Type:**
  * **`GoldenDorf`**: Checks `x.sign === -1`. If negative, returns an empty `new GoldenDorf([])` (representing $0$); otherwise returns `x` without modifying its AST branch structure.
  * **`BigInt`**: Returns `x < 0n ? 0n : x`.
  * **`number`**: Returns `x < 0 ? 0 : x`.
* **Parameters:**
  * `X` (`GoldenDorf[] | BigInt[] | number[]`): Input vector (or scalar, automatically wrapped in an array).
* **Returns:** Array of the same type and length as `X`.

---

### `AlgebraicSoftmax(X)`
Normalizes a non-negative score vector into a probability distribution. For discrete `GoldenDorf` and `BigInt` inputs, immediate integer division would truncate fractional weights to zero; `AlgebraicSoftmax` therefore returns a deferred **Algebraic Fraction** object so downstream layers (such as `GoldenSelfAttention`) can multiply values by the exact numerators first and divide once by the shared denominator at the end.

* **Behavior by Type:**
  * **`GoldenDorf[]`**: Sums all elements into a reduced canonical `totalScore` (`GoldenDorf`) and returns:
    ```javascript
    {
      numerators: X,            // GoldenDorf[]
      denominator: totalScore,  // GoldenDorf
      isAlgebraicFraction: true
    }
    ```
  * **`BigInt[]`**: Sums all elements into `sum` (`BigInt`) and returns `{ numerators: X, denominator: sum, isAlgebraicFraction: true }`.
  * **`number[]`**: Computes the standard numerically stabilized exponential softmax $\exp(x_i - \max(x)) / \sum_j \exp(x_j - \max(x))$ and returns `number[]`.

---

### `Modulo(X, modulus)`
Applies periodic modular wrapping across a vector of activations.

* **Behavior by Type:**
  * **`GoldenDorf[]`**: Treats `modulus` as a Fibonacci root index $k$, constructs $M = F_k$ as a `GoldenDorf`, and evaluates `x.zmod(M)` for each element.
  * **`BigInt[]`**: Evaluates `x % BigInt(modulus)`.
  * **`number[]`**: Evaluates `x % modulus`.
* **Parameters:**
  * `X` (`GoldenDorf[] | BigInt[] | number[]`): Input vector.
  * `modulus` (`number | BigInt`): Fibonacci root index $k$ (for `GoldenDorf` inputs) or integer modulus (for `BigInt`/`number` inputs).
* **Returns:** Array of reduced elements.

```javascript
import { GoldenDorf } from './engine/GoldenDorf.js';
import { CalculusParser } from './engine/CalculusParser.js';
import { ReLU, AlgebraicSoftmax, Modulo } from './deep_learning/GoldenActivations.js';

const d1 = new GoldenDorf([CalculusParser.parseMatrix("8")], 1);   // +21
const d2 = new GoldenDorf([CalculusParser.parseMatrix("6")], -1);  // -8
const d3 = new GoldenDorf([CalculusParser.parseMatrix("7")], 1);   // +13

const clamped = ReLU([d1, d2, d3]);
// clamped[1] is now an empty GoldenDorf (0)

const dist = AlgebraicSoftmax(clamped);
// dist.denominator has value 21 + 0 + 13 = 34 (F_9)

const wrapped = Modulo([d1, d3], 7); // mod F_7 (13)
// wrapped[0] = 21 mod 13 = 8 (F_6), wrapped[1] = 13 mod 13 = 0
```

---

## `MixedDomainAnalyzer` (`deep_learning/MixedDomainAnalyzer.js`)

Provides bidirectional conversion between continuous floating-point waveforms (`number[]`) and discrete `GoldenDorf[]` spline segments, along with spectral root-histogram extraction used by the Network Visualizer.

### `MixedDomainAnalyzer.analogToGolden(floatArray, scaleFactor)` *(static)*
Quantizes an array of continuous floating-point numbers into an array of signed, canonical `GoldenDorf` objects:

$$N_i = \text{round}(\lvert x_i \rvert \cdot \text{scaleFactor})$$

Each integer $N_i$ is factored into canonical Zeckendorf roots via `GoldenDorf.factorIntegerToZeckendorf(N_i)`.
* **Parameters:**
  * `floatArray` (`number[]`): Continuous input samples.
  * `scaleFactor` (`number`, default `1`): Quantization multiplier prior to integer rounding.
* **Returns:** `GoldenDorf[]`

### `MixedDomainAnalyzer.goldenToAnalog(dorfArray, scaleFactor)` *(static)*
Reconstructs continuous floating-point values from an array of `GoldenDorf` objects by evaluating `Number(dorf.getBigIntValue()) * dorf.sign / scaleFactor`.
* **Parameters:**
  * `dorfArray` (`GoldenDorf[]`): Array of `GoldenDorf` segments.
  * `scaleFactor` (`number`, default `1`): Normalization divisor.
* **Returns:** `number[]`

### `MixedDomainAnalyzer.extractSpectralDensity(dorfArray)` *(static)*
Aggregates the frequency of every Fibonacci root index $F_k$ across an array of `GoldenDorf` weights or activations. Low indices ($k \in [2, 8]$) correspond to high-frequency fine adjustments, while high indices ($k \ge 15$) correspond to large-amplitude carrier structures.
* **Parameters:**
  * `dorfArray` (`GoldenDorf[]`): Array of `GoldenDorf` instances (e.g., `goldenLinear.weights`).
* **Returns:** `Object<number, number>` mapping each Fibonacci root index $k$ to its occurrence count across the layer.

---

## Discrete 32-Bit Integer Activations & KAN Splines (`math.*`)

`NumerakMathAPI` also provides pure 32-bit integer activation primitives (`zero floats`, `zero Math.exp`) designed for CPU typed arrays today and `MWN` WebGPU kernels next:

* **`math.goldenSigmoid(actInt, scaleDiv)`**: Exact Fibonacci rational sigmoid $\sigma_\varphi(k) = F_{20+k} / (F_{20} + F_{20+k})$.
* **`math.goldenKanSpline(u, knotsX, knotsY)`**: Super-linear 1D Fibonacci-knot Kolmogorov–Arnold spline $\Phi_{\text{KAN}}(u)$ + multi-pass octave chord peeling (`math.peelKanChords`).
* **`math.goldenWindowSoftmax(mags)`**: Rank-gap Fibonacci window softmax (`F_9 / F_7 / F_5 / F_3`).

See **[Boltzmann, Hadamard, KAN & Golay ECC API](/api/deep_learning/boltzmann_unified)** for full parameter and return details.
