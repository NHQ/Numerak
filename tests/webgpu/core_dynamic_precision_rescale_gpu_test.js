import assert from 'node:assert/strict';
import { NumerakMathAPI } from '../../numerak.js';
import AstrolargeFixedPointAdapter from '../../afp.js';

function exactFib(n) {
    let a = 0n;
    let b = 1n;
    for (let i = 0n; i < BigInt(n); i++) {
        const next = a + b;
        a = b;
        b = next;
    }
    return a;
}

async function main() {
    console.log('=== Numerak Core Dynamic Precision & Constant Auto-Rescaling GPU Test ===');

    // 1. >256-bit Integer Product on Default 8-Limb Instance
    {
        const N = new NumerakMathAPI();
        const a = (1n << 200n) + 0xABCDEF0123456789ABCDEF0123456789ABCDEF012345n;
        const b = (1n << 195n) + 0x13579BDF2468ACE013579BDF2468ACE013579BDF2468n;
        const gpuProd = await N.int(a).mul(b).toBigInt();
        assert.equal(gpuProd, a * b);
        console.log(`[PASS] 396-bit MWN Integer Product auto-upscaled limbs 8 -> ${N.builder.options.limbCount} (exact match)`);
    }

    // 2. >256-bit GMT x LMT Golden Shift Multiply on Default 8-Limb / 128-fpBit Instance
    {
        const N = new NumerakMathAPI();
        const a = (1n << 180n) + 0x7777777777777777777777777777777777777777777n;
        const b = (1n << 178n) + 0x3333333333333333333333333333333333333333333n;
        const gpuGolden = await N.int(a).gmt().gMul(N.int(b).lmt()).materialize().toBigInt();
        assert.equal(gpuGolden, a * b);
        console.log(
            `[PASS] 359-bit GMT x LMT Golden Multiply auto-upscaled (limbs: 8 -> ${N.builder.options.limbCount}, fpBits: 128 -> ${N.builder.options.fpBits}, maxBins: ${N.builder.options.maxBins})`
        );
    }

    // 3. Live Golden Constants Re-Derivation (phi, C, log2Phi, delta, ln2, lnPhi) + 243-bit GPU fib(350)
    {
        const N = new NumerakMathAPI();
        const phiRef = N.phi;
        const cRef = N.C;
        const deltaRef = N.delta;
        const ln2Ref = N.ln2;

        const fib350 = await N.fib(350).toBigInt();
        const expFib350 = exactFib(350n);
        assert.equal(fib350, expFib350);

        const fpBits = N.builder.options.fpBits;
        const adp = new AstrolargeFixedPointAdapter({ precision: fpBits });
        adp.setGoldenContext();
        const lowMask = (1n << BigInt(fpBits - 128)) - 1n;

        for (const [label, h, exp] of [
            ['phi', phiRef, adp.PHI_FIXED],
            ['C', cRef, adp.C_QBITS_OFFSET_FIXED],
            ['delta', deltaRef, adp.DELTA_FIXED],
            ['ln2', ln2Ref, adp.LN2_FIXED]
        ]) {
            const raw = N.builder.constants[h.ref.id];
            const v = Array.isArray(raw) ? raw[0] : raw;
            assert.equal(v, exp);
            assert.notEqual(v & lowMask, 0n);
            console.log(`[PASS] Constant '${label}' re-derived cleanly to ${fpBits} fractional bits (non-zero newly derived tail verified)`);
        }
        console.log(`[PASS] 243-bit GPU N.fib(350) === exact F_350 (${fib350.toString().length} decimal digits, limbs=${N.builder.options.limbCount}, fpBits=${fpBits})`);
    }

    console.log('=== ALL CORE AUTO-RESCALING & CONSTANT SCALING GPU TESTS PASSED ===');
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
