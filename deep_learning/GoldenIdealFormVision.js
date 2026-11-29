/**
 * GoldenIdealFormVision: Pure-Integer 1-Way Platonic / Ideal Form Restoration
 * for the General Flash Bidirectional Golden DCA Transformer (`GoldenBidirectionalTransformerWebGPU`).
 *
 * Core Paradigm (Zero Classification Head):
 *   1. Encode any 28x28 grayscale/binary image into a 14x14 spatial token grid (N = 196 tokens,
 *      each token packing 32 pure-integer multi-threshold, local-gradient, and spatial-band bits
 *      so full 28x28 silhouette and shading detail are preserved).
 *   2. Train `GoldenBidirectionalTransformerWebGPU` purely 1-way on the dense per-token `aux` canvas
 *      (`Dirty Input X -> Restored Ideal Form Y_hat in [-128..+128]^196`), with `valWeight = 0` and
 *      no policy/classification head.
 *   3. Obtain classification strictly as a consequence of pure-integer metric distance from the
 *      restored canvas `Y_hat` to each class's Ideal Form `P_c` (L1 Manhattan & L2 squared).
 *   4. Supports BOTH:
 *      - Hand-Generated Platonic Ideal Forms (e.g., clean typographic canonical digits 0..9), and
 *      - Learned / Co-Evolved Ideal Forms discovered purely from data via alternating Platonic EM
 *        (essential for complex domains like Fashion-MNIST, and directly comparable on MNIST).
 */

import { buildGrid2DRelativeIndex } from './GoldenBidirectionalTransformerWebGPU.js';
import { compressRepresentation } from './GoldenLossyEnergyBottleneck.js';
import { fwhtInt32 } from './GoldenHadamard.js';

export const IDEAL_FORM_GRID_SIZE = 14;
export const IDEAL_FORM_TOKENS = IDEAL_FORM_GRID_SIZE * IDEAL_FORM_GRID_SIZE; // 196
export const IDEAL_FORM_GRID_SIZE_7 = 7;
export const IDEAL_FORM_TOKENS_7 = IDEAL_FORM_GRID_SIZE_7 * IDEAL_FORM_GRID_SIZE_7; // 49

export const MNIST_CLASS_NAMES = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
export const FASHION_CLASS_NAMES = [
    'T-shirt',
    'Trouser',
    'Pullover',
    'Dress',
    'Coat',
    'Sandal',
    'Shirt',
    'Sneaker',
    'Bag',
    'AnkleBoot'
];

let _cachedGrid14Topo = null;
let _cachedGrid7Topo = null;

/**
 * Returns the 14x14 2D grid topology descriptor for `GoldenBidirectionalTransformerWebGPU`.
 */
export function buildGrid14Topology() {
    if (!_cachedGrid14Topo) {
        _cachedGrid14Topo = {
            numNodes: IDEAL_FORM_TOKENS,
            gridSize: IDEAL_FORM_GRID_SIZE,
            relIdx: buildGrid2DRelativeIndex(IDEAL_FORM_GRID_SIZE)
        };
    }
    return _cachedGrid14Topo;
}

/**
 * Returns the 7x7 2D grid topology descriptor for fast CSP tuning and ablation runs.
 */
export function buildGrid7Topology() {
    if (!_cachedGrid7Topo) {
        _cachedGrid7Topo = {
            numNodes: IDEAL_FORM_TOKENS_7,
            gridSize: IDEAL_FORM_GRID_SIZE_7,
            relIdx: buildGrid2DRelativeIndex(IDEAL_FORM_GRID_SIZE_7)
        };
    }
    return _cachedGrid7Topo;
}

/**
 * Normalizes a 28x28 image array (either raw 0..255 grayscale or binary {0, 1})
 * into 0..255 integer intensity at pixel (r, c).
 */
function readPixel255(img784, idx, isBinary) {
    const v = img784[idx] | 0;
    return isBinary ? (v ? 255 : 0) : v;
}

function detectBinaryImage(img784) {
    let mx = 0;
    for (let i = 0; i < 784; i++) {
        if (img784[i] > mx) mx = img784[i];
        if (mx > 1) return false;
    }
    return true;
}

/**
 * Pure-integer 2x2 box downsample of a 28x28 image into a signed 14x14 canvas in [-120..+120].
 */
export function downsample28To14Signed(img784, isBinary = null) {
    const bin = isBinary === null ? detectBinaryImage(img784) : Boolean(isBinary);
    const out = new Int8Array(IDEAL_FORM_TOKENS);
    for (let pr = 0; pr < 14; pr++) {
        const r0 = pr * 2;
        const r1 = r0 + 1;
        for (let pc = 0; pc < 14; pc++) {
            const c0 = pc * 2;
            const c1 = c0 + 1;
            const s =
                readPixel255(img784, r0 * 28 + c0, bin) +
                readPixel255(img784, r0 * 28 + c1, bin) +
                readPixel255(img784, r1 * 28 + c0, bin) +
                readPixel255(img784, r1 * 28 + c1, bin);
            const avg255 = s >> 2; // 0..255
            const signed = Math.trunc(((avg255 - 128) * 120) / 128);
            out[pr * 14 + pc] = Math.max(-120, Math.min(120, signed));
        }
    }
    return out;
}

/**
 * Pure-integer 4x4 box downsample of a 28x28 image into a signed 7x7 canvas in [-120..+120].
 */
export function downsample28To7Signed(img784, isBinary = null) {
    const bin = isBinary === null ? detectBinaryImage(img784) : Boolean(isBinary);
    const out = new Int8Array(IDEAL_FORM_TOKENS_7);
    for (let pr = 0; pr < 7; pr++) {
        const rBase = pr * 4;
        for (let pc = 0; pc < 7; pc++) {
            const cBase = pc * 4;
            let s = 0;
            for (let dr = 0; dr < 4; dr++) {
                const rowOff = (rBase + dr) * 28 + cBase;
                s += readPixel255(img784, rowOff, bin) +
                    readPixel255(img784, rowOff + 1, bin) +
                    readPixel255(img784, rowOff + 2, bin) +
                    readPixel255(img784, rowOff + 3, bin);
            }
            const avg255 = s >> 4;
            const signed = Math.trunc(((avg255 - 128) * 120) / 128);
            out[pr * 7 + pc] = Math.max(-120, Math.min(120, signed));
        }
    }
    return out;
}

/**
 * Pure-integer 2x2 downsample of a signed 14x14 Ideal Form canvas into a signed 7x7 canvas.
 */
export function downsampleForm14To7(form14) {
    const out = new Int8Array(IDEAL_FORM_TOKENS_7);
    for (let pr = 0; pr < 7; pr++) {
        const r0 = pr * 2;
        const r1 = r0 + 1;
        for (let pc = 0; pc < 7; pc++) {
            const c0 = pc * 2;
            const c1 = c0 + 1;
            const avg = Math.trunc(
                (form14[r0 * 14 + c0] + form14[r0 * 14 + c1] + form14[r1 * 14 + c0] + form14[r1 * 14 + c1]) / 4
            );
            out[pr * 7 + pc] = Math.max(-120, Math.min(120, avg));
        }
    }
    return out;
}

/**
 * Encodes a 28x28 image into a 14x14 (N=196) 32-bit feature-mask sample for
 * `GoldenBidirectionalTransformerWebGPU` with ZERO classification head (`bestMove` omitted, `valTarget: 0`).
 *
 * 32-bit general visual patch bitmask per 2x2 cell `(pr, pc)`:
 *   Bits  0..3 : 4 sub-pixels >= 48  (exact 28x28 silhouette)
 *   Bits  4..7 : 4 sub-pixels >= 120 (mid-tone grayscale)
 *   Bits  8..11: 4 sub-pixels >= 192 (bright highlight / stroke core)
 *   Bits 12..15: Patch mean intensity thermometer (>= 32, >= 88, >= 144, >= 200)
 *   Bits 16..19: Local 2x2 directional edges (top>bot, bot>top, left>right, right>left)
 *   Bits 20..21: Diagonal stroke orientation (main-diag vs anti-diag)
 *   Bits 22..25: Exact 4-bit Gray code of row coordinate pr (0..13)
 *   Bits 26..29: Exact 4-bit Gray code of col coordinate pc (0..13)
 *   Bits 30..31: Interior core ring vs outer frame ring
 */
export function encodeImage28ToGrid14Sample(img784, {
    auxTargets = null,
    label = -1,
    isBinary = null
} = {}) {
    const bin = isBinary === null ? detectBinaryImage(img784) : Boolean(isBinary);
    const featMasks = new Uint32Array(IDEAL_FORM_TOKENS);

    for (let pr = 0; pr < 14; pr++) {
        const r0 = pr * 2;
        const r1 = r0 + 1;
        const rowGray = (pr ^ (pr >> 1)) & 15;
        const rowBits = rowGray << 22;
        const isRowBorder = pr <= 1 || pr >= 12;
        const isRowCenter = pr >= 3 && pr <= 10;

        for (let pc = 0; pc < 14; pc++) {
            const c0 = pc * 2;
            const c1 = c0 + 1;
            const tl = readPixel255(img784, r0 * 28 + c0, bin);
            const tr = readPixel255(img784, r0 * 28 + c1, bin);
            const bl = readPixel255(img784, r1 * 28 + c0, bin);
            const br = readPixel255(img784, r1 * 28 + c1, bin);

            const colGray = (pc ^ (pc >> 1)) & 15;
            let m = rowBits | (colGray << 26);
            if (isRowCenter && pc >= 3 && pc <= 10) m |= (1 << 30);
            if (isRowBorder || pc <= 1 || pc >= 12) m |= (1 << 31);

            // Exact 28x28 multi-threshold sub-pixels
            if (tl >= 48) m |= (1 << 0);
            if (tr >= 48) m |= (1 << 1);
            if (bl >= 48) m |= (1 << 2);
            if (br >= 48) m |= (1 << 3);

            if (tl >= 120) m |= (1 << 4);
            if (tr >= 120) m |= (1 << 5);
            if (bl >= 120) m |= (1 << 6);
            if (br >= 120) m |= (1 << 7);

            if (tl >= 192) m |= (1 << 8);
            if (tr >= 192) m |= (1 << 9);
            if (bl >= 192) m |= (1 << 10);
            if (br >= 192) m |= (1 << 11);

            const mean = (tl + tr + bl + br) >> 2;
            if (mean >= 32) m |= (1 << 12);
            if (mean >= 88) m |= (1 << 13);
            if (mean >= 144) m |= (1 << 14);
            if (mean >= 200) m |= (1 << 15);

            const top = (tl + tr) >> 1;
            const bot = (bl + br) >> 1;
            const left = (tl + bl) >> 1;
            const right = (tr + br) >> 1;
            if (top > bot + 24) m |= (1 << 16);
            if (bot > top + 24) m |= (1 << 17);
            if (left > right + 24) m |= (1 << 18);
            if (right > left + 24) m |= (1 << 19);

            const mainDiag = (tl + br) >> 1;
            const antiDiag = (tr + bl) >> 1;
            if (mainDiag > antiDiag + 28) m |= (1 << 20);
            if (antiDiag > mainDiag + 28) m |= (1 << 21);

            featMasks[pr * 14 + pc] = m >>> 0;
        }
    }

    return {
        featMasks,
        auxTargets: auxTargets ? Int8Array.from(auxTargets) : null,
        valTarget: 0,
        scoreHalfPts: 0,
        label
    };
}

/**
 * Encodes a 28x28 image into a compact 7x7 (N=49) 32-bit feature-mask sample (4x4 spatial cell per token)
 * for fast `GoldenDLHypervisor` CSP tuning loops.
 */
export function encodeImage28ToGrid7Sample(img784, {
    auxTargets = null,
    label = -1,
    isBinary = null
} = {}) {
    const bin = isBinary === null ? detectBinaryImage(img784) : Boolean(isBinary);
    const featMasks = new Uint32Array(IDEAL_FORM_TOKENS_7);

    const quadMean = (r0, c0) => (
        readPixel255(img784, r0 * 28 + c0, bin) +
        readPixel255(img784, r0 * 28 + c0 + 1, bin) +
        readPixel255(img784, (r0 + 1) * 28 + c0, bin) +
        readPixel255(img784, (r0 + 1) * 28 + c0 + 1, bin)
    ) >> 2;

    for (let pr = 0; pr < 7; pr++) {
        const rBase = pr * 4;
        const rowGray = (pr ^ (pr >> 1)) & 7;
        const rowBits = rowGray << 22;
        const isRowBorder = pr === 0 || pr === 6;
        const isRowCenter = pr >= 2 && pr <= 4;

        for (let pc = 0; pc < 7; pc++) {
            const cBase = pc * 4;
            const tl = quadMean(rBase, cBase);
            const tr = quadMean(rBase, cBase + 2);
            const bl = quadMean(rBase + 2, cBase);
            const br = quadMean(rBase + 2, cBase + 2);

            const colGray = (pc ^ (pc >> 1)) & 7;
            let m = rowBits | (colGray << 26);
            if (isRowCenter && pc >= 2 && pc <= 4) m |= (1 << 30);
            if (isRowBorder || pc === 0 || pc === 6) m |= (1 << 31);

            if (tl >= 40) m |= (1 << 0);
            if (tr >= 40) m |= (1 << 1);
            if (bl >= 40) m |= (1 << 2);
            if (br >= 40) m |= (1 << 3);

            if (tl >= 112) m |= (1 << 4);
            if (tr >= 112) m |= (1 << 5);
            if (bl >= 112) m |= (1 << 6);
            if (br >= 112) m |= (1 << 7);

            if (tl >= 184) m |= (1 << 8);
            if (tr >= 184) m |= (1 << 9);
            if (bl >= 184) m |= (1 << 10);
            if (br >= 184) m |= (1 << 11);

            const mean = (tl + tr + bl + br) >> 2;
            if (mean >= 28) m |= (1 << 12);
            if (mean >= 84) m |= (1 << 13);
            if (mean >= 140) m |= (1 << 14);
            if (mean >= 196) m |= (1 << 15);

            const top = (tl + tr) >> 1;
            const bot = (bl + br) >> 1;
            const left = (tl + bl) >> 1;
            const right = (tr + br) >> 1;
            if (top > bot + 20) m |= (1 << 16);
            if (bot > top + 20) m |= (1 << 17);
            if (left > right + 20) m |= (1 << 18);
            if (right > left + 20) m |= (1 << 19);

            const mainDiag = (tl + br) >> 1;
            const antiDiag = (tr + bl) >> 1;
            if (mainDiag > antiDiag + 24) m |= (1 << 20);
            if (antiDiag > mainDiag + 24) m |= (1 << 21);

            // Bit 25 & 29: peak/contrast flags inside the 4x4 block
            const mx = Math.max(tl, tr, bl, br);
            const mn = Math.min(tl, tr, bl, br);
            if (mx >= 160) m |= (1 << 25);
            if (mx - mn >= 64) m |= (1 << 29);

            featMasks[pr * 7 + pc] = m >>> 0;
        }
    }

    return {
        featMasks,
        auxTargets: auxTargets ? Int8Array.from(auxTargets) : null,
        valTarget: 0,
        scoreHalfPts: 0,
        label
    };
}

/**
 * Encodes a 28x28 image through Numerak's `GoldenLossyEnergyBottleneck` (`compressRepresentation`:
 * harmonic `quantx` ladder + 4D Hurwitz H4 lattice + 4-branch Fibonacci-Hadamard spectral plane)
 * and packs the resulting compressed rate-distortion + pure-integer `fwhtInt32` spectral features
 * onto a 14x14 (N=196) 32-bit feature-mask grid for `GoldenBidirectionalTransformerWebGPU`.
 */
export function encodeImage28WithBottleneck14(img784, {
    auxTargets = null,
    label = -1,
    isBinary = null,
    quantLevels = 13,
    h4Scale = 5,
    fibOrder = 2
} = {}) {
    const bin = isBinary === null ? detectBinaryImage(img784) : Boolean(isBinary);
    const raw255 = new Float64Array(784);
    for (let i = 0; i < 784; i++) raw255[i] = readPixel255(img784, i, bin);

    const comp = compressRepresentation(raw255, { quantLevels, h4Scale, fibOrder });
    const rec = comp.reconstructed;
    const bcode = comp.binaryCode;
    const rungs = comp.rungIndices;
    const h4Lat = comp.h4Lattice;
    const pHalf = Math.max(1, quantLevels >> 1);
    const pHigh = Math.max(1, (quantLevels * 3) >> 2);

    const featMasks = new Uint32Array(IDEAL_FORM_TOKENS);
    const spec4 = new Int32Array(4);

    for (let pr = 0; pr < 14; pr++) {
        const r0 = pr * 2;
        const r1 = r0 + 1;
        const rowGray = (pr ^ (pr >> 1)) & 15;
        const rowBits = rowGray << 22;
        const isRowBorder = pr <= 1 || pr >= 12;
        const isRowCenter = pr >= 3 && pr <= 10;

        for (let pc = 0; pc < 14; pc++) {
            const c0 = pc * 2;
            const c1 = c0 + 1;
            const i0 = r0 * 28 + c0;
            const i1 = r0 * 28 + c1;
            const i2 = r1 * 28 + c0;
            const i3 = r1 * 28 + c1;

            const v0 = Math.round(rec[i0]);
            const v1 = Math.round(rec[i1]);
            const v2 = Math.round(rec[i2]);
            const v3 = Math.round(rec[i3]);

            const colGray = (pc ^ (pc >> 1)) & 15;
            let m = rowBits | (colGray << 26);
            if (isRowCenter && pc >= 3 && pc <= 10) m |= (1 << 30);
            if (isRowBorder || pc <= 1 || pc >= 12) m |= (1 << 31);

            // Bits 0..3: GoldenLossyEnergyBottleneck binary Hadamard/Hurwitz visible code
            if (bcode[i0]) m |= (1 << 0);
            if (bcode[i1]) m |= (1 << 1);
            if (bcode[i2]) m |= (1 << 2);
            if (bcode[i3]) m |= (1 << 3);

            // Bits 4..7: H4-reconstructed mid-tone silhouette
            if (v0 >= 96) m |= (1 << 4);
            if (v1 >= 96) m |= (1 << 5);
            if (v2 >= 96) m |= (1 << 6);
            if (v3 >= 96) m |= (1 << 7);

            // Bits 8..11: H4-reconstructed bright stroke core
            if (v0 >= 176) m |= (1 << 8);
            if (v1 >= 176) m |= (1 << 9);
            if (v2 >= 176) m |= (1 << 10);
            if (v3 >= 176) m |= (1 << 11);

            // Bits 12..15: Exact pure-integer 4-point FWHT spectral coefficients of the H4 cell
            spec4[0] = v0;
            spec4[1] = v1;
            spec4[2] = v2;
            spec4[3] = v3;
            fwhtInt32(spec4);
            if (spec4[0] >= 128) m |= (1 << 12); // DC energy low
            if (spec4[0] >= 384) m |= (1 << 13); // DC energy high
            if (spec4[1] > 32) m |= (1 << 14);   // Horizontal FWHT polarity +
            if (spec4[1] < -32) m |= (1 << 15);  // Horizontal FWHT polarity -
            if (spec4[2] > 32) m |= (1 << 16);   // Vertical FWHT polarity +
            if (spec4[2] < -32) m |= (1 << 17);  // Vertical FWHT polarity -
            if (spec4[3] > 28) m |= (1 << 18);   // Diagonal FWHT polarity +
            if (spec4[3] < -28) m |= (1 << 19);  // Diagonal FWHT polarity -

            // Bits 20..21: Harmonic quantx rung occupancy & H4 half-coset detector
            const maxR = Math.max(rungs[i0], rungs[i1], rungs[i2], rungs[i3]);
            const minR = Math.min(rungs[i0], rungs[i1], rungs[i2], rungs[i3]);
            if (maxR >= pHalf && (maxR - minR) >= 2) m |= (1 << 20);
            const h4Frac = Math.abs(h4Lat[i0] - Math.round(h4Lat[i0]));
            if (maxR >= pHigh || h4Frac > 0.25) m |= (1 << 21);

            featMasks[pr * 14 + pc] = m >>> 0;
        }
    }

    return {
        sample: {
            featMasks,
            auxTargets: auxTargets ? Int8Array.from(auxTargets) : null,
            valTarget: 0,
            scoreHalfPts: 0,
            label
        },
        rateBpp: comp.rateBpp,
        distortionMSE: comp.distortionMSE
    };
}

/**
 * Encodes a 28x28 image through `GoldenLossyEnergyBottleneck` (`compressRepresentation`)
 * onto a compact 7x7 (N=49) 32-bit feature-mask grid for fast CSP tuning.
 */
export function encodeImage28WithBottleneck7(img784, {
    auxTargets = null,
    label = -1,
    isBinary = null,
    quantLevels = 13,
    h4Scale = 5,
    fibOrder = 2
} = {}) {
    const bin = isBinary === null ? detectBinaryImage(img784) : Boolean(isBinary);
    const raw255 = new Float64Array(784);
    for (let i = 0; i < 784; i++) raw255[i] = readPixel255(img784, i, bin);

    const comp = compressRepresentation(raw255, { quantLevels, h4Scale, fibOrder });
    const rec = comp.reconstructed;
    const bcode = comp.binaryCode;
    const rungs = comp.rungIndices;
    const pHalf = Math.max(1, quantLevels >> 1);

    const featMasks = new Uint32Array(IDEAL_FORM_TOKENS_7);
    const spec4 = new Int32Array(4);

    const qRec = (r0, c0) => Math.round((
        rec[r0 * 28 + c0] + rec[r0 * 28 + c0 + 1] +
        rec[(r0 + 1) * 28 + c0] + rec[(r0 + 1) * 28 + c0 + 1]
    ) * 0.25);
    const qBin = (r0, c0) => (
        bcode[r0 * 28 + c0] + bcode[r0 * 28 + c0 + 1] +
        bcode[(r0 + 1) * 28 + c0] + bcode[(r0 + 1) * 28 + c0 + 1]
    );
    const qRung = (r0, c0) => Math.max(
        rungs[r0 * 28 + c0], rungs[r0 * 28 + c0 + 1],
        rungs[(r0 + 1) * 28 + c0], rungs[(r0 + 1) * 28 + c0 + 1]
    );

    for (let pr = 0; pr < 7; pr++) {
        const rBase = pr * 4;
        const rowGray = (pr ^ (pr >> 1)) & 7;
        const rowBits = rowGray << 22;
        const isRowBorder = pr === 0 || pr === 6;
        const isRowCenter = pr >= 2 && pr <= 4;

        for (let pc = 0; pc < 7; pc++) {
            const cBase = pc * 4;
            const v0 = qRec(rBase, cBase);
            const v1 = qRec(rBase, cBase + 2);
            const v2 = qRec(rBase + 2, cBase);
            const v3 = qRec(rBase + 2, cBase + 2);

            const colGray = (pc ^ (pc >> 1)) & 7;
            let m = rowBits | (colGray << 26);
            if (isRowCenter && pc >= 2 && pc <= 4) m |= (1 << 30);
            if (isRowBorder || pc === 0 || pc === 6) m |= (1 << 31);

            if (qBin(rBase, cBase) >= 2) m |= (1 << 0);
            if (qBin(rBase, cBase + 2) >= 2) m |= (1 << 1);
            if (qBin(rBase + 2, cBase) >= 2) m |= (1 << 2);
            if (qBin(rBase + 2, cBase + 2) >= 2) m |= (1 << 3);

            if (v0 >= 88) m |= (1 << 4);
            if (v1 >= 88) m |= (1 << 5);
            if (v2 >= 88) m |= (1 << 6);
            if (v3 >= 88) m |= (1 << 7);

            if (v0 >= 168) m |= (1 << 8);
            if (v1 >= 168) m |= (1 << 9);
            if (v2 >= 168) m |= (1 << 10);
            if (v3 >= 168) m |= (1 << 11);

            spec4[0] = v0;
            spec4[1] = v1;
            spec4[2] = v2;
            spec4[3] = v3;
            fwhtInt32(spec4);
            if (spec4[0] >= 120) m |= (1 << 12);
            if (spec4[0] >= 360) m |= (1 << 13);
            if (spec4[1] > 28) m |= (1 << 14);
            if (spec4[1] < -28) m |= (1 << 15);
            if (spec4[2] > 28) m |= (1 << 16);
            if (spec4[2] < -28) m |= (1 << 17);
            if (spec4[3] > 24) m |= (1 << 18);
            if (spec4[3] < -24) m |= (1 << 19);

            const maxR = Math.max(
                qRung(rBase, cBase), qRung(rBase, cBase + 2),
                qRung(rBase + 2, cBase), qRung(rBase + 2, cBase + 2)
            );
            const mx = Math.max(v0, v1, v2, v3);
            const mn = Math.min(v0, v1, v2, v3);
            if (maxR >= pHalf) m |= (1 << 20);
            if (mx - mn >= 56) m |= (1 << 21);
            if (mx >= 160) m |= (1 << 25);
            if (spec4[0] >= 240) m |= (1 << 29);

            featMasks[pr * 7 + pc] = m >>> 0;
        }
    }

    return {
        sample: {
            featMasks,
            auxTargets: auxTargets ? Int8Array.from(auxTargets) : null,
            valTarget: 0,
            scoreHalfPts: 0,
            label
        },
        rateBpp: comp.rateBpp,
        distortionMSE: comp.distortionMSE
    };
}

/**
 * Reusable `GoldenDLHypervisor` CSP axes for 1-Way Ideal Form Restoration on
 * `GoldenBidirectionalTransformerWebGPU`, jointly tuning encoder species (Raw Patch vs
 * `GoldenLossyEnergyBottleneck`), depth, DCA depth-mixing, lossless remainder LR multipliers,
 * Golden attention temperature, Dirty-Dorf step cap, and bottleneck harmonic rung count.
 */
export function makeIdealFormVisionCSPAxes() {
    return [
        {
            name: 'species',
            band: 'fixed',
            label: 'Input Encoder Species',
            featureKey: 'encoderSpecies',
            channels: [
                { label: 'RawPatch', numeric: 0, patch: { encoderMode: 'raw' } },
                { label: 'LossyBottleneck-H4-FWHT', numeric: 1, patch: { encoderMode: 'bottleneck' } }
            ]
        },
        {
            name: 'numLayers',
            band: 'sampled',
            label: 'Transformer Depth',
            featureKey: 'numLayers',
            channels: [
                { label: 'L1', numeric: 1, patch: { numLayers: 1 } },
                { label: 'L2', numeric: 2, patch: { numLayers: 2 } }
            ]
        },
        {
            name: 'enableDCA',
            band: 'sampled',
            label: 'Golden DCA Depth Mixer',
            featureKey: 'enableDCA',
            channels: [
                { label: 'NoDCA', numeric: 0, patch: { enableDCA: false } },
                { label: 'DCA', numeric: 1, patch: { enableDCA: true } }
            ]
        },
        {
            name: 'lrMultBody',
            band: 'sampled',
            label: 'Body LR Divisor Mult',
            featureKey: 'lrMultBody',
            channels: [
                { label: '4x', numeric: 4, patch: { lrMultAttn: 4, lrMultFfn: 4, lrMultIn: 4 } },
                { label: '8x', numeric: 8, patch: { lrMultAttn: 8, lrMultFfn: 8, lrMultIn: 8 } },
                { label: '12x', numeric: 12, patch: { lrMultAttn: 12, lrMultFfn: 12, lrMultIn: 12 } },
                { label: '16x', numeric: 16, patch: { lrMultAttn: 16, lrMultFfn: 16, lrMultIn: 16 } }
            ]
        },
        {
            name: 'lrMultHead',
            band: 'sampled',
            label: 'Aux Head LR Mult',
            featureKey: 'lrMultHead',
            channels: [
                { label: '1x', numeric: 1, patch: { lrMultHead: 1 } },
                { label: '2x', numeric: 2, patch: { lrMultHead: 2 } },
                { label: '4x', numeric: 4, patch: { lrMultHead: 4 } }
            ]
        },
        {
            name: 'attnTau',
            band: 'sampled',
            label: 'Golden Attention Tau',
            featureKey: 'attnTau',
            channels: [
                { label: 'F8 (21)', numeric: 21, patch: { attnTau: 21 } },
                { label: 'F9 (34)', numeric: 34, patch: { attnTau: 34 } },
                { label: 'F10 (55)', numeric: 55, patch: { attnTau: 55 } }
            ]
        },
        {
            name: 'bnQuantLevels',
            band: 'sampled',
            label: 'Bottleneck Quantx Rungs',
            featureKey: 'bnQuantLevels',
            channels: [
                { label: 'F6 (8)', numeric: 8, patch: { bnQuantLevels: 8, bnH4Scale: 3 } },
                { label: 'F7 (13)', numeric: 13, patch: { bnQuantLevels: 13, bnH4Scale: 5 } },
                { label: 'F8 (21)', numeric: 21, patch: { bnQuantLevels: 21, bnH4Scale: 5 } }
            ]
        },
        {
            name: 'stepCap',
            band: 'sampled',
            label: 'Dirty-Dorf Step Cap',
            featureKey: 'stepCap',
            channels: [
                { label: 'Cap2', numeric: 2, patch: { stepCapHead: 2, stepCapBody: 2, stepCapIn: 2 } },
                { label: 'Cap3', numeric: 3, patch: { stepCapHead: 3, stepCapBody: 3, stepCapIn: 3 } },
                { label: 'Cap4', numeric: 4, patch: { stepCapHead: 4, stepCapBody: 3, stepCapIn: 3 } }
            ]
        }
    ];
}

/**
 * Hand-authored crisp Platonic Ideal Forms for digits 0..9 on a 14x14 canvas.
 * Zero dependency on any MNIST training image: pure hand-crafted canonical glyphs
 * with clear typographic geometry and strong pairwise L1 separation.
 *
 * Legend: '#' = +120 (solid ink), '+' = +56 (anti-aliased stroke shoulder), '.' = -120 (clean background).
 */
const HAND_DIGIT_GLYPHS_14 = [
    // 0: Clean symmetric oval
    [
        '..............',
        '....######....',
        '...##++++##...',
        '..##......##..',
        '..##......##..',
        '..##......##..',
        '..##......##..',
        '..##......##..',
        '..##......##..',
        '..##......##..',
        '..##......##..',
        '...##++++##...',
        '....######....',
        '..............'
    ],
    // 1: Crisp pillar with top serif & balanced base
    [
        '..............',
        '......##......',
        '.....###......',
        '....####......',
        '......##......',
        '......##......',
        '......##......',
        '......##......',
        '......##......',
        '......##......',
        '......##......',
        '......##......',
        '...########...',
        '..............'
    ],
    // 2: Curved top arch, clean diagonal, flat foot
    [
        '..............',
        '...#######....',
        '..##+++++##...',
        '..##.....##...',
        '.........##...',
        '........##....',
        '.......##.....',
        '......##......',
        '.....##.......',
        '....##........',
        '...##.........',
        '..#########...',
        '..#########...',
        '..............'
    ],
    // 3: Distinct double-lobed upper & lower curves
    [
        '..............',
        '...#######....',
        '..##+++++##...',
        '.........##...',
        '.........##...',
        '........##....',
        '.....####.....',
        '........##....',
        '.........##...',
        '.........##...',
        '..##.....##...',
        '..##+++++##...',
        '...#######....',
        '..............'
    ],
    // 4: Sharp open top-left, strong crossbar, clean right stem
    [
        '..............',
        '........##....',
        '.......###....',
        '......####....',
        '.....##.##....',
        '....##..##....',
        '...##...##....',
        '..##....##....',
        '..##########..',
        '..##########..',
        '........##....',
        '........##....',
        '........##....',
        '..............'
    ],
    // 5: Flat top bar, left vertical drop, rounded lower belly
    [
        '..............',
        '..#########...',
        '..#########...',
        '..##..........',
        '..##..........',
        '..#######.....',
        '..##++++##....',
        '........##....',
        '.........##...',
        '.........##...',
        '..##.....##...',
        '..##++++##....',
        '...######.....',
        '..............'
    ],
    // 6: Curved top-right hook descending into closed bottom loop
    [
        '..............',
        '.....######...',
        '...###++++##..',
        '..##..........',
        '..##..........',
        '..##..........',
        '..########....',
        '..###++++##...',
        '..##......##..',
        '..##......##..',
        '..##......##..',
        '...##++++##...',
        '....######....',
        '..............'
    ],
    // 7: Crisp horizontal bar and bold right-to-left sweep
    [
        '..............',
        '..##########..',
        '..##########..',
        '..........##..',
        '.........##...',
        '........##....',
        '.......##.....',
        '......##......',
        '.....##.......',
        '.....##.......',
        '....##........',
        '....##........',
        '....##........',
        '..............'
    ],
    // 8: Distinct twin stacked closed loops with pinched waist
    [
        '..............',
        '....######....',
        '...##++++##...',
        '..##......##..',
        '..##......##..',
        '...##....##...',
        '....######....',
        '...##....##...',
        '..##......##..',
        '..##......##..',
        '..##......##..',
        '...##++++##...',
        '....######....',
        '..............'
    ],
    // 9: Closed upper loop with right descending hook
    [
        '..............',
        '....######....',
        '...##++++##...',
        '..##......##..',
        '..##......##..',
        '..##......##..',
        '...##++++###..',
        '....########..',
        '..........##..',
        '..........##..',
        '.........##...',
        '...##+++##....',
        '....#####.....',
        '..............'
    ]
];

export function buildHandGeneratedDigitForms14() {
    const forms = HAND_DIGIT_GLYPHS_14.map((rows) => {
        const arr = new Int8Array(IDEAL_FORM_TOKENS);
        for (let r = 0; r < 14; r++) {
            const line = rows[r];
            for (let c = 0; c < 14; c++) {
                const ch = line[c];
                arr[r * 14 + c] = ch === '#' ? 120 : (ch === '+' ? 48 : -120);
            }
        }
        return arr;
    });
    return { forms, ...measureIdealFormSeparation(forms) };
}

/**
 * Pure-integer empirical archetype discovery from training images (`Uint8Array(784)` per class).
 * Works domain-agnostically on Fashion-MNIST, MNIST, or any 28x28 visual category set:
 *   1. Computes exact pure-integer 14x14 per-class mean intensity canvas.
 *   2. Contrast-normalizes each class into [-120..+120] preserving silhouette and internal shading.
 */
export function discoverInitialIdealForms14(classImages784, { isBinary = null } = {}) {
    const numClasses = classImages784.length;
    const forms = [];

    for (let c = 0; c < numClasses; c++) {
        const imgs = classImages784[c];
        const sum = new Int32Array(IDEAL_FORM_TOKENS);
        const count = Math.max(1, imgs.length);
        const bin = isBinary === null && imgs.length > 0 ? detectBinaryImage(imgs[0]) : Boolean(isBinary);

        for (let i = 0; i < imgs.length; i++) {
            const img = imgs[i];
            for (let pr = 0; pr < 14; pr++) {
                const r0 = pr * 2;
                const r1 = r0 + 1;
                for (let pc = 0; pc < 14; pc++) {
                    const c0 = pc * 2;
                    const c1 = c0 + 1;
                    const avg = (
                        readPixel255(img, r0 * 28 + c0, bin) +
                        readPixel255(img, r0 * 28 + c1, bin) +
                        readPixel255(img, r1 * 28 + c0, bin) +
                        readPixel255(img, r1 * 28 + c1, bin)
                    ) >> 2;
                    sum[pr * 14 + pc] += avg;
                }
            }
        }

        const mean = new Int32Array(IDEAL_FORM_TOKENS);
        let lo = 255;
        let hi = 0;
        for (let n = 0; n < IDEAL_FORM_TOKENS; n++) {
            const m = Math.trunc(sum[n] / count);
            mean[n] = m;
            if (m < lo) lo = m;
            if (m > hi) hi = m;
        }
        const span = Math.max(1, hi - lo);
        const form = new Int8Array(IDEAL_FORM_TOKENS);
        for (let n = 0; n < IDEAL_FORM_TOKENS; n++) {
            // Map [lo..hi] cleanly into [-120..+120] in pure integer arithmetic
            const scaled = Math.trunc(((mean[n] - lo) * 240) / span) - 120;
            form[n] = Math.max(-120, Math.min(120, scaled));
        }
        forms.push(form);
    }

    return { forms, ...measureIdealFormSeparation(forms) };
}

/**
 * Pure-Integer Platonic EM M-Step: Co-evolves the Ideal Forms alongside the Bidirectional Transformer.
 *
 * For each class c:
 *   - Consensus Pull: gently moves P_c toward the Transformer's mean restored output for class c
 *     (making the ideal form match the cleanest geometry the network constructs).
 *   - Nearest-Rival Repulsion: pushes P_c away from its closest colliding rival class P_{c*}
 *     (automatically sharpening distinguishing strokes, collars, cuffs, heels, and closures).
 *   - Natural Anchor: keeps a gentle tether to the original visual archetype so learned forms
 *     remain crisp, interpretable visual prototypes instead of drifting into abstract codes.
 */
export function refineIdealFormsEM(currentForms, anchorForms, restoredFlat, labels, {
    pullNum = 1,
    pullDen = 4,
    repelNum = 1,
    repelDen = 6,
    anchorNum = 1,
    anchorDen = 8
} = {}) {
    const C = currentForms.length;
    const N = currentForms[0]?.length || IDEAL_FORM_TOKENS;
    const sums = Array.from({ length: C }, () => new Int32Array(N));
    const counts = new Int32Array(C);

    for (let i = 0; i < labels.length; i++) {
        const c = labels[i];
        if (c < 0 || c >= C) continue;
        counts[c]++;
        const base = i * N;
        const sc = sums[c];
        for (let n = 0; n < N; n++) sc[n] += restoredFlat[base + n];
    }

    // Identify closest rival prototype for each class by exact pure-integer L1 distance
    const nearestRival = new Int32Array(C);
    for (let c = 0; c < C; c++) {
        let bestD = 0x7FFFFFFF;
        let bestR = (c + 1) % C;
        for (let o = 0; o < C; o++) {
            if (o === c) continue;
            let d = 0;
            for (let n = 0; n < N; n++) d += Math.abs(currentForms[c][n] - currentForms[o][n]);
            if (d < bestD) { bestD = d; bestR = o; }
        }
        nearestRival[c] = bestR;
    }

    const nextForms = [];
    let totalDelta = 0;
    for (let c = 0; c < C; c++) {
        const cur = currentForms[c];
        const anc = anchorForms[c];
        const riv = currentForms[nearestRival[c]];
        const cnt = Math.max(1, counts[c]);
        const next = new Int8Array(N);

        for (let n = 0; n < N; n++) {
            const consensus = counts[c] > 0 ? Math.trunc(sums[c][n] / cnt) : cur[n];
            const dPull = Math.trunc(((consensus - cur[n]) * pullNum) / pullDen);
            const dRepel = Math.trunc(((cur[n] - riv[n]) * repelNum) / repelDen);
            const dAnchor = Math.trunc(((anc[n] - cur[n]) * anchorNum) / anchorDen);
            const v = Math.max(-120, Math.min(120, cur[n] + dPull + dRepel + dAnchor));
            next[n] = v;
            totalDelta += Math.abs(v - cur[n]);
        }
        nextForms.push(next);
    }

    return {
        forms: nextForms,
        avgPixelShift: +(totalDelta / (C * N)).toFixed(2),
        ...measureIdealFormSeparation(nextForms)
    };
}

/**
 * Measures pairwise L1 separation across the set of Ideal Forms (higher = cleaner metric geometry).
 */
export function measureIdealFormSeparation(forms) {
    const C = forms.length;
    const N = forms[0]?.length || IDEAL_FORM_TOKENS;
    let minL1 = 0x7FFFFFFF;
    let sumL1 = 0;
    let pairs = 0;
    let closestPair = [0, 1];

    for (let a = 0; a < C; a++) {
        for (let b = a + 1; b < C; b++) {
            let d = 0;
            for (let n = 0; n < N; n++) d += Math.abs(forms[a][n] - forms[b][n]);
            if (d < minL1) {
                minL1 = d;
                closestPair = [a, b];
            }
            sumL1 += d;
            pairs++;
        }
    }

    return {
        minPairL1PerPixel: +(minL1 / N).toFixed(2),
        meanPairL1PerPixel: +(sumL1 / Math.max(1, pairs * N)).toFixed(2),
        closestPair
    };
}

/**
 * Classifies a single restored canvas (7x7 or 14x14) strictly by pure-integer distance to each Ideal Form.
 * Returns nearest class (L1 and L2), best/second-best distances, and geometric separation margin.
 */
export function classifyByIdealFormDistance(canvasFlat, idealForms, offset = 0) {
    const C = idealForms.length;
    const N = idealForms[0]?.length || IDEAL_FORM_TOKENS;
    let bestL1Class = 0;
    let bestL1 = 0x7FFFFFFF;
    let secondL1 = 0x7FFFFFFF;

    let bestL2Class = 0;
    let bestL2 = 0x7FFFFFFF;

    for (let c = 0; c < C; c++) {
        const proto = idealForms[c];
        let d1 = 0;
        let d2 = 0;
        for (let n = 0; n < N; n++) {
            const diff = canvasFlat[offset + n] - proto[n];
            d1 += diff < 0 ? -diff : diff;
            d2 += diff * diff;
        }
        if (d1 < bestL1) {
            secondL1 = bestL1;
            bestL1 = d1;
            bestL1Class = c;
        } else if (d1 < secondL1) {
            secondL1 = d1;
        }
        if (d2 < bestL2) {
            bestL2 = d2;
            bestL2Class = c;
        }
    }

    return {
        predL1: bestL1Class,
        predL2: bestL2Class,
        distL1: bestL1,
        secondDistL1: secondL1,
        marginL1: secondL1 - bestL1,
        distL2: bestL2
    };
}

/**
 * Evaluates a batch of Transformer-restored canvases strictly by distance to `idealForms`,
 * reporting L1 accuracy, L2 accuracy, restoration MAE vs true ideal form, margin calibration
 * (correct vs incorrect predictions), per-class accuracy, and optional raw-input baseline.
 */
export function evaluateIdealFormRestoration(restoredFlat, labels, idealForms, {
    rawCanvases14 = null,
    classNames = MNIST_CLASS_NAMES
} = {}) {
    const count = labels.length;
    const C = idealForms.length;
    const N = idealForms[0]?.length || IDEAL_FORM_TOKENS;

    let okL1 = 0;
    let okL2 = 0;
    let rawOkL1 = 0;
    let trueFormMaeSum = 0;
    let trueFormSignOk = 0;
    let correctMarginSum = 0;
    let wrongMarginSum = 0;
    let wrongCount = 0;

    const perClassTotal = new Int32Array(C);
    const perClassOkL1 = new Int32Array(C);

    for (let i = 0; i < count; i++) {
        const y = labels[i];
        perClassTotal[y]++;
        const off = i * N;
        const r = classifyByIdealFormDistance(restoredFlat, idealForms, off);
        if (r.predL1 === y) {
            okL1++;
            perClassOkL1[y]++;
            correctMarginSum += r.marginL1;
        } else {
            wrongCount++;
            wrongMarginSum += r.marginL1;
        }
        if (r.predL2 === y) okL2++;

        // Direct restoration fidelity against true Ideal Form P_y
        const trueForm = idealForms[y];
        for (let n = 0; n < N; n++) {
            const pr = restoredFlat[off + n];
            const tg = trueForm[n];
            trueFormMaeSum += Math.abs(pr - tg);
            if ((pr >= 0) === (tg >= 0)) trueFormSignOk++;
        }

        if (rawCanvases14 && rawCanvases14[i]) {
            const rawR = classifyByIdealFormDistance(rawCanvases14[i], idealForms, 0);
            if (rawR.predL1 === y) rawOkL1++;
        }
    }

    const perClassAcc = {};
    for (let c = 0; c < C; c++) {
        const name = classNames[c] ?? String(c);
        perClassAcc[name] = perClassTotal[c] > 0
            ? +((perClassOkL1[c] * 100) / perClassTotal[c]).toFixed(1)
            : 0;
    }

    return {
        accL1: +((okL1 * 100) / Math.max(1, count)).toFixed(2),
        accL2: +((okL2 * 100) / Math.max(1, count)).toFixed(2),
        rawBaselineL1: rawCanvases14 ? +((rawOkL1 * 100) / Math.max(1, count)).toFixed(2) : null,
        formMae: +(trueFormMaeSum / Math.max(1, count * N)).toFixed(2),
        formSignAcc: +((trueFormSignOk * 100) / Math.max(1, count * N)).toFixed(2),
        meanCorrectMarginL1: okL1 > 0 ? +(correctMarginSum / (okL1 * N)).toFixed(2) : 0,
        meanWrongMarginL1: wrongCount > 0 ? +(wrongMarginSum / (wrongCount * N)).toFixed(2) : 0,
        perClassAcc
    };
}

/**
 * Renders a signed 14x14 canvas ([-128..+128]) into 14 printable Unicode-shaded lines.
 */
export function renderCanvas14Lines(arr, offset = 0) {
    const lines = [];
    for (let r = 0; r < 14; r++) {
        let s = '';
        for (let c = 0; c < 14; c++) {
            const v = arr[offset + r * 14 + c];
            if (v >= 72) s += '██';
            else if (v >= 16) s += '▓▓';
            else if (v >= -36) s += '▒▒';
            else if (v >= -84) s += '░░';
            else s += '  ';
        }
        lines.push(s);
    }
    return lines;
}

/**
 * Renders a clean 3-panel ASCII triptych: Dirty Input -> Transformer Restored Form -> Nearest Ideal Form.
 */
export function renderFormTriptychASCII(dirty14, restored14, proto14, title = '') {
    const l0 = renderCanvas14Lines(dirty14, 0);
    const l1 = renderCanvas14Lines(restored14, 0);
    const l2 = renderCanvas14Lines(proto14, 0);
    const sep = '  |  ';
    const out = [];
    if (title) out.push(title);
    out.push(
        '  ' + 'Dirty Input (14x14)'.padEnd(28) + sep +
        'Transformer Restored Form'.padEnd(28) + sep +
        'Nearest Ideal Form'.padEnd(28)
    );
    out.push('  ' + '-'.repeat(28) + '  +  ' + '-'.repeat(28) + '  +  ' + '-'.repeat(28));
    for (let r = 0; r < 14; r++) {
        out.push(`  ${l0[r]}${sep}${l1[r]}${sep}${l2[r]}`);
    }
    return out.join('\n');
}
