# Toroidal & Morphogenetic Studio UI — Parameter & Architecture Study

> [!NOTE]
> Scope: **Strictly non-gameplay parameter exploration** — measuring how generation, GoldenGloat codec quantization, spatial lattice sizing, golden-ratio aspects, and diaphanous/Beer-Lambert optical settings affect visual fidelity (`PSNR dB`) and Dawn Metal WebGPU throughput (`ms` / `FPS`).

---

## 1. End-to-End Closed Loop Verified in Codebase (`Next Step #1`)

`QCSPBotanicalRenderBridge.js` connects the full DSL $\to$ GPU $\to$ Codec $\to$ WebGPU pipeline without gameplay heuristics:

1. **DSL Process Spec** (`BotanicalProcessSpecs.js`, `GoldenNeuralQCSPBridge.js`): `createBotanicalMorphogenesisSpec` (5 ontogenetic phases) or `createMetamorphicTorusSpec` (4 metamorphic $T^2$ phases).
2. **Stage-2 GPU Neural + qCSP Search** (`GoldenProcessSpec.js`): `GoldenProcessRunner.runGPU()` emits `KLEENE3.CONFIRMED` attractors (`z6` latent vectors) primed by `GoldenNeuralQCSPBridge`.
3. **40-Channel Morphogenetic Decode**: `mapBotanicalLatent6ToChannels40(z6)` $\to$ `decodeChannels40ToOrganDag`.
4. **NMT6 GoldenGloat Wire Round-Trip** (`CrossingBotanicalGloatWireCodec.js`): Symmetric `{ gloatConfig: { width, mode: 'uniform_glog', pBits } }` Fibonacci-entropy + CRC16 wire framing.
5. **Dawn Metal WebGPU Rendering** (`CrossingBotanicalStudioCli.js`): Renders clear opaque (`diaphanous: 'off'`), translucent (`diaphanous: 'on'`), split compare plates, and multi-phase genesis morph strips.

> [!IMPORTANT]
> **Symmetric Decoder Finding (Caught During Sweep):** `decodeCrossingBotanicalNmt6(wireBytes, opts)` defaults to `DEFAULT_GLOAT_CFG` (`width: 18, pBits: 10`) unless `{ gloatConfig }` is passed symmetrically on decode. Before passing `gloatWireOpts` to `decodeCrossingBotanicalNmt6`, non-default bit widths (`16b/8p`, `24b/12p`) collapsed to ~`26–27 dB` PSNR; after passing symmetric `gloatWireOpts`, PSNR scales monotonically from `40.86 dB` (`12b/5p`) to `72.76 dB` (`24b/12p`).

---

## 2. Six-Group Studio Parameter Matrix

| Group | Parameter | Range / Options | Engine Target | Primary Effect |
| --- | --- | --- | --- | --- |
| **1. Generation / qCSP** | `mode`, `codecProfile`, `channelsPerAxis`, `stepsPerPhase`, `batchSize`, `seed`, `preset` | `morphogenetic` / `metamorphic`; `sub252_harmonic` / `sub256_compat`; `12..21` ch; `3..10` steps | `QCSPBotanicalRenderBridge`, `GoldenProcessRunner` | Attractor convergence rate (`4/5` at `ch=12` $\to$ `5/5` at `ch=16`), cold compile vs `~75 ms` warm GPU search |
| **2. Codec & Quantization** | `wireWidth`, `wirePBits`, `enableNmt6RoundTrip` | `12b/5p`, `16b/8p`, `18b/10p`, `24b/12p`; bool | `CrossingBotanicalGloatWireCodec` | Wire payload size (`980 B .. 1658 B`) vs pixel fidelity (`40.86 .. 72.76 dB`) |
| **3. Sizes & Lattices** | `width x height`, `layers K`, `instances`, `growth t` | `128x128 .. 512x512`; `K = 2,5,8,13,21`; `1..8` inst; `0..1` | `CrossingBotanicalStudioCli`, `NestedEnclosingStudioCli` | Raymarch fragment cost ($O(W \cdot H \cdot \text{inst} \cdot K)$) & FPS scaling (`450.5 .. 8.6 FPS`) |
| **4. Golden Aspects** | `goldenAngleMult`, `majorR / minorR`, `tauPinch`, `smaxBeta` | `0.618 .. 1.618` ($\times 137.508^\circ$); $\varphi \approx 1.618$ | `CrossingBotanicalTorusEngine`, `NestedEnclosingTorusEngine` | Phyllotactic divergence spiral, collar pinch radius, Cassini-torus aspect |
| **5. Diaphanous / Optics** | `diaphanous`, `beerSigma`, `cutaway`, `closeup`, `orbit` | `off` / `on` / `both`; `beerSigma` default `1.45`; bools | `packBotanicalGpuBuffers`, `packSceneBuffersGpu` | Clear opaque shell vs translucent inner carpel/stele visibility & Beer-Lambert absorption |
| **6. Telemetry Readouts** | `qcspMs`, `wire.bytes`, `wire.renderPsnrDb`, `opaqueMs`, `diaphMs`, `clearFps`, `diaphFps` | Measured per-dispatch | Studio Telemetry Pane | Real-time Pareto tracking (bits vs dB vs frame time) |

---

## 3. Live Measured Dawn Metal WebGPU Benchmarks

### 3A. `QCSPBotanicalRenderBridge` Sweep (Morphogenetic & Metamorphic)

Measured directly on local Dawn Metal WebGPU across quantization, codec profile, resolution, and instancing:

| Config Label | Mode | Codec Profile | Resolution | Inst | Width / `pBits` | Wire (B) | PSNR (dB) | Confirmed (`bestScore`) | Warm qCSP (ms) | Clear (ms / FPS) | Diaph (ms / FPS) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `q12_sub252_128_i1` | morphogenetic | `sub252_harmonic` | `128x128` | `1` | `12 / 5` | `980` | `40.86` | `4/5 (141.06)` | `1720.6` *(cold)* | `12.6 / 79.2` | `9.8 / 102.5` |
| `q16_sub252_256_i1` | morphogenetic | `sub252_harmonic` | `256x256` | `1` | `16 / 8` | `1266` | `49.78` | `5/5 (132.68)` | `83.4` | `19.3 / 51.8` | `13.3 / 75.2` |
| `q18_sub252_256_i1` | morphogenetic | `sub252_harmonic` | `256x256` | `1` | `18 / 10` | `1461` | `68.99` | `5/5 (132.68)` | `79.8` | `19.5 / 51.3` | `13.6 / 73.7` |
| `q24_sub252_256_i1` | morphogenetic | `sub252_harmonic` | `256x256` | `1` | `24 / 12` | `1658` | `72.76` | `5/5 (132.68)` | `81.3` | `17.3 / 57.9` | `12.6 / 79.2` |
| `q18_sub256_256_i1` | morphogenetic | `sub256_compat` | `256x256` | `1` | `18 / 10` | `1461` | `68.99` | `5/5 (132.68)` | `80.6` | `15.8 / 63.1` | `14.4 / 69.6` |
| `q18_sub252_384_i1` | morphogenetic | `sub252_harmonic` | `384x384` | `1` | `18 / 10` | `1461` | `51.09` | `5/5 (132.68)` | `74.3` | `28.1 / 35.5` | `24.3 / 41.1` |
| `q18_sub252_256_i4` | morphogenetic | `sub252_harmonic` | `256x256` | `4` | `18 / 10` | `1461` | `48.32` | `5/5 (132.68)` | `71.0` | `90.7 / 11.0` | `116.0 / 8.6` |
| `q18_meta_phiInv_256` | metamorphic | `sub252_harmonic` | `256x256` | `3` | `18 / 10` | `1456` | `52.50` | `4/4 (107.57)` | `69.2` | `66.8 / 15.0` | `80.3 / 12.5` |

### 3B. `NestedEnclosingStudioCli` Layer-Count Sweep (`--fps-sweep --diaphanous both --resolution 256x256`, `inst=1`)

| Preset | Layers $K$ | Backend | Avg Frame (ms) | Throughput (FPS) | Wire Bytes | Raw Bytes | Compression Ratio |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `stalk_pair` | `2` | `dawn-webgpu` | `2.22` | `450.5` | `102 B` | `288 B` | `2.82x` |
| `sprout_5` | `5` | `dawn-webgpu` | `3.75` | `266.7` | `172 B` | `576 B` | `3.35x` |
| `nested_coin` | `8` | `dawn-webgpu` | `5.29` | `188.9` | `231 B` | `864 B` | `3.74x` |
| `folding_shoot_13` | `13` | `dawn-webgpu` | `9.29` | `107.6` | `340 B` | `1344 B` | `3.95x` |
| `branching_canopy_21` | `21` | `dawn-webgpu` | `16.70` | `59.9` | `506 B` | `2112 B` | `4.17x` |

**Key Scaling Takeaways:**
1. **`18b / 10p` is the sweet-spot Pareto knee:** `1461 B` wire yields `68.99 dB` PSNR (a `+19.21 dB` jump over `16b/8p` for only `+195 B`), while `24b/12p` adds `+197 B` for `+3.77 dB`.
2. **Staged Pipeline Caching in the Studio UI:**
   - **Stage A (qCSP Search, `~75 ms` warm):** Re-run only when Group 1 (`mode`, `codecProfile`, `channelsPerAxis`, `stepsPerPhase`, `seed`) changes. Cache `stageResults` (`z6`, `channels40`, `OrganDAG`).
   - **Stage B (NMT6 Quantize/Decode, `< 1 ms`):** Re-run locally in memory whenever Group 2 (`wireWidth`, `wirePBits`, `enableNmt6RoundTrip`) changes — no qCSP or shader rebuild needed.
   - **Stage C (Dawn WebGPU Rasterize, `13–28 ms` @ `inst=1`):** Re-run immediately on camera orbit, `diaphanous`, `beerSigma`, `cutaway`, `goldenAngleMult`, or resolution changes. During rapid slider drags, downsample preview to `192x192` (`< 10 ms`) and crisp-render to `256x256` / `384x384` on pointer release.

---

## 4. Recommended Numerak Integration Architecture

Numerak already includes `socket_server.js` and `visualizer/react-apps/`. A lightweight Studio integration adds:

1. **Worker Daemon (`studio_parameter_server.js`):** Keeps one persistent Dawn GPU device + cached `GoldenProcessRunner` / `createCrossingBotanicalRenderer` initialized (`0 ms` cold-compile tax after boot), exposes `POST /api/studio/eval` (accepts the 6-group JSON config, runs only dirty stages A/B/C, returns `{ rgbaBase64 | pngDataUrl, wire, timings, stageResults }`).
2. **Frontend Workbench (`visualizer/react-apps/toroidal-studio` or standalone HTML workbench):** Left 6-group parameter rack $\to$ Center Clear/Diaphanous split viewport + Genesis Morph Strip $\to$ Right Pareto telemetry (`PSNR dB`, `Wire B`, `ms/FPS`, `stageResults`) + one-click JSON / CLI exporter.
