import test from 'node:test';
import assert from 'node:assert/strict';
import { NumerakMathAPI } from '../numerak.js';
import AstrolargeFixedPointAdapter from '../afp.js';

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

function bigIntToLimbs(v, limbCount) {
    const out = new Uint32Array(limbCount);
    let cur = BigInt(v);
    for (let i = 0; i < limbCount; i++) {
        out[i] = Number(cur & 0xFFFFFFFFn);
        cur >>= 32n;
    }
    return out;
}

test('Numerak Core Dynamic Precision & Golden Constant Auto-Rescaling (Metal WebGPU)', async (t) => {
    await t.test('auto-upscales limbCount on >256-bit integer products and squares on default 8-limb engine', async () => {
        const N = new NumerakMathAPI();
        assert.equal(N.builder.options.limbCount, 8);
        assert.equal(N.builder.options.fpBits, 128);

        // Two 192-bit integers -> 384-bit product (overflows 256-bit default by 128 bits!)
        const a192 = (1n << 191n) + 0x713579BDF2468ACE13579BDF2468ACE13579BDFn;
        const b192 = (1n << 190n) + 0x5FEDCBA9876543210FEDCBA9876543210FEDCBAn;

        const prodTensor = N.int(a192).mul(b192);
        assert.ok(
            N.builder.options.limbCount >= 16,
            `Expected limbCount >= 16 for 384-bit product, got ${N.builder.options.limbCount}`
        );

        const gpuProd = await prodTensor.toBigInt();
        assert.equal(gpuProd, a192 * b192);

        const gpuSq = await N.int(a192).square().toBigInt();
        assert.equal(gpuSq, a192 * a192);
    });

    await t.test('auto-upscales fpBits, limbCount, maxBins, and delta_scaled for 350-bit GMT x LMT Golden Multiply', async () => {
        const N = new NumerakMathAPI();
        assert.equal(N.builder.options.limbCount, 8);
        assert.equal(N.builder.options.fpBits, 128);

        // Two 175-bit integers:
        // - gLog inside GMT/LMT requires fpBits > 175 (default 128 would alias adjacent integers!)
        // - GMT x LMT product is 350 bits (>504 Zeckendorf/Lucas ordinal bins, >11 MWN limbs)
        const a175 = (1n << 174n) + 1234567890123456789012345678901234567890123456789n;
        const b175 = (1n << 173n) + 9876543210987654321098765432109876543210987654321n;

        const gmtMul = N.int(a175).gmt().gMul(N.int(b175).lmt()).materialize();
        assert.ok(
            N.builder.options.fpBits >= 224,
            `Expected fpBits >= 224 for 175-bit GMT/LMT gLog, got ${N.builder.options.fpBits}`
        );
        assert.ok(
            N.builder.options.limbCount >= 16,
            `Expected limbCount >= 16 for rescaled FP + 350-bit product, got ${N.builder.options.limbCount}`
        );

        const gpuGoldenProd = await gmtMul.toBigInt();
        assert.equal(gpuGoldenProd, a175 * b175);
    });

    await t.test('re-derives live Golden & transcendental constants (phi, C, log2Phi, delta, ln2, lnPhi, ratios) to full native precision for 243-bit GPU fib(350)', async () => {
        const N = new NumerakMathAPI();
        assert.equal(N.builder.options.fpBits, 128);

        // Capture constant Tensor handles BEFORE any precision rescaling occurs!
        const phiHandle = N.phi;
        const cHandle = N.C;
        const log2PhiHandle = N.goldenLog2Phi;
        const invLog2PhiHandle = N.goldenInvLog2Phi;
        const deltaHandle = N.delta;
        const ln2Handle = N.ln2;
        const lnPhiHandle = N.lnPhi;
        const invLnPhiHandle = N.goldenInvLnPhi;
        const eLogSubgraph = N.fp(5).eLog(); // registers rational _ratioFp constant at 128-bit initially
        assert.ok(eLogSubgraph);

        // F_350 is 243 bits; computing round(phi^350 / sqrt(5)) via 2^((348 + C) * log2(phi))
        // magnifies any 128-bit truncation in C or log2(phi) by 2^243 (error ~ 2^115 if constants weren't re-derived!)
        const fibTensor = N.fib(350);
        const newFpBits = N.builder.options.fpBits;
        const newLimbCount = N.builder.options.limbCount;

        assert.ok(newFpBits >= 288, `Expected fpBits >= 288 for fib(350), got ${newFpBits}`);
        assert.ok(newLimbCount >= 20, `Expected limbCount >= 20 for fib(350), got ${newLimbCount}`);
        assert.equal(phiHandle.fractionalBits, newFpBits);
        assert.equal(cHandle.fractionalBits, newFpBits);

        // Verify bit-for-bit equality against a fresh AstrolargeFixedPointAdapter at newFpBits
        // AND verify low bits below (newFpBits - 128) are non-zero (true re-derivation, NOT zero-padded shift!)
        const refAdapter = new AstrolargeFixedPointAdapter({ precision: newFpBits });
        refAdapter.setGoldenContext();
        const lowMask = (1n << BigInt(newFpBits - 128)) - 1n;

        const checkConst = (name, handle, expectedFixed) => {
            const stored = N.builder.constants[handle.ref.id];
            const val = Array.isArray(stored) ? stored[0] : stored;
            assert.equal(val, expectedFixed, `${name} constant mismatch at ${newFpBits} fpBits`);
            assert.notEqual(val & lowMask, 0n, `${name} low fractional bits were zero-padded instead of re-derived!`);
        };

        checkConst('phi', phiHandle, refAdapter.PHI_FIXED);
        checkConst('C', cHandle, refAdapter.C_QBITS_OFFSET_FIXED);
        checkConst('log2Phi', log2PhiHandle, refAdapter.LOG2_PHI_FIXED);
        checkConst('invLog2Phi', invLog2PhiHandle, refAdapter.INV_LOG2_PHI_FIXED);
        checkConst('delta', deltaHandle, refAdapter.DELTA_FIXED);
        checkConst('ln2', ln2Handle, refAdapter.LN2_FIXED);
        checkConst('lnPhi', lnPhiHandle, refAdapter.LN_PHI_FIXED);
        checkConst('invLnPhi', invLnPhiHandle, refAdapter.INV_LN_PHI_FIXED);

        // Execute 243-bit fib(350) on Metal WebGPU and verify exact bit-for-bit match!
        const gpuFib350 = await fibTensor.toBigInt();
        const expectedFib350 = exactFib(350n);
        assert.equal(gpuFib350, expectedFib350);
    });

    await t.test('auto-upscales at compute() time for wide external dataInputs and zero-extends narrower input buffers', async () => {
        const N = new NumerakMathAPI();
        const extX = N.int('dynamic_ext_x');
        const sqGraph = extX.square();

        // Graph only sees symbolic input so far -> still at default 8 limbs
        assert.equal(N.builder.options.limbCount, 8);

        // Inject a 196-bit external value packed in 7 limbs (whose square is 392 bits > 256 bits!)
        const x196 = (1n << 195n) + 0x123456789ABCDEF0123456789ABCDEF0123456789ABCDEFn;
        const narrowBuf = bigIntToLimbs(x196, 8);

        const gpuSq = await sqGraph.toBigInt({ dynamic_ext_x: narrowBuf });
        assert.ok(
            N.builder.options.limbCount >= 16,
            `Expected compute-time upscale to >= 16 limbs, got ${N.builder.options.limbCount}`
        );
        assert.equal(gpuSq, x196 * x196);
    });
});
