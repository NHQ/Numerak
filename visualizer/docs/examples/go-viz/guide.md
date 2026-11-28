---
title: Golden GNN Multi-Scale Go Studio
---

# Golden GNN Multi-Scale Go Studio

<div style="margin: 12px 0 20px;">
  <a href="/examples/go-viz/" style="display: inline-block; padding: 8px 16px; border-radius: 8px; background: linear-gradient(135deg, #f2cc60 0%, #d29922 100%); color: #090d16; font-weight: 700; text-decoration: none;">
    Open Go Studio &rarr;
  </a>
</div>

The **Golden GNN Multi-Scale Go Studio** (`deep_learning/GoldenGraphWebGPU.js`, `deep_learning/GoEngineNxN.js`, `deep_learning/GoldenGoPlayer.js`, and `visualizer/react-apps/go-viz/`) plays full interactive Go against human players across **5x5, 9x9, 13x13, and 19x19** using a single weight-tied, 100% pure-integer (`i32`/`u32`, zero `f32`, zero Golay-24) message-passing graph network and batched-GPU PUCT Monte Carlo Tree Search.

## Key Architectural Properties

1. **Single Board-Size-Invariant Checkpoint (~496 KB):**
   - Contains **18,819 Dirty Dorf Fibonacci-ordinal weights** (`wPacked` lossless Fibonacci slots + decoded `wVal` signed integers + FNV-1a checksum).
   - Weight-tied recurrent message-passing hops scale dynamically with board geometry (`4` hops on 5x5/9x9, `5` hops on 13x13, `6` hops on 19x19) via hot topology swapping without retraining.
   - Load any exported checkpoint (`models/go/golden_go_gnn_v1.json` or any archived `models/go/history/gen_*.json`) via file picker or drag-and-drop directly inside the studio.

2. **32-Bit Scale-Invariant, $D_4$-Equivariant Node Features:**
   - Packs exact stone ownership, liberty bands (`1`, `2`, `3+`), legal/Ko/suicide checks, captures, multi-stone captures, Atari escapes, semeai counter-atari, self-atari, exact orthogonal+diagonal true eyes, edge line bands, previous-move local neighborhood, strong connection/cut shape, 2-hop pure-integer Bouzy territory ownership and contested frontiers, and open-corner fuseki points into one `u32` per intersection.

3. **Pure-Integer Batched PUCT MCTS + Subtree Reuse:**
   - Virtual-loss batched GPU leaf evaluation, pure-integer KataGo-style First Play Urgency (`parentQ - 64`), smooth rational leaf saturation, tight self-atari/true-eye guards, persistent subtree reuse across consecutive turns (`advanceRoot`), and mathematically exact uncatchable-lead adaptive early halting (`top1 > top2 + rem`).
   - Emits live per-intersection Policy Heatmaps, 2-hop Bouzy / exact Tromp-Taylor Territory Maps, Black/White win probability, and interactive 6-ply Principal Variation previews on hover.

4. **Bit-Exact WebGPU and Zero-GPU CPU Execution:**
   - Runs directly on browser WebGPU (`~3.4 ms/board` for 6-hop 19x19 on Apple Metal), or seamlessly switches to `GoldenGraphCPUInference` with verified `maxDiff === 0` bit-for-bit integer parity across all board sizes.

## Continuous Self-Play Training Loop

To keep generating live GPU self-play games and advancing the saved weights checkpoint with an automated Challenger-vs-Incumbent Arena Gate:

```bash
node scripts/train_golden_go_loop.js --gens 5 --boards 9,19
```

Every promoted generation atomically updates `models/go/golden_go_gnn_v1.json` (and syncs `visualizer/docs/public/models/go/`) while archiving previous checkpoints in `models/go/history/` and persisting compact game logs in `models/go/replay/`.
