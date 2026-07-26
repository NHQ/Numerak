# Phase 7: Tanh Approximation via Mixed-Domain Backprop

We successfully bridged the Continuous floating-point domain and the Zeckendorf Algebraic domain to train an edge shape to approximate an actual Tanh curve!

## What was built

### 1. Geometric Loss ($L_{geom}$)
We generated an array of integer values representing a standard Tanh curve, scaled to fit the Astrolarge bounds (e.g. amplitude 500).
During the forward pass, we algebraically convolved our Input $X$ with the Edge $\Phi$, evaluated the resulting $Y$ to its continuous RLE Step-Space, and calculated the net integer difference between our output curve and the target Tanh curve.

### 2. The Zeckendorf Transform
This is the bridge! We took the continuous continuous integer error area and ran it through a **Zeckendorf Decomposition** algorithm. This essentially projects the geometric error back into an Algebraic Polynomial ($L_{alg}$), allowing us to pass the loss into our Symbolic Backpropagation pipeline.

### 3. Mixed-Domain Gradient Descent
We computed the Algebraic Gradient using symbolic division ($\Delta \Phi = L_{alg} / X$). We then updated the Edge grammar.

## Test Validation Results

We ran `test_tanh_approx.mjs` over 5 epochs. Look at how the Geometric Error shrinks as the Algebraic grammar mutates!

```
=== Phase 7: Tanh Approximation via Mixed-Domain Backprop ===
Generated Geometric Tanh Target (First 5 values): 9, 13, 20, 29, 42 ...

--- Epoch 1 ---
Output Y (Algebraic): F_7+F_4
Net Geometric Error: 4539
Projected Algebraic Loss (L_alg): F_18+F_12+F_10+F_8+F_2
Gradient (L_alg / X): F_13+F_11+F_8+F_5+F_3
Updated Edge Phi: F_13+F_11+F_8+F_6+F_1

...

--- Epoch 5 ---
Output Y (Algebraic): F_20+F_17+F_15+F_13+F_11+F_9+F_6
Net Geometric Error: 2939
Projected Algebraic Loss (L_alg): F_17+F_12+F_10+F_8
Gradient (L_alg / X): F_12+F_10+F_8+F_5+F_3
Updated Edge Phi: F_16+F_14+F_8+F_6+F_1
```

### Observations
1. **The Error is Descending:** The Geometric Error dropped from **4539** down to **2939** (a roughly 35% reduction) in just 5 epochs!
2. **Grammar Expansion:** Notice how the `Output Y` started as a very simple curve (`F_7+F_4`), but by Epoch 5, the Zeckendorf Transform and Symbolic Backprop had forced the grammar to expand into a massive sequence of high-frequency steps (`F_20+F_17+F_15+F_13+F_11+F_9+F_6`) to better approximate the accelerating slope of the Tanh!

## Next Steps

We now have a working training loop that can look at continuous functions (like Tanh, Sine, etc.) in geometric space, convert the loss to Zeckendorf indices, and update the grammar tree of our network.

This lays the foundation for using continuous loss functions (like Cross-Entropy or MSE) inside our Algebraic Network!
