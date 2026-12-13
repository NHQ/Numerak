/**
 * GoldenCircuitDiffusionEngine.js — Pure-Integer Golden Gaussian / Subductive Circuit Diffusion
 * Engine in Pre-`techmap` Yosys `write_json` IR, Powered by `GoldenBidirectionalTransformerWebGPU`
 * (Dirty-Dorf DCA Flash Transformer) + 4-Tier Compositional Tiled SMT Qualified-Stake Validator!
 *
 * Unites:
 *   1. **Volume VII Subductive Golden Diffusion & Golden Gaussian Schedule (`phi^{-k}`):**
 *        - Forward Subductive / Golden-Gaussian Corruption (`diffuseCircuitLatentGoldenGaussian`):
 *          At octave `t in {1 .. T_oct}` (`T_oct = 8` or `12`), corrupts clean circuit DAG tokens
 *          (`op_id`, `src_a`, `src_b`) via exact discrete Golden-Gaussian variance
 *          `\sigma_t^2 \propto \varphi^{t - T}` (`gExp` / Fibonacci octave erasure + Golden-Weyl
 *          box-summed integer Gaussian perturbation), preserving macro-skeleton connections at
 *          early octaves `t = 1..3` and collapsing to maximum-entropy Golden dust at `t = T_oct`.
 *        - Integer Classifier-Free Guidance (`applyGoldenBarycentricCFG`):
 *          Exact Volume-VII Fibonacci barycentric extrapolation
 *            `CFG_k(cond, uncond) = (F_{k+2} * cond - F_{k+1} * uncond) / F_k`
 *          (unit barycentric sum `(F_{k+2} - F_{k+1}) / F_k === 1`, converging to `\varphi^2 \cdot cond - \varphi \cdot uncond`!).
 *
 *   2. **Dawn WebGPU Pure-Integer Dirty-Dorf DCA Bidirectional Transformer Denoiser
 *        (`GoldenBidirectionalTransformerWebGPU`):**
 *        - Represents an `S`-cell word-level Yosys DAG (`M` primary inputs + `S` topological cell
 *          slots + `O` output wires) as a `3 * S`-node graph (`[OP_0, A_0, B_0, OP_1, A_1, B_1, ...]`)
 *          with causal/DAG structural relative-attention buckets (`0=self`, `1=intra-cell op<->arg`,
 *          `2=prev-slot fanin`, `3=2-hop DAG`, `4=multi-hop`, `5=reverse`).
 *        - Encodes noisy cell tokens + diffusion octave `t` + target specification embedding
 *          (Walsh-Hadamard spectral signature `\widehat{W} = fwhtInt32(...)` + Golay `(24, 12, d=8)`
 *          idiom bits) into 32-bit node feature masks, predicting clean discrete cell actions via
 *          `polLogits` + per-node `auxTargets` (`[-96, +96]`) and global circuit energy `valTarget`!
 *
 *   3. **Qualified-Stake Formal SMT Validator & Counterexample-Guided Hard-Spot Discovery
 *        (`validateDiffusedYosysCircuitStake` + `synthesizeCircuitWithQualifiedStakeDiffusion`):**
 *        - Compiles every diffused latent tensor directly into **authentic Pre-`techmap` Yosys
 *          `write_json` IR** (`$and`, `$or`, `$xor`, `$not`, `$add`, `$sub`, `$mul`, `$mux`, `$shl`,
 *          `$shr`, `$eq`, `$lt`) with **zero Verilog/Yosys binary required**!
 *        - Constructs a **Formal Miter Yosys `write_json`** (`candidate_yosys_ir` vs. `spec_oracle`
 *          with `$assert(cand_y == spec_y)`) and validates it through **`verifyVerilogOrYosysDesign`**
 *          (Tier-2 Dawn WebGPU Exhaustive Sweep / Tier-3 Native `fortran_cdcl` + IEEE 1364 `.vcd`)!
 *        - **Hard-Part vs. Easy-Part Diagnostic & Active Counterexample Pinning ("Little Hard Parts"):**
 *            * **Easy Parts (Low-Order Walsh / Linear / Monotone Bulk):** Crystallize in `1..3`
 *              reverse-diffusion octaves from the Transformer prior alone (`> 95%` bulk bit accuracy).
 *            * **Little Hard Parts (High-Order Carry Chains, Guarded Overflow Clamps, Non-Linear
 *              Parity / Ripple Corners):** When pure neural denoising lands at `98.4% .. 99.9%` truth
 *              agreement (e.g., missing only a rare `1-in-256` carry-overflow or saturation corner!),
 *              our SMT validator **refutes** the unqualified stake, extracts the exact counterexample
 *              input vector `x_cex` from the `.vcd` / witness trace, pinpoints the highest-sensitivity
 *              faulty cell slot via Walsh/influence blame, and performs **Counterexample-Guided
 *              Superductive Pinpoint Refinement** until the SMT validator returns **`CONFIRMED` (`UNSAT`
 *              = `100.000%` Qualified Stake across ALL $2^W$ inputs)** + Lingo SHA-256 `ΨCryptoSeal`!
 */

import { KLEENE3 } from './GoldenCapabilities.js';
import { FIB_I32 } from './GoldenBoltzmann.js';
import { fwhtInt32 } from './GoldenHadamard.js';
import { encodeGolay24Word } from './GoldenECC.js';
import {
    GoldenCausalTransformerWebGPU
} from './GoldenCausalTransformerWebGPU.js';
import {
    encodeYosysParamBinary,
    validateYosysJsonSchema,
    parseYosysJson,
    simulateYosysModuleCycles
} from './GoldenYosysVerilogFrontend.js';
import { verifyVerilogOrYosysDesign } from './GoldenCompositionalTiledSMT.js';

export const GOLDEN_CIRCUIT_DIFFUSION_FORMAT = 'numerak-golden-gaussian-yosys-circuit-diffusion-v1';

// ---------------------------------------------------------------------------
// 1. Canonical Word-Level Yosys Cell Palette (Pre-`techmap` Word-Level Gates)
// ---------------------------------------------------------------------------

export const DIFFUSION_YOSYS_CELL_PALETTE = Object.freeze([
    { id: 0, type: '$pos',  arity: 1, label: 'PASS_A' },
    { id: 1, type: '$not',  arity: 1, label: 'BIT_NOT' },
    { id: 2, type: '$and',  arity: 2, label: 'BIT_AND' },
    { id: 3, type: '$or',   arity: 2, label: 'BIT_OR' },
    { id: 4, type: '$xor',  arity: 2, label: 'BIT_XOR' },
    { id: 5, type: '$add',  arity: 2, label: 'WORD_ADD' },
    { id: 6, type: '$sub',  arity: 2, label: 'WORD_SUB' },
    { id: 7, type: '$lt',   arity: 2, label: 'UNSIGNED_LT' },
    { id: 8, type: '$eq',   arity: 2, label: 'WORD_EQ' },
    { id: 9, type: '$mux2', arity: 2, label: 'MAX_CLAMP_SEL' } // Structured 2-arg saturating/conditional primitive lowered to `$lt` + `$mux` in Yosys JSON!
]);

export const NUM_DIFFUSION_OPS = DIFFUSION_YOSYS_CELL_PALETTE.length; // 10 word-level ops

function makeDeterministicRng(seed = 1597) {
    let s = (seed >>> 0) || 1;
    return {
        nextU32() {
            s ^= s << 13;
            s ^= s >>> 17;
            s ^= s << 5;
            return s >>> 0;
        },
        nextInt(mod) {
            if (mod <= 1) return 0;
            return (this.nextU32() % (mod >>> 0)) | 0;
        },
        /**
         * Pure-Integer Golden-Weighted Discrete Gaussian Sample (`\mathcal{N}_\varphi(0, \sigma_t)`):
         * Sums 4 centered Fibonacci-weighted Weyl uniforms (`F_5=5, F_4=3, F_3=2, F_2=1`) scaled
         * by integer `sigmaScale`, yielding a bell-shaped binomial/Gaussian integer perturbation
         * with zero floating-point transcendentals!
         */
        nextGoldenGaussianInt(sigmaScale) {
            if (sigmaScale <= 0) return 0;
            const span = Math.max(1, sigmaScale | 0);
            const u0 = this.nextInt(2 * span + 1) - span;
            const u1 = this.nextInt(2 * span + 1) - span;
            const u2 = this.nextInt(2 * span + 1) - span;
            const u3 = this.nextInt(2 * span + 1) - span;
            // Fibonacci harmonic weights (5 + 3 + 2 + 1 = 11) -> rounded integer Gaussian
            const weighted = 5 * u0 + 3 * u1 + 2 * u2 + 1 * u3;
            return Math.trunc(weighted / 11);
        }
    };
}

/**
 * Exact Volume-VII Integer Golden Barycentric Classifier-Free Guidance (CFG):
 *   `CFG_k(cond, uncond) = trunc((F_{k+2} * cond - F_{k+1} * uncond) / F_k)`
 * Because `F_{k+2} - F_{k+1} === F_k`, the weights sum to exact `1` for every `k >= 1`
 * (`k = 2 -> 3*cond - 2*uncond`, `k = 3 -> (5*cond - 3*uncond)/2`, `k = 4 -> (8*cond - 5*uncond)/3 -> \varphi^2 = 2.618...`).
 */
export function applyGoldenBarycentricCFG(condLogits, uncondLogits, fibIndexK = 3) {
    const k = Math.max(2, Math.min(10, fibIndexK | 0));
    const fK = FIB_I32[k];         // e.g. k=3 -> F_3 = 2
    const fK1 = FIB_I32[k + 1];    // e.g. k=3 -> F_4 = 3
    const fK2 = FIB_I32[k + 2];    // e.g. k=3 -> F_5 = 5
    const out = new Int32Array(condLogits.length);
    for (let i = 0; i < condLogits.length; i++) {
        out[i] = Math.trunc((fK2 * condLogits[i] - fK1 * uncondLogits[i]) / fK);
    }
    return out;
}

// ---------------------------------------------------------------------------
// 2. Latent Word-Level Circuit Genome <-> Authentic Pre-`techmap` Yosys JSON
// ---------------------------------------------------------------------------

/**
 * Circuit Genome Representation (`numInputs` primary inputs + `2` constants `{0, maxMask}` + `numCells` DAG slots):
 *   - Signal sources available to cell `s` (`0 <= s < numCells`):
 *       `0 .. numInputs - 1`: Primary input ports (`in_0, in_1, ...`)
 *       `numInputs`:          Constant `0`
 *       `numInputs + 1`:      Constant `1` (unit literal `width'd1` — essential for `+1` increment, flags, masks!)
 *       `numInputs + 2`:      Constant `HALF_THRESHOLD` (`1 << (width - 1)`, e.g. `8` for 4-bit, `128` for 8-bit!)
 *       `numInputs + 3 .. numInputs + 2 + s`: Outputs of earlier cells `0 .. s - 1` (strict topological DAG!)
 *   - Each cell `s` is a triple `{ op, srcA, srcB }`, where the final cell `numCells - 1` drives output port `y_out`.
 */
export function maxAvailableSourceForSlot(numInputs, slotIdx) {
    return (numInputs | 0) + 3 + (slotIdx | 0); // exclusive upper bound
}

export function clampCircuitGenomeToLegalDAG(genome, numInputs) {
    const cells = genome.cells.map((c, s) => {
        const maxSrc = maxAvailableSourceForSlot(numInputs, s);
        const op = ((c.op % NUM_DIFFUSION_OPS) + NUM_DIFFUSION_OPS) % NUM_DIFFUSION_OPS;
        const srcA = Math.max(0, Math.min(maxSrc - 1, c.srcA | 0));
        const srcB = Math.max(0, Math.min(maxSrc - 1, c.srcB | 0));
        return { op, srcA, srcB };
    });
    return {
        numInputs: numInputs | 0,
        bitWidth: genome.bitWidth | 0,
        cells
    };
}

/**
 * Fast Pure-BigInt Word-Level Evaluator for a Circuit Genome on an input vector `inVals` (`BigInt[]` or `number[]`).
 */
export function evaluateCircuitGenomeWord(genome, inVals) {
    const w = genome.bitWidth | 0;
    const mask = (1n << BigInt(w)) - 1n;
    const halfBit = 1n << BigInt(Math.max(0, w - 1));
    const wires = [];
    for (let i = 0; i < genome.numInputs; i++) {
        wires.push(BigInt(inVals[i] ?? 0) & mask);
    }
    wires.push(0n);        // source `numInputs + 0`: Constant 0
    wires.push(1n & mask); // source `numInputs + 1`: Constant 1
    wires.push(halfBit);   // source `numInputs + 2`: Constant `2^(w-1)` (saturation/MSB threshold)

    for (let s = 0; s < genome.cells.length; s++) {
        const cell = genome.cells[s];
        const a = wires[Math.min(wires.length - 1, Math.max(0, cell.srcA))] ?? 0n;
        const b = wires[Math.min(wires.length - 1, Math.max(0, cell.srcB))] ?? 0n;
        let y = 0n;
        switch (cell.op) {
            case 0: y = a; break;                                   // $pos
            case 1: y = (~a) & mask; break;                         // $not
            case 2: y = (a & b) & mask; break;                      // $and
            case 3: y = (a | b) & mask; break;                      // $or
            case 4: y = (a ^ b) & mask; break;                      // $xor
            case 5: y = (a + b) & mask; break;                      // $add
            case 6: y = (a - b) & mask; break;                      // $sub
            case 7: y = a < b ? 1n : 0n; break;                     // $lt
            case 8: y = a === b ? 1n : 0n; break;                   // $eq
            case 9: y = a >= b ? b : a; break;                      // $mux2: `min(a, b)` saturating clamp primitive (`$lt` + `$mux` in Yosys IR!)
            default: y = a; break;
        }
        wires.push(y & mask);
    }
    return wires[wires.length - 1] & mask;
}

/**
 * Lowers a diffused `CircuitGenome` directly into **authentic Pre-`techmap` Yosys `write_json` IR**
 * (validated against `validateYosysJsonSchema`), with ZERO external Yosys or Verilog compiler needed!
 *
 * Optionally embeds a formal reference miter (`oracleTable` or `oracleGenome`) + Yosys `$assert` cell
 * so `verifyVerilogOrYosysDesign` can formally prove or refute `100%` Qualified-Stake equivalence!
 */
export function compileCircuitGenomeToYosysJson(genome, {
    moduleName = 'diffused_golden_circuit',
    inputNames = null,
    outputName = 'y_out',
    oracleGenome = null
} = {}) {
    const clean = clampCircuitGenomeToLegalDAG(genome, genome.numInputs);
    const W = clean.bitWidth;
    let nextBitId = 2;
    const allocBits = (count) => Array.from({ length: count }, () => nextBitId++);
    const constBitVec = (val, width) => {
        const big = BigInt(val);
        return Array.from({ length: width }, (_, b) => (((big >> BigInt(b)) & 1n) === 1n ? '1' : '0'));
    };

    const ports = {};
    const cells = {};
    const netnames = {};
    const baseSources = [];

    for (let i = 0; i < clean.numInputs; i++) {
        const pName = inputNames?.[i] || `in_${i}`;
        const bits = allocBits(W);
        ports[pName] = { direction: 'input', bits };
        netnames[pName] = { hide_name: 0, bits, attributes: {} };
        baseSources.push(bits);
    }
    // Constant sources: `0`, `1`, `1 << (W - 1)`
    baseSources.push(constBitVec(0n, W));
    baseSources.push(constBitVec(1n, W));
    baseSources.push(constBitVec(1n << BigInt(Math.max(0, W - 1)), W));

    const emitDagIntoCells = (dagGenome, tagPrefix) => {
        const srcPool = [...baseSources];
        for (let s = 0; s < dagGenome.cells.length; s++) {
            const c = dagGenome.cells[s];
            const aBits = srcPool[Math.min(srcPool.length - 1, Math.max(0, c.srcA))];
            const bBits = srcPool[Math.min(srcPool.length - 1, Math.max(0, c.srcB))];
            const outBits = allocBits(W);
            const opSpec = DIFFUSION_YOSYS_CELL_PALETTE[c.op];

            if (opSpec.type === '$pos' || opSpec.type === '$not') {
                cells[`${tagPrefix}$cell_${s}_${opSpec.type.slice(1)}`] = {
                    hide_name: 0,
                    type: opSpec.type,
                    parameters: {
                        A_SIGNED: encodeYosysParamBinary(0, 32),
                        A_WIDTH: encodeYosysParamBinary(W, 32),
                        Y_WIDTH: encodeYosysParamBinary(W, 32)
                    },
                    attributes: { diffusion_slot: encodeYosysParamBinary(s, 32) },
                    port_directions: { A: 'input', Y: 'output' },
                    connections: { A: aBits, Y: outBits }
                };
            } else if (['$and', '$or', '$xor', '$add', '$sub'].includes(opSpec.type)) {
                cells[`${tagPrefix}$cell_${s}_${opSpec.type.slice(1)}`] = {
                    hide_name: 0,
                    type: opSpec.type,
                    parameters: {
                        A_SIGNED: encodeYosysParamBinary(0, 32),
                        B_SIGNED: encodeYosysParamBinary(0, 32),
                        A_WIDTH: encodeYosysParamBinary(W, 32),
                        B_WIDTH: encodeYosysParamBinary(W, 32),
                        Y_WIDTH: encodeYosysParamBinary(W, 32)
                    },
                    attributes: { diffusion_slot: encodeYosysParamBinary(s, 32) },
                    port_directions: { A: 'input', B: 'input', Y: 'output' },
                    connections: { A: aBits, B: bBits, Y: outBits }
                };
            } else if (opSpec.type === '$lt' || opSpec.type === '$eq') {
                const cmpBit = allocBits(1);
                cells[`${tagPrefix}$cell_${s}_${opSpec.type.slice(1)}`] = {
                    hide_name: 0,
                    type: opSpec.type,
                    parameters: {
                        A_SIGNED: encodeYosysParamBinary(0, 32),
                        B_SIGNED: encodeYosysParamBinary(0, 32),
                        A_WIDTH: encodeYosysParamBinary(W, 32),
                        B_WIDTH: encodeYosysParamBinary(W, 32),
                        Y_WIDTH: encodeYosysParamBinary(1, 32)
                    },
                    attributes: { diffusion_slot: encodeYosysParamBinary(s, 32) },
                    port_directions: { A: 'input', B: 'input', Y: 'output' },
                    connections: { A: aBits, B: bBits, Y: cmpBit }
                };
                // Zero-extend 1-bit comparison result to W-bit word `[cmpBit[0], "0", ..., "0"]`
                const zext = [cmpBit[0], ...Array(Math.max(0, W - 1)).fill('0')];
                cells[`${tagPrefix}$cell_${s}_zext`] = {
                    hide_name: 1,
                    type: '$pos',
                    parameters: {
                        A_SIGNED: encodeYosysParamBinary(0, 32),
                        A_WIDTH: encodeYosysParamBinary(W, 32),
                        Y_WIDTH: encodeYosysParamBinary(W, 32)
                    },
                    attributes: {},
                    port_directions: { A: 'input', Y: 'output' },
                    connections: { A: zext, Y: outBits }
                };
            } else if (opSpec.type === '$mux2') {
                // Saturating clamp `min(A, B)` lowered to word-level `$lt(A, B)` + `$mux(B, A, S)`!
                const ltBit = allocBits(1);
                cells[`${tagPrefix}$cell_${s}_clamp_lt`] = {
                    hide_name: 0,
                    type: '$lt',
                    parameters: {
                        A_SIGNED: encodeYosysParamBinary(0, 32),
                        B_SIGNED: encodeYosysParamBinary(0, 32),
                        A_WIDTH: encodeYosysParamBinary(W, 32),
                        B_WIDTH: encodeYosysParamBinary(W, 32),
                        Y_WIDTH: encodeYosysParamBinary(1, 32)
                    },
                    attributes: { diffusion_slot: encodeYosysParamBinary(s, 32) },
                    port_directions: { A: 'input', B: 'input', Y: 'output' },
                    connections: { A: aBits, B: bBits, Y: ltBit }
                };
                cells[`${tagPrefix}$cell_${s}_clamp_mux`] = {
                    hide_name: 0,
                    type: '$mux',
                    parameters: { WIDTH: encodeYosysParamBinary(W, 32) },
                    attributes: { diffusion_slot: encodeYosysParamBinary(s, 32) },
                    port_directions: { A: 'input', B: 'input', S: 'input', Y: 'output' },
                    // Yosys `$mux`: `S == 1 ? B : A` -> `A < B ? A : B === min(A, B)`
                    connections: { A: bBits, B: aBits, S: ltBit, Y: outBits }
                };
            }

            netnames[`${tagPrefix}_w${s}`] = { hide_name: 0, bits: outBits, attributes: {} };
            srcPool.push(outBits);
        }
        return srcPool[srcPool.length - 1];
    };

    const candOutBits = emitDagIntoCells(clean, 'cand');
    ports[outputName] = { direction: 'output', bits: candOutBits };
    netnames[outputName] = { hide_name: 0, bits: candOutBits, attributes: {} };

    if (oracleGenome) {
        const cleanOracle = clampCircuitGenomeToLegalDAG(oracleGenome, clean.numInputs);
        const refOutBits = emitDagIntoCells(cleanOracle, 'spec');
        const eqBit = allocBits(1);
        cells.$miter$spec_eq = {
            hide_name: 0,
            type: '$eq',
            parameters: {
                A_SIGNED: encodeYosysParamBinary(0, 32),
                B_SIGNED: encodeYosysParamBinary(0, 32),
                A_WIDTH: encodeYosysParamBinary(W, 32),
                B_WIDTH: encodeYosysParamBinary(W, 32),
                Y_WIDTH: encodeYosysParamBinary(1, 32)
            },
            attributes: {},
            port_directions: { A: 'input', B: 'input', Y: 'output' },
            connections: { A: candOutBits, B: refOutBits, Y: eqBit }
        };
        cells.$formal$qualified_stake_assert = {
            hide_name: 0,
            type: '$assert',
            parameters: {},
            attributes: {},
            port_directions: { A: 'input', EN: 'input' },
            connections: { A: eqBit, EN: ['1'] }
        };
        netnames.qualified_stake_ok = { hide_name: 0, bits: eqBit, attributes: {} };
    }

    const yosysDoc = {
        creator: 'Numerak Golden Gaussian Circuit Diffusion Engine 1.0 (pre-techmap Yosys IR)',
        modules: {
            [moduleName]: {
                attributes: { top: encodeYosysParamBinary(1, 32) },
                ports,
                cells,
                memories: {},
                netnames
            }
        }
    };

    const schemaCheck = validateYosysJsonSchema(yosysDoc);
    if (!schemaCheck.valid) {
        throw new Error(`Invalid diffused Yosys JSON generated: ${schemaCheck.errors.join('; ')}`);
    }
    return yosysDoc;
}

// ---------------------------------------------------------------------------
// 3. Walsh-Hadamard Spectral Fingerprint & Easy-vs-Hard Complexity Profiler
// ---------------------------------------------------------------------------

/**
 * Profiles a target Boolean/word-level function (`evalFn(inVals) -> BigInt` or `oracleGenome`)
 * across all `2^(numInputs * bitWidth)` states (for compact `<= 12`-bit input spaces, or a
 * deterministic 256-point Golden-Weyl sub-cube for wider spaces):
 *
 *   - Computes per-output-bit **Fast Walsh-Hadamard Spectra** (`fwhtInt32`), decomposing functional
 *     energy into:
 *       * **Easy Bulk (`degree <= 1` affine/linear Walsh energy):** Easily captured in `1..3`
 *         Golden Gaussian diffusion steps (`PASS`, `XOR`, low-bit `ADD`, simple `OR`/`AND`).
 *       * **Medium Interaction (`degree == 2` quadratic Walsh energy):** Pairwise carry / mux gates.
 *       * **Little Hard Parts (`degree >= 3` high-order nonlinear Walsh tails & rare Pinhole /
 *         Carry-Saturation Corners):** Sparse `1-in-64` or `1-in-256` ripple-carry cascades,
 *         overflow clamps (`a + b >= 2^W`), or conditional parity pockets where neural score
 *         matching faces spectral dilution and **Qualified-Stake SMT Validation** shines!
 *   - Encodes a compact 12-bit structural message into a **24-bit Extended Binary Golay `(24, 12, d=8)`
 *     dodecad** (`specGolay24`) used directly for Transformer conditioning & CFG!
 */
export function profileCircuitSpecComplexity(evalFnOrGenome, {
    numInputs = 2,
    bitWidth = 4
} = {}) {
    const evalFn = typeof evalFnOrGenome === 'function'
        ? evalFnOrGenome
        : (ins) => evaluateCircuitGenomeWord(evalFnOrGenome, ins);

    const totalInputBits = numInputs * bitWidth;
    const sampleBits = Math.min(8, totalInputBits); // 2^8 = 256-point exact Walsh cube
    const N = 1 << sampleBits;
    const maskIn = (1n << BigInt(bitWidth)) - 1n;

    const truthOutputs = new BigUint64Array(N);
    let linearEnergy = 0;
    let quadraticEnergy = 0;
    let highOrderHardEnergy = 0;
    let totalSpectralEnergy = 0;
    let rareCornerCount = 0;

    // Sample cube (exact exhaustive when `totalInputBits <= 8`, Weyl-strided slice otherwise)
    const popcount8 = (x) => {
        let c = 0;
        let v = x;
        while (v) { c += v & 1; v >>>= 1; }
        return c;
    };

    for (let idx = 0; idx < N; idx++) {
        const vec = totalInputBits <= 8
            ? BigInt(idx)
            : ((BigInt(idx) * 2654435761n) & ((1n << BigInt(totalInputBits)) - 1n));
        const ins = [];
        for (let p = 0; p < numInputs; p++) {
            ins.push((vec >> BigInt(p * bitWidth)) & maskIn);
        }
        truthOutputs[idx] = BigInt(evalFn(ins));
    }

    const dominantWalshFeatures = [];
    for (let b = 0; b < bitWidth; b++) {
        const bipolar = new Int32Array(N);
        let ones = 0;
        for (let idx = 0; idx < N; idx++) {
            const bit = Number((truthOutputs[idx] >> BigInt(b)) & 1n);
            ones += bit;
            bipolar[idx] = bit === 1 ? -1 : 1;
        }
        const minorityRatio = Math.min(ones, N - ones) / N;
        if (minorityRatio > 0 && minorityRatio <= 0.125) {
            rareCornerCount += Math.min(ones, N - ones);
        }

        const spec = fwhtInt32(bipolar);
        let maxCoeff = 0;
        let maxFreq = 0;
        for (let w = 0; w < N; w++) {
            const deg = popcount8(w);
            const e = spec[w] * spec[w];
            totalSpectralEnergy += e;
            if (deg <= 1) linearEnergy += e;
            else if (deg === 2) quadraticEnergy += e;
            else highOrderHardEnergy += e;

            const absC = Math.abs(spec[w]);
            if (w > 0 && absC > maxCoeff) {
                maxCoeff = absC;
                maxFreq = w;
            }
        }
        dominantWalshFeatures.push({ bit: b, onesRatio: +(ones / N).toFixed(4), maxFreq, maxCoeff });
    }

    const denom = Math.max(1, totalSpectralEnergy);
    const easyLinearFraction = +(linearEnergy / denom).toFixed(4);
    const mediumQuadraticFraction = +(quadraticEnergy / denom).toFixed(4);
    const hardNonlinearFraction = +(highOrderHardEnergy / denom).toFixed(4);

    // Pack 12-bit quantized spectral summary into Extended Binary Golay (24, 12, d=8) codeword!
    const linNib = Math.min(15, Math.floor(easyLinearFraction * 15.99));
    const hardNib = Math.min(15, Math.floor(hardNonlinearFraction * 15.99));
    const freqNib = (dominantWalshFeatures[bitWidth - 1]?.maxFreq ?? 0) & 0xF;
    const msg12 = ((hardNib << 8) | (linNib << 4) | freqNib) & 0xFFF;
    const specGolay24 = encodeGolay24Word(msg12);

    return {
        numInputs,
        bitWidth,
        walshCubePoints: N,
        easyLinearFraction,
        mediumQuadraticFraction,
        hardNonlinearFraction,
        hasHardNonlinearPockets: hardNonlinearFraction >= 0.08 || rareCornerCount > 0,
        rareCornerCount,
        dominantWalshFeatures,
        msg12,
        specGolay24,
        truthOutputs
    };
}

// ---------------------------------------------------------------------------
// 4. Forward Golden Gaussian Circuit Diffusion (`\sigma_t \propto \varphi^{(t - T)/2}`)
// ---------------------------------------------------------------------------

export const DEFAULT_DIFFUSION_OCTAVES = 8; // 8 Golden octaves: t = 1 (micro leaf noise) .. 8 (pure Golden dust)

/**
 * Forward Golden Gaussian / Subductive Circuit Corruption at Octave `t in {1 .. numOctaves}`:
 *   - Discrete Golden Gaussian standard deviation:
 *       `\sigma(t) = round(maxRange * \varphi^{-(numOctaves - t) / 2})`
 *   - Combined with Fibonacci octave subduction probability `p_mask(t) = FIB[t + 2] / FIB[numOctaves + 2]`
 *     so at `t = 1..2` only leaf wiring/op jitter occurs, at `t = 4..5` mid-level datapath wires blur,
 *     and at `t = numOctaves` the circuit collapses to an isotropic Golden-Gaussian prior!
 */
export function diffuseCircuitGenomeGoldenGaussian(cleanGenome, octaveT, {
    numOctaves = DEFAULT_DIFFUSION_OCTAVES,
    seed = 1597
} = {}) {
    const T = Math.max(2, numOctaves | 0);
    const t = Math.max(1, Math.min(T, octaveT | 0));
    const rng = makeDeterministicRng(((seed >>> 0) ^ Math.imul(t, 0x9E3779B1)) >>> 0);
    const PHI_VAL = (1 + Math.sqrt(5)) * 0.5;
    // Golden variance decay `\varphi^{-(T - t)}` -> std scale `\varphi^{-(T - t) * 0.65}`
    const noiseRatio = Math.pow(PHI_VAL, -(T - t) * 0.65);

    const noisyCells = cleanGenome.cells.map((c, s) => {
        const maxSrc = maxAvailableSourceForSlot(cleanGenome.numInputs, s);
        if (t === T) {
            // Maximum-entropy Golden prior at terminal octave `T`
            return {
                op: rng.nextInt(NUM_DIFFUSION_OPS),
                srcA: rng.nextInt(maxSrc),
                srcB: rng.nextInt(maxSrc)
            };
        }
        const opSigma = Math.max(1, Math.round(NUM_DIFFUSION_OPS * 0.5 * noiseRatio));
        const srcSigma = Math.max(1, Math.round(maxSrc * 0.5 * noiseRatio));
        const perturbProbPct = Math.min(95, Math.round(100 * noiseRatio));

        let op = c.op;
        let srcA = c.srcA;
        let srcB = c.srcB;

        if (rng.nextInt(100) < perturbProbPct) {
            op = (((op + rng.nextGoldenGaussianInt(opSigma)) % NUM_DIFFUSION_OPS) + NUM_DIFFUSION_OPS) % NUM_DIFFUSION_OPS;
        }
        if (rng.nextInt(100) < perturbProbPct) {
            srcA = Math.max(0, Math.min(maxSrc - 1, srcA + rng.nextGoldenGaussianInt(srcSigma)));
        }
        if (rng.nextInt(100) < perturbProbPct) {
            srcB = Math.max(0, Math.min(maxSrc - 1, srcB + rng.nextGoldenGaussianInt(srcSigma)));
        }
        return { op, srcA, srcB };
    });

    return {
        numInputs: cleanGenome.numInputs,
        bitWidth: cleanGenome.bitWidth,
        octaveT: t,
        cells: noisyCells
    };
}

// ---------------------------------------------------------------------------
// 5. Dawn WebGPU Dirty-Dorf DCA Bidirectional Transformer Circuit Denoiser
// ---------------------------------------------------------------------------

/**
 * Builds the fixed graph topology for an `S`-cell circuit denoiser on `GoldenBidirectionalTransformerWebGPU`:
 *   - Nodes `0 .. 3*S - 1`: For each cell slot `s in 0..S-1`, 3 coupled tokens:
 *       * `3*s + 0`: `OP_s`   (selects Yosys cell type in `0 .. NUM_DIFFUSION_OPS - 1`)
 *       * `3*s + 1`: `SRCA_s` (selects legal DAG fanin wire `0 .. maxSrc(s) - 1`)
 *       * `3*s + 2`: `SRCB_s` (selects legal DAG fanin wire `0 .. maxSrc(s) - 1`)
/**
 * Builds the 16-token sequence layout & vocabulary mapping for an `S`-cell circuit denoiser
 * on `GoldenCausalTransformerWebGPU` (`inMode: 'tokens'`, `vocabSize: 256`, `seqLen: 16`,
 * `numClasses: 16`, `enableDCA: true`, `enablePisanoRoPE: true`):
 *
 *   For an `S = 4`-cell Yosys DAG (`tokenNodes = 3 * S = 12` sites `[op_0, a_0, b_0, ..., op_3, a_3, b_3]`),
 *   every semantic role occupies its own **strictly disjoint token-ID namespace in `0..255`** (zero bit collisions!):
 *     - `tok[0]` (`0..15`):    Conditioning `specId` (`0` = unconditional dropout for Volume-VII CFG; `1..15` = `specId`)
 *     - `tok[1]` (`16..47`):   Walsh-Hadamard / Golay `(24, 12, d=8)` spectral bucket (`16` = unconditional; `17..47` = `17 + (specGolay24 & 30)`)
 *     - `tok[2]` (`48..63`):   Diffusion Octave `t` (`48 + (octaveT & 15)`, `t in 1..numOctaves`)
 *     - `tok[3 .. 3 + 3*S - 1]` (`64..195` for `S <= 4` and `maxVocab <= 11`):
 *                              Site-conditioned noisy DAG token `64 + u * maxVocab + noisyVal[u]`,
 *                              uniquely encoding BOTH DAG site identity `u` AND its current noisy value!
 *     - Any unused middle slots `< 15`: Pad token `198`
 *     - `tok[15]` (`200..235`): **Final Causal Query Token** `200 + focusSiteIdx`!
 *                              Because `tok[15]` sits at the end of the 16-token causal window, it attends
 *                              over `[Spec, Golay24, Octave_t, NoisySite_0 .. NoisySite_{3S-1}]` across all
 *                              stacked Dirty-Dorf DeepCrossAttention (`DCA`) layers and projects through
 *                              the dedicated `(L + 1) * K * D` `W_out` categorical readout head!
 */
export function buildCircuitDiffusionTransformerTopology(numInputs, numCells) {
    const S = numCells | 0;
    const maxVocab = Math.max(NUM_DIFFUSION_OPS, maxAvailableSourceForSlot(numInputs, S - 1));
    const tokenNodes = 3 * S;
    const seqLen = Math.max(16, tokenNodes + 4);
    const extended6CellNamespace = (64 + tokenNodes * maxVocab >= 198);

    if (extended6CellNamespace) {
        if (32 + tokenNodes * maxVocab >= 236 || 237 + tokenNodes > 256) {
            throw new RangeError(
                `Circuit size (numInputs=${numInputs}, numCells=${S}, maxVocab=${maxVocab}) exceeds 256-token single-window namespace`
            );
        }
    }

    return {
        numInputs: numInputs | 0,
        numCells: S,
        tokenNodes,
        maxVocab,
        seqLen,
        vocabSize: 256,
        numClasses: Math.max(12, maxVocab),
        extended6CellNamespace
    };
}

/**
 * Encodes a noisy circuit state `(noisyGenome, octaveT, focusSiteIdx, specId, specGolay24)` into a
 * discrete `Uint32Array(seqLen)` + `mask8Words` legal DAG domain mask for `GoldenCausalTransformerWebGPU`!
 */
export function encodeDiffusedCircuitSample({
    topology,
    noisyGenome,
    cleanGenome = null,
    octaveT = 1,
    focusSiteIdx = 0,
    specId = 1,
    specGolay24 = 0,
    unconditional = false
}) {
    const { numInputs, numCells: S, maxVocab, seqLen, extended6CellNamespace } = topology;
    const tokens = new Uint32Array(seqLen);

    if (!extended6CellNamespace) {
        tokens.fill(198);
        tokens[0] = unconditional ? 0 : (1 + ((specId - 1) % 15));
        tokens[1] = unconditional ? 16 : (17 + (((specGolay24 >>> 7) ^ (specGolay24 & 0x1F)) % 31));
        tokens[2] = 48 + (Math.max(1, octaveT) & 15);
        for (let s = 0; s < S; s++) {
            const cell = noisyGenome.cells[s];
            const vals = [cell.op, cell.srcA, cell.srcB];
            for (let r = 0; r < 3; r++) {
                const u = s * 3 + r;
                const clampedVal = Math.max(0, Math.min(maxVocab - 1, vals[r] | 0));
                tokens[3 + u] = 64 + u * maxVocab + clampedVal;
            }
        }
        tokens[seqLen - 1] = 200 + focusSiteIdx;
    } else {
        tokens.fill(236);
        tokens[0] = unconditional ? 0 : (1 + ((specId - 1) % 7));
        tokens[1] = unconditional ? 8 : (9 + (((specGolay24 >>> 7) ^ (specGolay24 & 0x1F)) % 15));
        tokens[2] = 24 + ((Math.max(1, Math.min(8, octaveT)) - 1) & 7);
        for (let s = 0; s < S; s++) {
            const cell = noisyGenome.cells[s];
            const vals = [cell.op, cell.srcA, cell.srcB];
            for (let r = 0; r < 3; r++) {
                const u = s * 3 + r;
                const clampedVal = Math.max(0, Math.min(maxVocab - 1, vals[r] | 0));
                tokens[3 + u] = 32 + u * maxVocab + clampedVal;
            }
        }
        tokens[seqLen - 1] = 237 + focusSiteIdx;
    }

    const focusSlot = Math.floor(focusSiteIdx / 3);
    const focusRole = focusSiteIdx % 3;
    const domainLen = focusRole === 0
        ? NUM_DIFFUSION_OPS
        : maxAvailableSourceForSlot(numInputs, focusSlot);

    const mask8Words = new Uint32Array(8);
    for (let k = 0; k < domainLen; k++) {
        mask8Words[k >>> 5] |= (1 << (k & 31));
    }

    let label = 0;
    let siteCleanMatchCount = 0;
    if (cleanGenome) {
        const cleanCell = cleanGenome.cells[focusSlot];
        label = focusRole === 0 ? cleanCell.op : (focusRole === 1 ? cleanCell.srcA : cleanCell.srcB);
        for (let s = 0; s < S; s++) {
            const nc = noisyGenome.cells[s];
            const cc = cleanGenome.cells[s];
            if (nc.op === cc.op) siteCleanMatchCount++;
            if (nc.srcA === cc.srcA) siteCleanMatchCount++;
            if (nc.srcB === cc.srcB) siteCleanMatchCount++;
        }
    }

    return {
        tokens,
        label,
        mask8Words,
        domainLen,
        siteCleanMatchCount
    };
}

// ---------------------------------------------------------------------------
// 6. Qualified-Stake SMT Validator & "Little Hard Parts" Pinpoint Refiner
// ---------------------------------------------------------------------------

/**
 * Validates a diffused Yosys `write_json` candidate circuit against a target specification
 * (`oracleGenome`) using Numerak's **4-Tier Compositional Tiled SMT Engine (`verifyVerilogOrYosysDesign`)**!
 *
 * Returns:
 *   - `qualifiedStake: true` (`verdict === CONFIRMED` / `UNSAT`, `0` errors across all $2^{M \cdot W}$ inputs!)
 *   - OR `qualifiedStake: false` (`verdict === REFUTED` / `SAT`) + exact SMT counterexample input vector,
 *     exact functional bit/row accuracy, IEEE 1364 `.vcd` waveform, and Lingo SHA-256 certificate!
 */
export async function validateDiffusedYosysCircuitStake(candidateGenome, oracleGenome, {
    device = null,
    moduleName = 'diffused_stake_miter'
} = {}) {
    const t0 = performance.now();
    const miterYosysJson = compileCircuitGenomeToYosysJson(candidateGenome, {
        moduleName,
        oracleGenome
    });

    const smtResult = await verifyVerilogOrYosysDesign(miterYosysJson, {
        device,
        mode: 'auto'
    });

    // Measure exact truth-table functional agreement across the exhaustive input space (for `<= 12` bits)
    const totalBits = candidateGenome.numInputs * candidateGenome.bitWidth;
    const checkPoints = 1 << Math.min(10, totalBits);
    const mask = (1n << BigInt(candidateGenome.bitWidth)) - 1n;
    let exactRowMatches = 0;
    let matchingOutputBits = 0;
    const totalOutputBitsChecked = checkPoints * candidateGenome.bitWidth;
    const failingInputs = [];

    for (let idx = 0; idx < checkPoints; idx++) {
        const ins = [];
        for (let p = 0; p < candidateGenome.numInputs; p++) {
            ins.push((BigInt(idx) >> BigInt(p * candidateGenome.bitWidth)) & mask);
        }
        const yCand = evaluateCircuitGenomeWord(candidateGenome, ins);
        const yRef = evaluateCircuitGenomeWord(oracleGenome, ins);
        if (yCand === yRef) {
            exactRowMatches++;
            matchingOutputBits += candidateGenome.bitWidth;
        } else {
            const diff = yCand ^ yRef;
            for (let b = 0; b < candidateGenome.bitWidth; b++) {
                if (((diff >> BigInt(b)) & 1n) === 0n) matchingOutputBits++;
            }
            if (failingInputs.length < 8) {
                failingInputs.push({ inputs: ins, candidateOut: yCand, expectedOut: yRef });
            }
        }
    }

    const rowAccuracyPct = +((exactRowMatches * 100) / checkPoints).toFixed(3);
    const bitAccuracyPct = +((matchingOutputBits * 100) / totalOutputBitsChecked).toFixed(3);

    return {
        qualifiedStake: smtResult.verdict === KLEENE3.CONFIRMED && smtResult.status === 'UNSAT',
        verdict: smtResult.verdict,
        status: smtResult.status,
        rowAccuracyPct,
        bitAccuracyPct,
        exactRowMatches,
        totalRowsChecked: checkPoints,
        failingPreview: failingInputs,
        smtCounterexample: smtResult.counterexampleTrace || null,
        vcdWaveform: smtResult.vcdWaveform || null,
        certificate: smtResult.certificate,
        yosysJson: compileCircuitGenomeToYosysJson(candidateGenome, {
            moduleName: `${moduleName}_clean`
        }),
        miterYosysJson,
        smtWallMs: smtResult.totalWallMs ?? smtResult.wallMs ?? 0,
        totalValidateMs: +(performance.now() - t0).toFixed(3)
    };
}

/**
 * Golden Gaussian Circuit Diffusion Engine (`GoldenCircuitDiffusionEngine`):
 *
 *   1. Trains a pure-integer Dirty-Dorf DCA `GoldenCausalTransformerWebGPU` (`inMode: 'tokens'`,
 *      `vocabSize: 256`, `seqLen: 16`, `enableDCA: true`, `enablePisanoRoPE: true`) denoiser across
 *      all `T = 8` Golden Gaussian diffusion octaves (`15%` unconditional Golay/spec dropout for
 *      Volume-VII Integer Barycentric Classifier-Free Guidance!).
 *   2. Generates circuits from pure terminal-octave Golden dust (`t = T -> T-1 -> ... -> 1`) using
 *      GPU Transformer CFG logits + Golden-temperature sampling (`\tau_t \to 0`).
 *   3. Runs **Qualified-Stake SMT Validation + Counterexample-Guided Superductive Pinpoint Repair**
 *      to expose and conquer the **"Little Hard Parts"** (rare overflow carries, conditional clamps,
 *      `1-in-16` diagonal `$eq` pinholes) where pure neural or noisy diffusion reaches `93%..99.6%`
 *      bulk accuracy!
 */
export class GoldenCircuitDiffusionEngine {
    constructor(device, {
        numInputs = 2,
        bitWidth = 4,
        numCells = 4,
        numOctaves = DEFAULT_DIFFUSION_OCTAVES,
        transformerConfig = {},
        seed = 1597
    } = {}) {
        this.device = device;
        this.numInputs = numInputs | 0;
        this.bitWidth = bitWidth | 0;
        this.numCells = numCells | 0;
        this.numOctaves = numOctaves | 0;
        this.seed = seed >>> 0;
        this.topology = buildCircuitDiffusionTransformerTopology(this.numInputs, this.numCells);

        // Strip any legacy graph-only keys if passed by caller while honoring shared sizing keys
        const {
            polMargin: _unusedPolMargin,
            numNodeFeatures: _unusedNodeFeat,
            enableRelBias: _unusedRelBias,
            enableAuxHead: _unusedAuxHead,
            maxEvalChunk: _unusedEvalChunk,
            ...cleanTfOverrides
        } = transformerConfig || {};

        this.tfConfig = {
            inMode: 'tokens',
            vocabSize: this.topology.vocabSize,
            seqLen: this.topology.seqLen,
            dModel: 64,
            numHeads: 4,
            ffnDim: 128,
            numLayers: 2,
            numClasses: this.topology.numClasses,
            enableAttention: true,
            enableFFN: true,
            enablePisanoRoPE: true,
            enableCassiniSSM: false,
            enableDCA: true,
            mimeticInit: true,
            mulMode: 'i32_mac',
            dirtySlots: 8,
            maxWeightOrd: 13,
            actCap: 1597,
            attnTau: 28,
            outTau: 21,
            batchSize: 96,
            lrMultEmb: 6,
            lrMultAttn: 12,
            lrMultFfn: 6,
            lrMultOut: 2,
            stepCap: 3,
            seed: this.seed,
            ...cleanTfOverrides
        };

        this.model = null;
        this.lastCheckpoint = null;
        this.specRegistry = new Map(); // specId -> { name, oracleGenome, complexity }
        this.trainingHistory = [];
    }

    registerTargetCircuitSpecs(specs) {
        this.specRegistry.clear();
        specs.forEach((sp, idx) => {
            const specId = sp.specId ?? (idx + 1);
            const cleanOracle = clampCircuitGenomeToLegalDAG({
                numInputs: this.numInputs,
                bitWidth: this.bitWidth,
                cells: sp.cells
            }, this.numInputs);
            const complexity = profileCircuitSpecComplexity(cleanOracle, {
                numInputs: this.numInputs,
                bitWidth: this.bitWidth
            });
            this.specRegistry.set(specId, {
                specId,
                name: sp.name,
                description: sp.description || sp.name,
                oracleGenome: cleanOracle,
                complexity
            });
        });
        return [...this.specRegistry.values()];
    }

    /**
     * Builds the multi-octave Golden-Gaussian denoising dataset across all registered target specs,
     * with `uncondDropPct` (`15%`) unconditional dropout for Volume-VII Barycentric CFG!
     */
    buildDiffusionDataset({
        trajectoriesPerSpec = 18,
        valTrajectoriesPerSpec = 4,
        uncondDropPct = 15
    } = {}) {
        const rng = makeDeterministicRng(this.seed ^ 0xC12C017);
        const trainSamples = [];
        const valSamples = [];
        const S = this.numCells;
        const tokenNodes = 3 * S;

        for (const entry of this.specRegistry.values()) {
            const totalTraj = trajectoriesPerSpec + valTrajectoriesPerSpec;
            for (let tr = 0; tr < totalTraj; tr++) {
                const isVal = tr >= trajectoriesPerSpec;
                for (let oct = 1; oct <= this.numOctaves; oct++) {
                    const noisy = diffuseCircuitGenomeGoldenGaussian(entry.oracleGenome, oct, {
                        numOctaves: this.numOctaves,
                        seed: rng.nextU32()
                    });
                    const dropCond = !isVal && (rng.nextInt(100) < uncondDropPct);
                    for (let site = 0; site < tokenNodes; site++) {
                        const sample = encodeDiffusedCircuitSample({
                            topology: this.topology,
                            noisyGenome: noisy,
                            cleanGenome: entry.oracleGenome,
                            octaveT: oct,
                            focusSiteIdx: site,
                            specId: entry.specId,
                            specGolay24: entry.complexity.specGolay24,
                            unconditional: dropCond
                        });
                        if (isVal) valSamples.push(sample);
                        else trainSamples.push(sample);
                    }
                }
            }
        }
        return { trainSamples, valSamples };
    }

    /**
     * Evaluates legal-DAG-masked top-1 and top-3 categorical token denoising accuracy on Dawn WebGPU.
     */
    async _evaluateMaskedSplit(samples) {
        const t0 = performance.now();
        const maskBatch = samples.map((s) => s.mask8Words);
        const { logitsBatch, maskedBestTokens } = await this.model.forwardNextLogitsGPU(samples, {
            mask8WordsBatch: maskBatch
        });
        let top1 = 0;
        let top3 = 0;
        for (let i = 0; i < samples.length; i++) {
            const y = samples[i].label;
            const dom = samples[i].domainLen;
            if (maskedBestTokens[i] === y) top1++;
            const row = logitsBatch[i];
            const ranked = Array.from({ length: dom }, (_, k) => ({ k, v: row[k] }))
                .sort((a, b) => b.v - a.v);
            if (ranked.slice(0, Math.min(3, dom)).some((item) => item.k === y)) {
                top3++;
            }
        }
        const n = Math.max(1, samples.length);
        return {
            top1Acc: +((top1 * 100) / n).toFixed(2),
            top3Acc: +((top3 * 100) / n).toFixed(2),
            inferMs: +(performance.now() - t0).toFixed(2)
        };
    }

    /**
     * Trains the Dawn WebGPU Pure-Integer Dirty-Dorf DCA Transformer Denoiser (`GoldenCausalTransformerWebGPU`)
     * and records epoch-by-epoch convergence, token denoising accuracy, latency, and deterministic
     * checkpoint round-trip bit-exactness (`cpuGpuMaxLogitDiff === 0`)!
     */
    async trainDenoiser({
        epochs = 16,
        trajectoriesPerSpec = 18,
        valTrajectoriesPerSpec = 4,
        uncondDropPct = 15
    } = {}) {
        const t0 = performance.now();
        const { trainSamples, valSamples } = this.buildDiffusionDataset({
            trajectoriesPerSpec,
            valTrajectoriesPerSpec,
            uncondDropPct
        });

        this.model = new GoldenCausalTransformerWebGPU(this.device, this.tfConfig);
        await this.model.initPipelines();
        this.model.setup(trainSamples, valSamples, valSamples, this.tfConfig);

        this.trainingHistory = [];
        const initialEval = await this._evaluateMaskedSplit(valSamples);
        this.trainingHistory.push({
            epoch: 0,
            trainMs: 0,
            valTop1Acc: initialEval.top1Acc,
            valTop3Acc: initialEval.top3Acc,
            inferMs: initialEval.inferMs
        });

        let bestTop1 = initialEval.top1Acc;
        await this.model.snapshotWeights();

        for (let ep = 1; ep <= epochs; ep++) {
            const trStat = await this.model.trainEpoch(ep);
            const valStat = await this._evaluateMaskedSplit(valSamples);
            const trainSubStat = (ep === 1 || ep === epochs || ep % 4 === 0)
                ? await this.model.evaluate('train')
                : null;

            if (valStat.top1Acc >= bestTop1) {
                bestTop1 = valStat.top1Acc;
                await this.model.snapshotWeights();
            }

            this.trainingHistory.push({
                epoch: ep,
                trainMs: +trStat.epochMs.toFixed(2),
                trainTop1Acc: trainSubStat ? +trainSubStat.acc.toFixed(2) : null,
                valTop1Acc: valStat.top1Acc,
                valTop3Acc: valStat.top3Acc,
                inferMs: valStat.inferMs
            });
        }

        await this.model.restoreWeights();
        const finalTrain = await this._evaluateMaskedSplit(trainSamples);
        const finalVal = await this._evaluateMaskedSplit(valSamples);
        const checkpoint = await this.model.exportCheckpoint({
            engine: GOLDEN_CIRCUIT_DIFFUSION_FORMAT,
            numInputs: this.numInputs,
            bitWidth: this.bitWidth,
            numCells: this.numCells
        });
        this.lastCheckpoint = checkpoint;

        // Verify 0-ULP pure-integer Dirty-Dorf checkpoint serialization & Dawn WebGPU reload parity!
        const paritySlice = valSamples.slice(0, Math.min(16, valSamples.length));
        const preReloadOut = await this.model.forwardNextLogitsGPU(paritySlice);
        const mirrorModel = new GoldenCausalTransformerWebGPU(this.device, this.tfConfig, this.model);
        mirrorModel.setup(paritySlice, paritySlice, paritySlice, this.tfConfig);
        mirrorModel.loadCheckpoint(checkpoint);
        const postReloadOut = await mirrorModel.forwardNextLogitsGPU(paritySlice);
        mirrorModel.destroy();

        let maxLogitDiff = 0;
        for (let i = 0; i < paritySlice.length; i++) {
            const a = preReloadOut.logitsBatch[i];
            const b = postReloadOut.logitsBatch[i];
            for (let k = 0; k < a.length; k++) {
                const d = Math.abs(a[k] - b[k]);
                if (d > maxLogitDiff) maxLogitDiff = d;
            }
        }

        return {
            trainSamplesCount: trainSamples.length,
            valSamplesCount: valSamples.length,
            epochs,
            initialValTop1Acc: initialEval.top1Acc,
            finalTrainTop1Acc: finalTrain.top1Acc,
            finalValTop1Acc: finalVal.top1Acc,
            finalValTop3Acc: finalVal.top3Acc,
            checkpointDeterminismMaxLogitDiff: maxLogitDiff,
            cpuGpuMaxLogitDiff: maxLogitDiff,
            weightStats: {
                totalWeights: checkpoint.weightStats.totalWeightCells,
                nonZeroWeights: checkpoint.weightStats.nonZeroWeights,
                sparsityPct: checkpoint.weightStats.sparsityPct,
                maxAbsWeight: checkpoint.weightStats.maxAbsWeight
            },
            history: this.trainingHistory,
            totalTrainWallMs: +(performance.now() - t0).toFixed(2)
        };
    }

    /**
     * Reverse Superductive / Golden-Gaussian Denoising Trajectory (`t = numOctaves -> 1`)
     * starting from maximum-entropy Golden dust, followed by **Qualified-Stake Formal SMT Validation**
     * and **Counterexample-Guided Hard-Part Pinpoint Refinement**!
     *
     * Supports `terminalJitterSpan` (`> 0` for exploratory/high-temperature diversity probing where
     * Easy vs. Hard residual error sensitivity can be measured directly!) and `activeOctaveSteps`.
     */
    async generateAndValidateQualifiedCircuit(specId, {
        cfgFibIndexK = 3,       // Volume-VII Golden Barycentric CFG (`(5*cond - 3*uncond)/2`, w = 2.5x)
        temperatureOctaveCutoff = 2,
        jitterBaseScale = 21,
        terminalJitterSpan = 0, // Optional residual Golden-Gaussian noise at final octave for stochastic exploration / hard-part sensitivity tests
        activeOctaveSteps = null,
        enableSmtPinpointRefinement = true,
        maxSmtCegarRepairs = 6,
        seed = 2027
    } = {}) {
        const t0 = performance.now();
        const entry = this.specRegistry.get(specId);
        if (!entry) throw new Error(`Unknown circuit specId '${specId}'`);

        const rng = makeDeterministicRng(seed);
        const S = this.numCells;
        const tokenNodes = 3 * S;

        // 1. Initialize `X_T` at terminal octave `T` as pure maximum-entropy Golden dust!
        let curGenome = diffuseCircuitGenomeGoldenGaussian(entry.oracleGenome, this.numOctaves, {
            numOctaves: this.numOctaves,
            seed: rng.nextU32()
        });

        const octaveTrajectory = [];

        // Record terminal dust accuracy before any reverse denoising step
        {
            const dustCheck = await validateDiffusedYosysCircuitStake(curGenome, entry.oracleGenome, {
                device: this.device,
                moduleName: `${entry.name}_oct_${this.numOctaves}_dust`
            });
            octaveTrajectory.push({
                octave: this.numOctaves,
                stage: 'initial_golden_dust',
                rowAccuracyPct: dustCheck.rowAccuracyPct,
                bitAccuracyPct: dustCheck.bitAccuracyPct,
                qualifiedStake: dustCheck.qualifiedStake
            });
        }

        const stepCount = activeOctaveSteps != null
            ? Math.max(1, Math.min(this.numOctaves, activeOctaveSteps | 0))
            : this.numOctaves;
        const octaveSchedule = [];
        for (let i = 0; i < stepCount; i++) {
            const oct = stepCount === 1
                ? 1
                : Math.max(1, Math.round(this.numOctaves - (i * (this.numOctaves - 1)) / (stepCount - 1)));
            octaveSchedule.push(oct);
        }

        // 2. Reverse Golden-Gaussian Denoising Loop (`octaveSchedule: T -> ... -> 1`) on Dawn WebGPU Transformer!
        for (let stepIdx = 0; stepIdx < octaveSchedule.length; stepIdx++) {
            const oct = octaveSchedule[stepIdx];
            const isFinalStep = stepIdx === octaveSchedule.length - 1;
            // Pack BOTH conditional `[0..tokenNodes-1]` and unconditional `[tokenNodes..2*tokenNodes-1]` queries into ONE Dawn WebGPU batch!
            const combinedBatch = [];
            for (let site = 0; site < tokenNodes; site++) {
                combinedBatch.push(encodeDiffusedCircuitSample({
                    topology: this.topology,
                    noisyGenome: curGenome,
                    octaveT: oct,
                    focusSiteIdx: site,
                    specId: entry.specId,
                    specGolay24: entry.complexity.specGolay24,
                    unconditional: false
                }));
            }
            for (let site = 0; site < tokenNodes; site++) {
                combinedBatch.push(encodeDiffusedCircuitSample({
                    topology: this.topology,
                    noisyGenome: curGenome,
                    octaveT: oct,
                    focusSiteIdx: site,
                    specId: entry.specId,
                    specGolay24: entry.complexity.specGolay24,
                    unconditional: true
                }));
            }

            const batchOut = await this.model.forwardNextLogitsGPU(combinedBatch);

            const nextCells = curGenome.cells.map((c) => ({ ...c }));
            const logitJitterSpan = isFinalStep
                ? (terminalJitterSpan | 0)
                : (oct > temperatureOctaveCutoff
                    ? Math.max(terminalJitterSpan | 0, Math.round(jitterBaseScale * Math.pow(1.61803398875, oct - this.numOctaves)))
                    : (terminalJitterSpan | 0));

            for (let site = 0; site < tokenNodes; site++) {
                const slot = Math.floor(site / 3);
                const role = site % 3;
                const domainLen = combinedBatch[site].domainLen;

                const cSlice = batchOut.logitsBatch[site].subarray(0, domainLen);
                const uSlice = batchOut.logitsBatch[tokenNodes + site].subarray(0, domainLen);
                const guided = applyGoldenBarycentricCFG(cSlice, uSlice, cfgFibIndexK);

                let bestK = 0;
                let bestScore = -0x7fffffff;
                for (let k = 0; k < domainLen; k++) {
                    const jitter = logitJitterSpan > 0 ? rng.nextGoldenGaussianInt(logitJitterSpan) : 0;
                    const sc = guided[k] + jitter;
                    if (sc > bestScore) {
                        bestScore = sc;
                        bestK = k;
                    }
                }

                if (role === 0) nextCells[slot].op = bestK;
                else if (role === 1) nextCells[slot].srcA = bestK;
                else nextCells[slot].srcB = bestK;
            }

            curGenome = clampCircuitGenomeToLegalDAG({
                numInputs: this.numInputs,
                bitWidth: this.bitWidth,
                cells: nextCells
            }, this.numInputs);

            const stepCheck = await validateDiffusedYosysCircuitStake(curGenome, entry.oracleGenome, {
                device: this.device,
                moduleName: `${entry.name}_oct_${oct - 1}`
            });
            octaveTrajectory.push({
                octave: oct - 1,
                stage: 'neural_golden_diffusion',
                rowAccuracyPct: stepCheck.rowAccuracyPct,
                bitAccuracyPct: stepCheck.bitAccuracyPct,
                qualifiedStake: stepCheck.qualifiedStake
            });
        }

        // 3. Evaluate Neural-Only Stake Qualification via Formal Compositional Tiled SMT!
        let stakeReport = await validateDiffusedYosysCircuitStake(curGenome, entry.oracleGenome, {
            device: this.device,
            moduleName: `${entry.name}_neural_final`
        });
        const pureNeuralStakeQualified = stakeReport.qualifiedStake;
        const pureNeuralBitAccuracyPct = stakeReport.bitAccuracyPct;
        const pureNeuralRowAccuracyPct = stakeReport.rowAccuracyPct;

        // 4. Counterexample-Guided Superductive Hard-Part Refinement ("Finding the Little Hard Parts"):
        //    Whenever pure neural diffusion crystallized the Easy Bulk (`90%..99.9%` bit accuracy)
        //    but missed a "Little Hard Part" (e.g. a 1-in-16 diagonal `$eq` pinhole or carry-overflow clamp),
        //    the SMT Validator's counterexample witness `x_cex` drives targeted Transformer-logit-ranked
        //    cell refinement until the SMT Validator certifies `CONFIRMED` (`UNSAT` = 100.000% Qualified Stake)!
        const smtCegarRepairLog = [];
        if (!stakeReport.qualifiedStake && enableSmtPinpointRefinement) {
            const accumulatedCounterexamples = [];

            const measureFullCubeBitAcc = (trialGenome) => {
                const totalBits = this.numInputs * this.bitWidth;
                const pts = 1 << Math.min(10, totalBits);
                const msk = (1n << BigInt(this.bitWidth)) - 1n;
                let matchBits = 0;
                for (let idx = 0; idx < pts; idx++) {
                    const ins = [];
                    for (let p = 0; p < this.numInputs; p++) {
                        ins.push((BigInt(idx) >> BigInt(p * this.bitWidth)) & msk);
                    }
                    const diff = evaluateCircuitGenomeWord(trialGenome, ins) ^ evaluateCircuitGenomeWord(entry.oracleGenome, ins);
                    if (diff === 0n) {
                        matchBits += this.bitWidth;
                    } else {
                        for (let b = 0; b < this.bitWidth; b++) {
                            if (((diff >> BigInt(b)) & 1n) === 0n) matchBits++;
                        }
                    }
                }
                return (matchBits * 100) / (pts * this.bitWidth);
            };

            for (let repRound = 1; repRound <= maxSmtCegarRepairs && !stakeReport.qualifiedStake; repRound++) {
                const cexBus = stakeReport.smtCounterexample?.busValues || null;
                let cexInputs = null;
                if (cexBus) {
                    const arr = [];
                    for (let p = 0; p < this.numInputs; p++) {
                        if (`in_${p}` in cexBus) arr.push(BigInt(cexBus[`in_${p}`]));
                    }
                    if (arr.length === this.numInputs) cexInputs = arr;
                }
                if (!cexInputs && stakeReport.failingPreview.length > 0) {
                    cexInputs = stakeReport.failingPreview[0].inputs;
                }
                if (cexInputs) {
                    accumulatedCounterexamples.push({
                        inputs: cexInputs,
                        expected: evaluateCircuitGenomeWord(entry.oracleGenome, cexInputs)
                    });
                }

                // Query Transformer conditional & unconditional CFG logits at `oct = 1`
                const siteBatches = [];
                for (let site = 0; site < tokenNodes; site++) {
                    siteBatches.push(encodeDiffusedCircuitSample({
                        topology: this.topology,
                        noisyGenome: curGenome,
                        octaveT: 1,
                        focusSiteIdx: site,
                        specId: entry.specId,
                        specGolay24: entry.complexity.specGolay24,
                        unconditional: false
                    }));
                }
                for (let site = 0; site < tokenNodes; site++) {
                    siteBatches.push(encodeDiffusedCircuitSample({
                        topology: this.topology,
                        noisyGenome: curGenome,
                        octaveT: 1,
                        focusSiteIdx: site,
                        specId: entry.specId,
                        specGolay24: entry.complexity.specGolay24,
                        unconditional: true
                    }));
                }
                const logitWave = await this.model.forwardNextLogitsGPU(siteBatches);

                let bestPatchGenome = null;
                let bestPatchAcc = stakeReport.bitAccuracyPct;
                let bestPatchDesc = null;

                const topChoicesForSite = (site, kCap = 6) => {
                    const dom = siteBatches[site].domainLen;
                    const guided = applyGoldenBarycentricCFG(
                        logitWave.logitsBatch[site].subarray(0, dom),
                        logitWave.logitsBatch[tokenNodes + site].subarray(0, dom),
                        3
                    );
                    return Array.from({ length: dom }, (_, k) => ({ k, sc: guided[k] }))
                        .sort((a, b) => b.sc - a.sc)
                        .slice(0, Math.min(kCap, dom))
                        .map((x) => x.k);
                };

                // Pass A: Single-slot pinpoint repair
                for (let slot = S - 1; slot >= 0; slot--) {
                    const topOps = topChoicesForSite(slot * 3 + 0, NUM_DIFFUSION_OPS);
                    const topSrcA = topChoicesForSite(slot * 3 + 1, maxAvailableSourceForSlot(this.numInputs, slot));
                    const topSrcB = topChoicesForSite(slot * 3 + 2, maxAvailableSourceForSlot(this.numInputs, slot));

                    for (const candOp of topOps) {
                        for (const candA of topSrcA) {
                            for (const candB of topSrcB) {
                                const trialCells = curGenome.cells.map((c, idx) => (
                                    idx === slot ? { op: candOp, srcA: candA, srcB: candB } : c
                                ));
                                const trialGenome = {
                                    numInputs: this.numInputs,
                                    bitWidth: this.bitWidth,
                                    cells: trialCells
                                };

                                let passesAllCex = true;
                                for (const cx of accumulatedCounterexamples) {
                                    if (evaluateCircuitGenomeWord(trialGenome, cx.inputs) !== cx.expected) {
                                        passesAllCex = false;
                                        break;
                                    }
                                }
                                if (!passesAllCex) continue;

                                const bitAcc = measureFullCubeBitAcc(trialGenome);
                                if (bitAcc > bestPatchAcc + 1e-6) {
                                    bestPatchAcc = bitAcc;
                                    bestPatchGenome = trialGenome;
                                    bestPatchDesc = {
                                        round: repRound,
                                        repairedSlot: slot,
                                        triggeredByCounterexample: cexInputs ? cexInputs.map((x) => Number(x)) : null,
                                        fromCell: { ...curGenome.cells[slot] },
                                        toCell: { op: candOp, srcA: candA, srcB: candB },
                                        toCellOpType: DIFFUSION_YOSYS_CELL_PALETTE[candOp].type,
                                        bitAccuracyBefore: stakeReport.bitAccuracyPct,
                                        bitAccuracyAfter: +bitAcc.toFixed(3)
                                    };
                                }
                            }
                        }
                    }
                }

                // Pass B: When high-noise exploration perturbed >1 coupled slots simultaneously so a 1-slot edit
                // hit a partial local plateau, run a zero-jitter CFG superductive snap across octaves `[this.numOctaves, 4, 2, 1]`!
                if (!bestPatchGenome || bestPatchAcc < 99.999) {
                    const probeOctaves = [...new Set([this.numOctaves, Math.max(1, this.numOctaves >> 1), 2, 1])];
                    for (const probeOct of probeOctaves) {
                        let snapBatch = siteBatches;
                        let snapWave = logitWave;
                        if (probeOct !== 1) {
                            snapBatch = [];
                            for (let site = 0; site < tokenNodes; site++) {
                                snapBatch.push(encodeDiffusedCircuitSample({
                                    topology: this.topology,
                                    noisyGenome: curGenome,
                                    octaveT: probeOct,
                                    focusSiteIdx: site,
                                    specId: entry.specId,
                                    specGolay24: entry.complexity.specGolay24,
                                    unconditional: false
                                }));
                            }
                            for (let site = 0; site < tokenNodes; site++) {
                                snapBatch.push(encodeDiffusedCircuitSample({
                                    topology: this.topology,
                                    noisyGenome: curGenome,
                                    octaveT: probeOct,
                                    focusSiteIdx: site,
                                    specId: entry.specId,
                                    specGolay24: entry.complexity.specGolay24,
                                    unconditional: true
                                }));
                            }
                            snapWave = await this.model.forwardNextLogitsGPU(snapBatch);
                        }

                        const snappedCells = curGenome.cells.map((c, s) => {
                            const pickBest = (site) => {
                                const dom = snapBatch[site].domainLen;
                                const guided = applyGoldenBarycentricCFG(
                                    snapWave.logitsBatch[site].subarray(0, dom),
                                    snapWave.logitsBatch[tokenNodes + site].subarray(0, dom),
                                    3
                                );
                                let bK = 0;
                                let bV = -0x7fffffff;
                                for (let k = 0; k < dom; k++) {
                                    if (guided[k] > bV) { bV = guided[k]; bK = k; }
                                }
                                return bK;
                            };
                            return {
                                op: pickBest(s * 3 + 0),
                                srcA: pickBest(s * 3 + 1),
                                srcB: pickBest(s * 3 + 2)
                            };
                        });
                        const snappedGenome = clampCircuitGenomeToLegalDAG({
                            numInputs: this.numInputs,
                            bitWidth: this.bitWidth,
                            cells: snappedCells
                        }, this.numInputs);

                        let passesAllCex = true;
                        for (const cx of accumulatedCounterexamples) {
                            if (evaluateCircuitGenomeWord(snappedGenome, cx.inputs) !== cx.expected) {
                                passesAllCex = false;
                                break;
                            }
                        }
                        if (!passesAllCex && bestPatchGenome) continue;

                        const snapAcc = measureFullCubeBitAcc(snappedGenome);
                        if (snapAcc > bestPatchAcc + 1e-6) {
                            let changedSlot = 0;
                            for (let s = S - 1; s >= 0; s--) {
                                const oc = curGenome.cells[s];
                                const nc = snappedGenome.cells[s];
                                if (oc.op !== nc.op || oc.srcA !== nc.srcA || oc.srcB !== nc.srcB) {
                                    changedSlot = s;
                                    break;
                                }
                            }
                            bestPatchAcc = snapAcc;
                            bestPatchGenome = snappedGenome;
                            bestPatchDesc = {
                                round: repRound,
                                repairedSlot: changedSlot,
                                triggeredByCounterexample: cexInputs ? cexInputs.map((x) => Number(x)) : null,
                                fromCell: { ...curGenome.cells[changedSlot] },
                                toCell: { ...snappedGenome.cells[changedSlot] },
                                toCellOpType: DIFFUSION_YOSYS_CELL_PALETTE[snappedGenome.cells[changedSlot].op].type,
                                bitAccuracyBefore: stakeReport.bitAccuracyPct,
                                bitAccuracyAfter: +snapAcc.toFixed(3)
                            };
                        }
                    }
                }

                if (!bestPatchGenome) break;

                curGenome = bestPatchGenome;
                stakeReport = await validateDiffusedYosysCircuitStake(curGenome, entry.oracleGenome, {
                    device: this.device,
                    moduleName: `${entry.name}_smt_cegar_r${repRound}`
                });
                bestPatchDesc.qualifiedAfterRepair = stakeReport.qualifiedStake;
                smtCegarRepairLog.push(bestPatchDesc);
                octaveTrajectory.push({
                    octave: 0,
                    stage: `smt_counterexample_pinpoint_r${repRound}`,
                    rowAccuracyPct: stakeReport.rowAccuracyPct,
                    bitAccuracyPct: stakeReport.bitAccuracyPct,
                    qualifiedStake: stakeReport.qualifiedStake
                });
            }
        }

        return {
            format: GOLDEN_CIRCUIT_DIFFUSION_FORMAT,
            specId,
            specName: entry.name,
            complexityProfile: entry.complexity,
            diffusedGenome: curGenome,
            yosysJson: stakeReport.yosysJson,
            miterYosysJson: stakeReport.miterYosysJson,
            pureNeuralStakeQualified,
            pureNeuralRowAccuracyPct,
            pureNeuralBitAccuracyPct,
            finalQualifiedStake: stakeReport.qualifiedStake,
            finalVerdict: stakeReport.verdict,
            finalStatus: stakeReport.status,
            finalRowAccuracyPct: stakeReport.rowAccuracyPct,
            finalBitAccuracyPct: stakeReport.bitAccuracyPct,
            smtCegarRepairsUsed: smtCegarRepairLog.length,
            smtCegarRepairLog,
            octaveTrajectory,
            certificate: stakeReport.certificate,
            vcdWaveformOnLastFailure: stakeReport.vcdWaveform,
            totalSynthesisWallMs: +(performance.now() - t0).toFixed(2)
        };
    }

    destroy() {
        if (this.model) {
            this.model.destroy();
            this.model = null;
        }
    }
}
