// tests/repl/test_benchmark_logic.js
// Verify BigInt evaluation and buffer conversion logic for large numbers.

const MAX_BINS = 1024;
const limbCount = Math.ceil(MAX_BINS / 32);

// Precompute Fibonacci table
const fibs = [0n, 1n, 1n];
for (let i = 3; i <= MAX_BINS; i++) {
    fibs.push(fibs[i - 1] + fibs[i - 2]);
}

// Precompute Lucas table
const lucas = [2n, 1n, 3n];
for (let i = 3; i <= MAX_BINS; i++) {
    lucas.push(lucas[i - 1] + lucas[i - 2]);
}

const evaluateFibBuffer = (buffer) => {
    let total = 0n;
    for (let w = 0; w < buffer.length; w++) {
        const word = buffer[w];
        if (word === 0) continue;
        for (let b = 0; b < 32; b++) {
            if ((word & (1 << b)) !== 0) {
                const idx = w * 32 + b;
                if (idx < fibs.length) {
                    total += fibs[idx];
                }
            }
        }
    }
    return total;
};

const evaluateMwnBuffer = (buffer) => {
    let total = 0n;
    for (let w = 0; w < buffer.length; w++) {
        total += BigInt(buffer[w]) * (1n << BigInt(32 * w));
    }
    return total;
};

const bigIntToMwnBuffer = (val, count) => {
    const buf = new Uint32Array(count);
    let temp = BigInt(val);
    for (let w = 0; w < count; w++) {
        buf[w] = Number(temp & 0xFFFFFFFFn);
        temp >>= 32n;
    }
    return buf;
};

const makeBitmaskBuffer = (roots, count) => {
    const buf = new Uint32Array(count);
    for (const r of roots) {
        const word = Math.floor(r / 32);
        const bit = r % 32;
        buf[word] |= (1 << bit);
    }
    return buf;
};

// Generate large Fibonacci number A (roots up to bin 400)
const aRoots = [];
for (let r = 4; r < 400; r += 5) {
    aRoots.push(r);
}
const a_buf = makeBitmaskBuffer(aRoots, limbCount);
const valA = evaluateFibBuffer(a_buf);

// Generate large Lucas number B (roots up to bin 400)
const bRoots = [];
for (let r = 3; r < 400; r += 7) {
    bRoots.push(r);
}
let valB = 0n;
for (const k of bRoots) {
    valB += lucas[k];
}

const product = valA * valB;

console.log(`Input A bit-length: ${valA.toString(2).length} bits, decimal digits: ${valA.toString().length}`);
console.log(`Input B bit-length: ${valB.toString(2).length} bits, decimal digits: ${valB.toString().length}`);
console.log(`Product bit-length: ${product.toString(2).length} bits, decimal digits: ${product.toString().length}`);

// Test MWN roundtrip
const a_mwn = bigIntToMwnBuffer(valA, limbCount);
const a_roundtrip = evaluateMwnBuffer(a_mwn);
if (a_roundtrip === valA) {
    console.log("[PASS] A MWN roundtrip exact match!");
} else {
    console.error("[FAIL] A MWN roundtrip mismatch!");
}

const b_mwn = bigIntToMwnBuffer(valB, limbCount);
const b_roundtrip = evaluateMwnBuffer(b_mwn);
if (b_roundtrip === valB) {
    console.log("[PASS] B MWN roundtrip exact match!");
} else {
    console.error("[FAIL] B MWN roundtrip mismatch!");
}

const prod_mwn = bigIntToMwnBuffer(product, limbCount);
const prod_roundtrip = evaluateMwnBuffer(prod_mwn);
if (prod_roundtrip === product) {
    console.log("[PASS] Product MWN roundtrip exact match!");
} else {
    console.error("[FAIL] Product MWN roundtrip mismatch!");
}
