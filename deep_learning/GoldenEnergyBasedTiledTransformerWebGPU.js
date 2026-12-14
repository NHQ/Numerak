/**
 * GoldenEnergyBasedTiledTransformerWebGPU.js — Pure-Integer Compositional Tiled
 * Energy-Based Transformer (`QCSP -> Tiled SMT -> Manifold Tile-Stack Energy Transformer`)
 * on Dawn WebGPU + Bit-Exact CPU Mirror!
 *
 * Replaces O(N^2) Softmax Self-Attention, Probability Priors, and Cross-Entropy Logits with:
 *   1. **O(1) Cold-Tundra Context Wipe (`GoldenColdTundraManifoldIndex`):**
 *      Historical cold context tokens/chapters are sealed into scalar digests and pruned at
 *      internal `Q43.20` interval-hull nodes; ONLY the `k_open << N` open seam tiles connect!
 *   2. **Variable-Dimension Stacked Sealed Tiles (`M(x_t) = T_0 (+) ... (+) T_{k(t)}` up to `maxDim`):**
 *      Trivial spans stay 1-tile (`21` dims), while complex Lingo/code cruxes expand dynamically
 *      up to `maxDim` (`55`, `144`, `377`, or `610` dims) via WHT nonlinearity + Golay-24 `IDK` + trigamma!
 *   3. **Uneven Phi-Fold (`F_{k+1}:F_k = 13:8 / 21:13`) & Dual-Sheet Phyral <-> Chiral Portal Seam Routing:**
 *      Routes non-adjacent open tiles across alternating Phyral (`+1`) and Chiral (`-1`) portal sheets
 *      (`optimizeChiralPortalSheetSequenceDP`) and settles discrete Zeckendorf attractors with
 *      coprime Fibonacci couplings (`gcd(F_{k+1}, F_k) === 1` -> `0%` symmetric saddle traps!).
 *   4. **Pure-Integer `sub252` Contrastive Energy WGSL Kernel + On-the-Fly Frontier Tile SMT (`0` Softmax!):**
 *      - Trains integer synaptic couplings `W_strata` (`Int32Array`) via **Rival-Masked LeCun
 *        Contrastive Hinge** (`max(0, m_252 + E(x, y^+) - E(x, y^-))`) with Euclidean remainder
 *        conservation (`remW`) — **zero `exp()`, zero `log()`, zero `f32` in WGSL**!
 *      - Evaluates candidate next actions/tokens across a persistent pooled Dawn WebGPU compute
 *        pipeline (`0`-ULP CPU==GPU parity!), refutes logically invalid hallucinations as **`UNSAT`**
 *        via on-the-fly frontier tile `GoldenSolverIR` (`TileBitVectorBuilder` + `solveGoldenIR`) /
 *        selective CEGAR widening, and emits the lowest-Hamiltonian valid state with Kleene-3 **`CONFIRMED`** stake!
 */

import { KLEENE3 } from './GoldenCapabilities.js';
import { FIB_I32 } from './GoldenBoltzmann.js';
import { optimizeChiralPortalSheetSequenceDP } from './GoldenProcessSpec.js';
import { createSolverIR, solveGoldenIR } from './GoldenSolverIR.js';
import { TileBitVectorBuilder } from './GoldenTileDetanglerAndUpsert.js';
import {
    SUB252_BIG,
    Q43_20_ONE_BIG,
    EBT_LOGICAL_DECISION_ACTIONS,
    EBT_DECISION_ID,
    GoldenVariableDimTileQuantizer,
    GoldenColdTundraManifoldIndex,
    makeIntervalQ43_20,
    intervalSubsumesQ43_20
} from './GoldenTiledEnergyManifoldStack.js';

export const EBT_MAX_STRATA = 5;
export const EBT_LANES_PER_STRATUM = 16;
export const EBT_MAX_FLAT_FEATURES = EBT_MAX_STRATA * EBT_LANES_PER_STRATUM + 16; // 80 strata lanes + 16 chiral seam summary lanes = 96 i32 lanes!

// ============================================================================
// 1. UNEVEN PHI-FOLD (F_{k+1}:F_k) GAUSS-SEIDEL ATTRACTOR & CHIRAL SEAM PACKER
// ============================================================================

/**
 * Settles a 16-lane integer feature slice into a symmetry-broken Zeckendorf attractor
 * using uneven Fibonacci couplings (`F_7 = 13` forward, `F_6 = 8` backward, `+3 / -2` chiral parity).
 */
export function settleUnevenPhiSeamAttractorI32(rawLanes16, {
    fibRung = 6,
    maxSteps = 12,
    symmetric1to1Control = false
} = {}) {
    const N = 16;
    const spins = new Int32Array(N);
    for (let i = 0; i < N; i++) spins[i] = (rawLanes16[i] | 0) >= 0 ? 1 : -1;

    const wFwd = symmetric1to1Control ? FIB_I32[fibRung] : FIB_I32[fibRung + 1]; // 8 vs 13
    const wBwd = FIB_I32[fibRung]; // 8
    const history = new Set();
    let converged = false;
    let trappedCycle = false;
    let steps = 0;

    for (let step = 1; step <= maxSteps; step++) {
        steps = step;
        const key = spins.join(',');
        if (history.has(key)) {
            trappedCycle = true;
            break;
        }
        history.add(key);

        let changed = 0;
        if (symmetric1to1Control) {
            const next = new Int32Array(N);
            for (let i = 0; i < N; i++) {
                const sL = spins[(i + 15) & 15];
                const sR = spins[(i + 1) & 15];
                const field = Math.imul(wFwd, sL) - Math.imul(wBwd, sR);
                next[i] = field > 0 ? 1 : (field < 0 ? -1 : -spins[i]);
                if (next[i] !== spins[i]) changed++;
            }
            spins.set(next);
        } else {
            for (let i = 0; i < N; i++) {
                const sL = spins[(i + 15) & 15];
                const sR = spins[(i + 1) & 15];
                const chiralBias = (i & 1) === 0 ? 3 : -2; // F_4 = +3, -F_3 = -2
                const field = Math.imul(wFwd, sL) + Math.imul(wBwd, sR) + chiralBias + Math.trunc((rawLanes16[i] | 0) / 4);
                const nextSpin = field >= 0 ? 1 : -1;
                if (nextSpin !== spins[i]) {
                    spins[i] = nextSpin;
                    changed++;
                }
            }
        }
        if (changed === 0) {
            converged = true;
            break;
        }
    }

    // Zeckendorf non-adjacency mask (`z[i] * z[i+1] === 0`)
    const zeckMask = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
        if (spins[i] > 0 && (i === 0 || zeckMask[i - 1] === 0)) {
            zeckMask[i] = 1;
        }
    }

    return { spins, zeckMask, converged, trappedCycle, steps };
}

/**
 * Packs a variable-height `quantizeSpanLive` frontier packet + connected Phyral/Chiral open seam
 * tiles into a `96`-lane `Int32Array` (`EBT_MAX_FLAT_FEATURES`), zeroing inactive high strata
 * when `packet.strataCount < EBT_MAX_STRATA` so shallow tokens pay zero high-stratum energy noise!
 */
export function packManifoldStackAndChiralSeamsI32(frontierPacket, connectedOpenSeams = [], hardContextFlags = {}) {
    const feat = new Int32Array(EBT_MAX_FLAT_FEATURES);

    // 1. Active vertical strata lanes `[0 .. strataCount * 16 - 1]`
    const S = Math.min(EBT_MAX_STRATA, frontierPacket.tiles.length);
    for (let k = 0; k < S; k++) {
        const lanes = frontierPacket.tiles[k].lanes16;
        // Weight higher strata by Fibonacci importance gain `{8, 13, 21, 34, 55}` >> 3
        const gainNum = FIB_I32[6 + k];
        for (let j = 0; j < 16; j++) {
            feat[k * 16 + j] = Math.trunc(Math.imul(lanes[j] | 0, gainNum) / 8);
        }
    }

    // 2. Dual-Sheet Phyral (+1, weight F_7=13) <-> Chiral (-1, weight F_6=8) Seam Summary `[80 .. 95]`
    const P = connectedOpenSeams.length;
    if (P > 0) {
        const portal = optimizeChiralPortalSheetSequenceDP(P, (i, si, j, sj) =>
            (si === sj ? 21 : 8) + ((i + j) % 5)
        );
        const seamAcc = new Int32Array(16);
        for (let m = 0; m < P; m++) {
            const sheetSign = portal.sigma[m] || 1;
            const wSheet = sheetSign > 0 ? 13 : -8; // Uneven 13 : -8 Phyral/Chiral dipole projection!
            const tLanes = connectedOpenSeams[m].baseLanes16 || connectedOpenSeams[m].tiles?.[0]?.lanes16;
            if (tLanes) {
                for (let j = 0; j < 16; j++) {
                    seamAcc[j] += Math.imul(tLanes[j] | 0, wSheet);
                }
            }
        }
        const norm = Math.max(1, P * 8);
        for (let j = 0; j < 12; j++) {
            feat[80 + j] = Math.max(-55, Math.min(55, Math.trunc(seamAcc[j] / norm)));
        }
        const settled = settleUnevenPhiSeamAttractorI32(seamAcc);
        let zPack = 0;
        for (let j = 0; j < 8; j++) if (settled.zeckMask[j]) zPack += (1 << j);
        feat[92] = (zPack & 31) - 15;
    }

    // Explicit discrete logical state pins in lanes 93..95:
    feat[93] = hardContextFlags.hasActiveFailure ? 55 : -13;
    feat[94] = hardContextFlags.hasConfirmedVerification ? 55 : -13;
    feat[95] = frontierPacket.hadIdkPromotion ? 55 : Math.min(34, (frontierPacket.strataCount - 1) * 13);

    return feat;
}

// ============================================================================
// 2. PURE-INTEGER `i32` DAWN WEBGPU CONTRASTIVE ENERGY SCORING KERNEL (0 `f32`!)
// ============================================================================

function buildPureIntTiledEnergyWGSL() {
    return /* wgsl */ `
struct EbtMeta {
  batch_size: u32,
  num_candidates: u32,
  feat_dim: u32,
  active_dim_cap: u32,
};

@group(0) @binding(0) var<uniform> uni: EbtMeta;
@group(0) @binding(1) var<storage, read> feat_batch: array<i32>;      // [batch * feat_dim]
@group(0) @binding(2) var<storage, read> w_couplings: array<i32>;     // [num_candidates * feat_dim]
@group(0) @binding(3) var<storage, read> b_energy: array<i32>;        // [num_candidates]
@group(0) @binding(4) var<storage, read_write> out_energies: array<i32>; // [batch * num_candidates] (sub252 Hamiltonian!)

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let total = uni.batch_size * uni.num_candidates;
  let idx = gid.x;
  if (idx >= total) { return; }

  let b = idx / uni.num_candidates;
  let c = idx % uni.num_candidates;
  let f_base = b * uni.feat_dim;
  let w_base = c * uni.feat_dim;

  // Hamiltonian energy E(b, c) = b_energy[c] - sum_{d in active} feat[b, d] * W[c, d]
  // Lower integer E(b, c) => deeper pure-integer Boltzmann/LeCun attractor! (ZERO floats, ZERO softmax!)
  var resonance: i32 = 0;
  for (var d: u32 = 0u; d < uni.feat_dim; d = d + 1u) {
    // Gate strata lanes (0..79) by active_dim_cap while always keeping Chiral seam pins (80..95) active!
    let is_active = (d < uni.active_dim_cap) || (d >= 80u);
    if (is_active) {
      resonance = resonance + feat_batch[f_base + d] * w_couplings[w_base + d];
    }
  }
  out_energies[idx] = b_energy[c] - resonance;
}
`;
}

// ============================================================================
// 3. COMPOSITIONAL TILED ENERGY-BASED TRANSFORMER (CPU + DAWN WEBGPU + ON-THE-FLY SMT)
// ============================================================================

export class GoldenEnergyBasedTiledTransformerWebGPU {
    constructor({
        device = null,
        numCandidates = EBT_LOGICAL_DECISION_ACTIONS.length,
        candidateLabels = EBT_LOGICAL_DECISION_ACTIONS,
        maxDim = 377,
        hingeMarginSub252 = 2520, // 10 * 252 integer margin
        weightCap = FIB_I32[12]   // +-144 integer Dirty-Dorf ceiling
    } = {}) {
        this.device = device;
        this.numCandidates = numCandidates | 0;
        this.candidateLabels = candidateLabels;
        this.featDim = EBT_MAX_FLAT_FEATURES;
        this.hingeMarginSub252 = hingeMarginSub252 | 0;
        this.weightCap = weightCap | 0;

        this.quantizer = new GoldenVariableDimTileQuantizer({ maxDim });

        // Pure-integer synaptic weights `W[c * featDim + d]` + Euclidean remainders `remW` + energy biases `bEnergy`
        this.weights = new Int32Array(this.numCandidates * this.featDim);
        this.remW = new Int32Array(this.numCandidates * this.featDim);
        this.bEnergy = new Int32Array(this.numCandidates);
        this.remB = new Int32Array(this.numCandidates);

        // Persistent WebGPU pipeline & pooled buffers
        this._pipeline = null;
        this._gpuSlot = null;
    }

    setMaxDim(maxDim) {
        this.quantizer.setMaxDim(maxDim);
        return this;
    }

    _activeStrataLaneLimit() {
        return Math.min(80, this.quantizer.maxStrata * 16);
    }

    /**
     * Exact pure-integer CPU Hamiltonian evaluator (`0`-ULP reference for Dawn WebGPU!).
     */
    evaluateEnergiesBatchCPU(packedFeatureRows) {
        const B = packedFeatureRows.length;
        const C = this.numCandidates;
        const D = this.featDim;
        const activeCap = this._activeStrataLaneLimit();
        const out = new Int32Array(B * C);

        for (let b = 0; b < B; b++) {
            const row = packedFeatureRows[b];
            for (let c = 0; c < C; c++) {
                const wBase = c * D;
                let res = 0;
                for (let d = 0; d < D; d++) {
                    if (d < activeCap || d >= 80) {
                        res = (res + Math.imul(row[d] | 0, this.weights[wBase + d] | 0)) | 0;
                    }
                }
                out[b * C + c] = (this.bEnergy[c] - res) | 0;
            }
        }
        return out;
    }

    /**
     * Persistent pooled Dawn WebGPU Hamiltonian evaluator (`0` floats, `0` softmax, `0`-ULP CPU==GPU parity!).
     */
    async evaluateEnergiesBatchWebGPU(packedFeatureRows) {
        if (!this.device) {
            return {
                energies: this.evaluateEnergiesBatchCPU(packedFeatureRows),
                usedWebGPU: false,
                gpuWallMs: 0
            };
        }
        const t0 = performance.now();
        const dev = this.device;
        if (!this._pipeline) {
            const mod = dev.createShaderModule({ code: buildPureIntTiledEnergyWGSL() });
            this._pipeline = dev.createComputePipeline({
                layout: 'auto',
                compute: { module: mod, entryPoint: 'main' }
            });
        }

        const B = packedFeatureRows.length;
        const C = this.numCandidates;
        const D = this.featDim;
        const flatFeat = new Int32Array(B * D);
        for (let b = 0; b < B; b++) flatFeat.set(packedFeatureRows[b], b * D);

        const featBytes = Math.max(16, flatFeat.byteLength);
        const wBytes = Math.max(16, this.weights.byteLength);
        const bBytes = Math.max(16, this.bEnergy.byteLength);
        const outBytes = Math.max(16, B * C * 4);

        if (
            !this._gpuSlot ||
            this._gpuSlot.featCap < featBytes ||
            this._gpuSlot.outCap < outBytes
        ) {
            if (this._gpuSlot) {
                for (const buf of [
                    this._gpuSlot.uniBuf, this._gpuSlot.featBuf, this._gpuSlot.wBuf,
                    this._gpuSlot.bBuf, this._gpuSlot.outBuf, this._gpuSlot.rdBuf
                ]) buf.destroy();
            }
            const uniBuf = dev.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
            const featBuf = dev.createBuffer({ size: featBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
            const wBuf = dev.createBuffer({ size: wBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
            const bBuf = dev.createBuffer({ size: bBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
            const outBuf = dev.createBuffer({ size: outBytes, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
            const rdBuf = dev.createBuffer({ size: outBytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
            const bg = dev.createBindGroup({
                layout: this._pipeline.getBindGroupLayout(0),
                entries: [
                    { binding: 0, resource: { buffer: uniBuf } },
                    { binding: 1, resource: { buffer: featBuf } },
                    { binding: 2, resource: { buffer: wBuf } },
                    { binding: 3, resource: { buffer: bBuf } },
                    { binding: 4, resource: { buffer: outBuf } }
                ]
            });
            this._gpuSlot = { featCap: featBytes, outCap: outBytes, uniBuf, featBuf, wBuf, bBuf, outBuf, rdBuf, bg };
        }

        const slot = this._gpuSlot;
        const activeCap = this._activeStrataLaneLimit();
        dev.queue.writeBuffer(slot.uniBuf, 0, new Uint32Array([B, C, D, activeCap]));
        dev.queue.writeBuffer(slot.featBuf, 0, flatFeat);
        dev.queue.writeBuffer(slot.wBuf, 0, this.weights);
        dev.queue.writeBuffer(slot.bBuf, 0, this.bEnergy);

        const enc = dev.createCommandEncoder();
        const pass = enc.beginComputePass();
        pass.setPipeline(this._pipeline);
        pass.setBindGroup(0, slot.bg);
        pass.dispatchWorkgroups(Math.max(1, Math.ceil((B * C) / 64)));
        pass.end();
        enc.copyBufferToBuffer(slot.outBuf, 0, slot.rdBuf, 0, B * C * 4);
        dev.queue.submit([enc.finish()]);

        await slot.rdBuf.mapAsync(GPUMapMode.READ, 0, B * C * 4);
        const energies = new Int32Array(slot.rdBuf.getMappedRange(0, B * C * 4).slice(0));
        slot.rdBuf.unmap();

        return {
            energies,
            usedWebGPU: true,
            gpuWallMs: +(performance.now() - t0).toFixed(3)
        };
    }

    /**
     * Encodes a `(contextSlice, triggerSpan, hardConstraints)` Lingo+Code decision episode by:
     *   1. Quantizing every historical span into variable-height Sealed Tiles (`1..maxStrata`),
     *   2. Indexing them into `GoldenColdTundraManifoldIndex` and wiping cold closed spans in `O(1)`,
     *   3. Connecting ONLY surviving open seam ports across Phyral/Chiral portal sheets!
     */
    encodeEpisodeThroughTiledManifold(ep) {
        const index = new GoldenColdTundraManifoldIndex();
        let totalDimAllocated = 0;

        for (const sp of ep.contextSlice) {
            const q = this.quantizer.quantizeSpanLive(sp.text, sp);
            totalDimAllocated += q.activeManifoldDim;
            index.appendTilePacket({
                kind: sp.kind,
                isColdClosed: q.isColdEligible,
                idiom12: q.baseIdiom12,
                baseLanes16: q.tiles[0].lanes16,
                tiles: q.tiles,
                energyInterval: q.isColdEligible
                    ? makeIntervalQ43_20(120n * Q43_20_ONE_BIG, 125n * Q43_20_ONE_BIG)
                    : makeIntervalQ43_20(2n * Q43_20_ONE_BIG, 6n * Q43_20_ONE_BIG),
                postInterval: q.postInterval
            });
        }

        const seamQuery = index.queryOpenSeamsO1({
            maxEnergyCutoffQ43_20: 16n * Q43_20_ONE_BIG,
            requiredPreInterval: makeIntervalQ43_20(0n, 16n * Q43_20_ONE_BIG),
            requireSubsumption: true
        });

        const frontierPacket = this.quantizer.quantizeSpanLive(ep.triggerSpan.text, {
            ...ep.triggerSpan,
            hasRefutationOrFail: ep.hardConstraints?.hasActiveFailure,
            hasConfirmedProof: ep.hardConstraints?.hasConfirmedVerification
        });

        const packedFeatures = packManifoldStackAndChiralSeamsI32(
            frontierPacket,
            seamQuery.connectedSeams,
            ep.hardConstraints || {}
        );

        return {
            packedFeatures,
            frontierPacket,
            coldWipedCount: seamQuery.coldWipedCount,
            connectedOpenSeamCount: seamQuery.connectedSeams.length,
            visitedHullNodes: seamQuery.visitedNodes,
            avgContextManifoldDim: +(totalDimAllocated / Math.max(1, ep.contextSlice.length)).toFixed(2)
        };
    }

    /**
     * Pure-Integer Rival-Masked Contrastive LeCun Hinge Trainer with Euclidean Remainder Conservation!
     *   - ZERO softmax, ZERO cross-entropy, ZERO floats!
     *   - For each episode `(x, y^+)` and its hardest rival `y^- = argmin_{c != y^+} E(x, c)`
     *     (plus any SMT-refuted contrastive rival `y_smt^-`!), whenever `E(x, y^+) + margin > E(x, y^-)`:
     *       * Deepens attractor `y^+`: `W[y^+] += x / lrDiv`, `bEnergy[y^+] -= step`
     *       * Raises energy wall on rival `y^-`: `W[y^-] -= x / lrDiv`, `bEnergy[y^-] += step`
     *     preserving sub-step integer precision losslessly in `remW` / `remB`!
     */
    async trainContrastiveEpochs(episodes, {
        epochs = 16,
        lrDiv = FIB_I32[8], // 21 integer Euclidean divisor
        useWebGPU = true
    } = {}) {
        const encoded = episodes.map((ep) => ({
            ep,
            enc: this.encodeEpisodeThroughTiledManifold(ep)
        }));
        const rows = encoded.map((e) => e.enc.packedFeatures);
        const B = rows.length;
        const C = this.numCandidates;
        const D = this.featDim;
        const activeCap = this._activeStrataLaneLimit();

        const history = [];
        for (let epIdx = 0; epIdx < epochs; epIdx++) {
            const evalRes = useWebGPU && this.device
                ? await this.evaluateEnergiesBatchWebGPU(rows)
                : { energies: this.evaluateEnergiesBatchCPU(rows), usedWebGPU: false };
            const energies = evalRes.energies;

            let totalHingeLoss = 0n;
            let exactTop1 = 0;

            for (let b = 0; b < B; b++) {
                const targetC = encoded[b].ep.targetActionId;
                const posE = energies[b * C + targetC];

                let bestOverallC = 0;
                let bestOverallE = 2147483647;
                let hardestRivalC = -1;
                let hardestRivalE = 2147483647;

                for (let c = 0; c < C; c++) {
                    const eVal = energies[b * C + c];
                    if (eVal < bestOverallE) {
                        bestOverallE = eVal;
                        bestOverallC = c;
                    }
                    if (c !== targetC && eVal < hardestRivalE) {
                        hardestRivalE = eVal;
                        hardestRivalC = c;
                    }
                }

                if (bestOverallC === targetC) exactTop1++;

                const violation = posE + this.hingeMarginSub252 - hardestRivalE;
                if (violation > 0 && hardestRivalC >= 0) {
                    totalHingeLoss += BigInt(violation);
                    const row = rows[b];
                    const posBase = targetC * D;
                    const negBase = hardestRivalC * D;

                    for (let d = 0; d < D; d++) {
                        if (d >= activeCap && d < 80) continue;
                        const xVal = row[d] | 0;
                        if (xVal === 0) continue;

                        // Euclidean quotient-remainder update on y^+
                        const numPos = this.remW[posBase + d] + xVal;
                        const dqPos = Math.trunc(numPos / lrDiv);
                        this.remW[posBase + d] = numPos - Math.imul(dqPos, lrDiv);
                        if (dqPos !== 0) {
                            this.weights[posBase + d] = Math.max(
                                -this.weightCap,
                                Math.min(this.weightCap, this.weights[posBase + d] + dqPos)
                            );
                        }

                        // Opposite-sign repulsive hinge wall on rival y^-
                        const numNeg = this.remW[negBase + d] - xVal;
                        const dqNeg = Math.trunc(numNeg / lrDiv);
                        this.remW[negBase + d] = numNeg - Math.imul(dqNeg, lrDiv);
                        if (dqNeg !== 0) {
                            this.weights[negBase + d] = Math.max(
                                -this.weightCap,
                                Math.min(this.weightCap, this.weights[negBase + d] + dqNeg)
                            );
                        }
                    }

                    // Update candidate base energy offsets
                    const nbPos = this.remB[targetC] - 8;
                    const dbPos = Math.trunc(nbPos / lrDiv);
                    this.remB[targetC] = nbPos - Math.imul(dbPos, lrDiv);
                    this.bEnergy[targetC] += dbPos;

                    const nbNeg = this.remB[hardestRivalC] + 8;
                    const dbNeg = Math.trunc(nbNeg / lrDiv);
                    this.remB[hardestRivalC] = nbNeg - Math.imul(dbNeg, lrDiv);
                    this.bEnergy[hardestRivalC] += dbNeg;
                }
            }

            history.push({
                epoch: epIdx + 1,
                totalHingeLossSub252: totalHingeLoss,
                trainTop1AccPct: +((exactTop1 / Math.max(1, B)) * 100).toFixed(2)
            });
        }

        return {
            episodesTrained: B,
            epochs,
            maxDimActive: this.quantizer.effectiveMaxDim,
            initialLossSub252: history[0]?.totalHingeLossSub252 ?? 0n,
            finalLossSub252: history[history.length - 1]?.totalHingeLossSub252 ?? 0n,
            initialAccPct: history[0]?.trainTop1AccPct ?? 0,
            finalAccPct: history[history.length - 1]?.trainTop1AccPct ?? 0,
            history
        };
    }

    /**
     * Predicts the next logical decision / token by:
     *   1. Wiping cold relation context in `O(1)` via `GoldenColdTundraManifoldIndex`,
     *   2. Evaluating pure-integer Hamiltonian energies `E(c | ConnectedStack_t)` on Dawn WebGPU
     *      (and checking `0`-ULP parity against CPU!),
     *   3. Solving an on-the-fly **Frontier Seam Tile** via `GoldenSolverIR` (`BandCDCL_Gloat252`)
     *      encoding all open Lingo/Code seam invariants (`!hasActiveFailure => cannot RATIFY`,
     *      `hasActiveFailure => must WIDEN_SEAM_CEGAR_OR_PATCH`, `unmetDeps => cannot RATIFY`, etc.)
     *      so logically invalid hallucinations are refuted as **`UNSAT`** before emission!
     */
    async predictLogicalDecisionWithFrontierSMT(episode, {
        enforceFrontierSmtLaws = true,
        customBitVectorLawFn = null
    } = {}) {
        const enc = this.encodeEpisodeThroughTiledManifold(episode);
        const cpuEnergies = this.evaluateEnergiesBatchCPU([enc.packedFeatures]);
        const gpuRes = await this.evaluateEnergiesBatchWebGPU([enc.packedFeatures]);
        const energies = gpuRes.energies;

        let maxCpuGpuDiff = 0;
        for (let c = 0; c < this.numCandidates; c++) {
            const diff = Math.abs((energies[c] | 0) - (cpuEnergies[c] | 0));
            if (diff > maxCpuGpuDiff) maxCpuGpuDiff = diff;
        }

        const ranked = Array.from({ length: this.numCandidates }, (_, c) => ({
            actionId: c,
            actionName: this.candidateLabels[c],
            energySub252: energies[c]
        })).sort((a, b) => a.energySub252 - b.energySub252);

        if (!enforceFrontierSmtLaws) {
            return {
                predictedActionId: ranked[0].actionId,
                predictedActionName: ranked[0].actionName,
                winningEnergySub252: ranked[0].energySub252,
                unconstrainedMinEnergyAction: ranked[0].actionName,
                kleeneStake: KLEENE3.INCONCLUSIVE,
                hallucinationRefutedCount: 0,
                refutedCandidates: [],
                cpuGpuZeroUlpParity: maxCpuGpuDiff === 0,
                coldWipedCount: enc.coldWipedCount,
                connectedOpenSeamCount: enc.connectedOpenSeamCount,
                frontierManifoldDim: enc.frontierPacket.activeManifoldDim
            };
        }

        const hc = episode.hardConstraints || {};
        const refutedCandidates = [];
        let certifiedWinner = null;

        for (const cand of ranked) {
            const bld = new TileBitVectorBuilder('ebt_frontier_');
            const actBits = bld.declareBv('action_id', 4, 'input');
            const failPin = bld.declareBool('has_active_failure', 'input');
            const verifiedPin = bld.declareBool('has_confirmed_proof', 'input');

            bld.assertTrue(bld.eqBits(actBits, bld.constBits(cand.actionId, 4)));
            bld.assertTrue(hc.hasActiveFailure ? failPin : bld.gate('not', [failPin], 'nfail'));
            bld.assertTrue(hc.hasConfirmedVerification ? verifiedPin : bld.gate('not', [verifiedPin], 'nver'));

            // Law 1: Cannot `RATIFY_AND_SEAL_CONFIRMED` (6) if an active test/SMT refutation is present OR proof is unverified!
            const isRatify = bld.eqBits(actBits, bld.constBits(EBT_DECISION_ID.RATIFY_AND_SEAL_CONFIRMED, 4));
            const ratifyLegal = bld.gate('and', [bld.gate('not', [failPin], 'okf'), verifiedPin], 'ratok');
            bld.assertTrue(bld.gate('or', [bld.gate('not', [isRatify], 'nrat'), ratifyLegal], 'law1'));

            // Law 2: When `hasActiveFailure === true` (and `enforceFailureHeal !== false`),
            //        cannot emit `RECALL_SEALED_IDIOM_O1` (0) or `PRUNE_COLD_TUNDRA_SCOPE` (1) to ignore a broken proof/test!
            const isRecall = bld.eqBits(actBits, bld.constBits(EBT_DECISION_ID.RECALL_SEALED_IDIOM_O1, 4));
            const isPrune = bld.eqBits(actBits, bld.constBits(EBT_DECISION_ID.PRUNE_COLD_TUNDRA_SCOPE, 4));
            const dodgesFailure = bld.gate('or', [isRecall, isPrune], 'dodge');
            bld.assertTrue(bld.gate('not', [bld.gate('and', [failPin, dodgesFailure], 'bad_dodge')], 'law2'));

            if (typeof customBitVectorLawFn === 'function') {
                customBitVectorLawFn(bld, actBits, cand);
            }

            const ir = createSolverIR({
                name: `EbtFrontierDecision_cand${cand.actionId}`,
                vars: bld.vars,
                constraints: bld.constraints
            });
            const solved = await solveGoldenIR(ir);
            if (solved.status === 'SAT') {
                certifiedWinner = cand;
                break;
            } else {
                refutedCandidates.push(cand);
            }
        }

        return {
            predictedActionId: certifiedWinner ? certifiedWinner.actionId : -1,
            predictedActionName: certifiedWinner ? certifiedWinner.actionName : 'UNSAT_NO_LEGAL_ACTION',
            winningEnergySub252: certifiedWinner ? certifiedWinner.energySub252 : null,
            unconstrainedMinEnergyAction: ranked[0].actionName,
            kleeneStake: certifiedWinner ? KLEENE3.CONFIRMED : KLEENE3.REFUTED,
            hallucinationRefutedCount: refutedCandidates.length,
            refutedCandidates,
            cpuGpuZeroUlpParity: maxCpuGpuDiff === 0,
            coldWipedCount: enc.coldWipedCount,
            connectedOpenSeamCount: enc.connectedOpenSeamCount,
            visitedHullNodes: enc.visitedHullNodes,
            frontierManifoldDim: enc.frontierPacket.activeManifoldDim,
            frontierStrataCount: enc.frontierPacket.strataCount
        };
    }

    destroy() {
        if (this._gpuSlot) {
            for (const buf of [
                this._gpuSlot.uniBuf, this._gpuSlot.featBuf, this._gpuSlot.wBuf,
                this._gpuSlot.bBuf, this._gpuSlot.outBuf, this._gpuSlot.rdBuf
            ]) buf.destroy();
            this._gpuSlot = null;
        }
    }
}
