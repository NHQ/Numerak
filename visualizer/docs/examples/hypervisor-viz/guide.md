---
title: Golden Dynamic CSP Hypervisor
---

# Golden Dynamic CSP Hypervisor

<div style="margin: 12px 0 20px;">
  <a href="/examples/hypervisor-viz/" style="display: inline-block; padding: 8px 16px; border-radius: 8px; background: linear-gradient(135deg, #58a6ff 0%, #3178c6 100%); color: #090d16; font-weight: 700; text-decoration: none;">
    Open Hypervisor &rarr;
  </a>
</div>

The **Golden Dynamic CSP Hypervisor** is a standalone, RPC-loadable pure-integer WebGPU hyperparameter solver (`deep_learning/GoldenDynamicTuner.js` + `visualizer/react-apps/hypervisor-viz/`). It models hyperparameter search, population pruning, cross-scale board expansion, and its own meta-control parameters inside one unified 3-band Fibonacci State-Word Constraint Satisfaction Problem (CSP).

## Unified Network + Self-Referential Meta-CSP State Space

Both the target network's hyperparameters and the Hypervisor's own control knobs live as factored Fibonacci State Words (`F_50` Fixed / `F_25` Sampled / `F_2` Ray) inside `GoldenDynamicBoardCSP`:

- **Network Axes:** Architecture species (`mlp2_512x384`, `mlp2_384x256`, `mlp3_384x256x192`, `deform2d_c24`, `sculpted_bm_6272`), `batchSize`, `stepCap`, `gradMargin`, `dirtySlots`, and `schedule`.
- **Self-Tuning Meta-CSP Axes:** `meta_pruneFraction`, `meta_rayStrength`, `meta_exploreRate`, `meta_velocityGuard`, and `meta_expansionGain`. After every prune-and-clone checkpoint, the Hypervisor scores its own population progress (`deltaTopVal` + `deltaMeanVal`) and updates meta-axis rays using the exact same pure-integer Golden Spearman correlator.
- **Per-Axis ON/OFF Locks:** Every network axis and every meta-CSP axis can be toggled between `Tune ON` (free to move across Fibonacci rays) and `Locked` (clamped into the `F_50` Fixed band on a specific channel). When attached to a caller UI over RPC, locked axes automatically align to the caller's live configuration values.

## Parallel Disparate GPU Arena & Live Expanding Board

1. **Multi-Architecture Concurrent Execution (`GoldenParallelGPUArena`):** Multiple disparate network architectures (`global_mlp`, `deformable_2d`, `sculpted_bm`) step in parallel on WebGPU while sharing compiled WGSL pipelines, Golay LUTs, and dataset caches (`0 ms` re-upload).
2. **Hot-Swap Withdraw / Insert & Sub-Millisecond GPU Cloning:** `withdrawStateToArena()`, `insertStateFromArena()`, and `cloneStateFrom()` copy all multi-limb `vec4<u32>` Dirty Dorf cells, KAN splines, and 2D geometry directly GPU-to-GPU (`< 1 ms` clone) so underperforming trajectories are pruned and replaced with mutated clones of elite survivors while maintaining species diversity.
3. **Zero-Cool Convergence & Learned Expansion Operator $E$:** The Hypervisor begins on fast small dataset tiles (`4.5k` -> `13.5k` -> `54k`). As pairwise Golden Spearman / Pearson correlations fire rays and collapse the "cool" zero-ray channels toward a solved state space, `expandBoardToNextTile()` records the elite medians at the tile scale, updates the scale-shift operator $E$ (classifying each parameter as `conserved`, `shift_up`, or `shift_down`), and continues live GPU weights onto the next larger tile via `swapDatasetTile()`.
4. **Dual-Brain & Multi-Brain Golay-24 Superposition:** At completion, the Hypervisor combines top neural trajectories with the Sculpted Boltzmann Bus (`H=3136` or `H=6272`) in signed integer Golay-24 logit superposition, surfacing both `fusedAcc` and `dualEccAcc` (samples where both brains agree on an exact error-corrected Golay-24 codeword).

## Bidirectional RPC Integration (`hypervisorRpc.js`)

Any Numerak visualizer can embed or control the Hypervisor using `visualizer/shared/hypervisorRpc.js`:

- **Direct Shared-GPU `<dialog>` Embed:** Mount `<HypervisorApp>` directly inside a native modal `<dialog>` sharing the caller's existing `GPUDevice`.
- **Iframe `postMessage` RPC:** Load `/examples/hypervisor-viz-app/?embed=1&session=<id>` in an `<iframe>` and attach via `HypervisorRpcClient`.
- **Detached Cross-Tab `BroadcastChannel` Sync:** Open the Hypervisor in a separate browser tab with the same `session` query parameter; `ATTACH_CONFIG`, `SET_AXIS_LOCKS`, `START_SOLVE`, `STEP_EPOCH`, `EXPAND_TILE`, `SNAPSHOT`, and `APPLY_CONFIG` flow bidirectionally in real time.
