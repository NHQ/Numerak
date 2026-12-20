import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getOrInitRuntime } from '../../runtime_init.js';
import { FheType, defineFheProgram } from '../../distributions/fhe-sdk.compiler.js';
import { createFheClient } from '../../distributions/fhe-sdk.client.js';
import { createFheHost } from '../../distributions/fhe-sdk.host.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');

function traceStaticImports(entryRel) {
  const visited = new Set();
  const external = new Set();
  let bytes = 0;
  let hasWgsl = false;
  const re = /(?:^|\n)\s*(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;

  function walk(abs) {
    const norm = path.normalize(abs);
    if (visited.has(norm)) return;
    visited.add(norm);
    const src = fs.readFileSync(norm, 'utf8');
    bytes += Buffer.byteLength(src, 'utf8');
    if (src.includes('@compute') || src.includes('@workgroup_size')) hasWgsl = true;
    const stripped = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(stripped)) !== null) {
      const spec = m[1];
      if (spec.startsWith('.')) walk(path.resolve(path.dirname(norm), spec));
      else external.add(spec);
    }
  }
  walk(path.resolve(ROOT_DIR, entryRel));
  return {
    files: Array.from(visited).map((f) => path.relative(ROOT_DIR, f).replace(/\\/g, '/')).sort(),
    external: Array.from(external).sort(),
    totalKB: Number((bytes / 1024).toFixed(1)),
    hasWgsl
  };
}

function assertCtBitExact(actual, expected, label) {
  assert.equal(actual.N, expected.N, `${label}: N mismatch`);
  assert.equal(actual.tMod, expected.tMod, `${label}: tMod mismatch`);
  for (let l = 0; l < 3; l++) {
    for (let i = 0; i < actual.N; i++) {
      if (actual.a[l][i] !== expected.a[l][i]) {
        assert.fail(`${label}: a[${l}][${i}] mismatch (${actual.a[l][i]} vs ${expected.a[l][i]})`);
      }
      if (actual.b[l][i] !== expected.b[l][i]) {
        assert.fail(`${label}: b[${l}][${i}] mismatch (${actual.b[l][i]} vs ${expected.b[l][i]})`);
      }
    }
  }
}

test('FHE SDK Role Isolation & Footprint Audit: Zero-WGSL Thin Client, Zero-Evaluator Compiler, Blind Host', () => {
  const clientGraph = traceStaticImports('distributions/fhe-sdk.client.js');
  const compilerGraph = traceStaticImports('distributions/fhe-sdk.compiler.js');
  const hostGraph = traceStaticImports('distributions/fhe-sdk.host.js');

  console.log(
    `  [FHE SDK Footprint] client=${clientGraph.files.length} files (${clientGraph.totalKB} KB, wgsl=${clientGraph.hasWgsl}) | ` +
    `compiler=${compilerGraph.files.length} files (${compilerGraph.totalKB} KB, wgsl=${compilerGraph.hasWgsl}) | ` +
    `host=${hostGraph.files.length} files (${hostGraph.totalKB} KB)`
  );

  // Thin client must carry zero WGSL, zero GoldenHE128 evaluator, zero deep_learning, zero node:*
  assert.equal(clientGraph.hasWgsl, false, 'fhe-sdk/client must contain zero WGSL');
  assert.ok(clientGraph.totalKB < 110, `fhe-sdk/client should stay compact (< 110 KB), got ${clientGraph.totalKB} KB`);
  assert.equal(clientGraph.files.some((f) => f.includes('GoldenHE128')), false, 'client must not import GoldenHE128 evaluator');
  assert.equal(clientGraph.files.some((f) => f.includes('FheHost')), false, 'client must not import FheHost');
  assert.equal(clientGraph.files.some((f) => f.startsWith('deep_learning/')), false);
  assert.equal(clientGraph.external.some((s) => s.startsWith('node:')), false);

  // Compiler must carry zero WGSL and zero evaluator
  assert.equal(compilerGraph.hasWgsl, false, 'fhe-sdk/compiler must contain zero WGSL');
  assert.equal(compilerGraph.files.some((f) => f.includes('GoldenHE128')), false);
  assert.equal(compilerGraph.files.some((f) => f.includes('FheHost')), false);
  assert.equal(compilerGraph.external.some((s) => s.startsWith('node:')), false);

  // Blind host must never import FheClient
  assert.equal(hostGraph.files.some((f) => f.includes('FheClient.js')), false, 'host must never import FheClient');
  assert.equal(hostGraph.files.some((f) => f.startsWith('deep_learning/')), false);
  assert.equal(hostGraph.external.some((s) => s.startsWith('node:')), false);
});

test('FHE SDK 4-Way 0-ULP Parity (JS == WASM simd128 == Native 6-Core == WebGPU): Fixed-Point Poly, Branchless Select, AEAD Wire & Tamper Rejection', async () => {
  const rt = await getOrInitRuntime();

  // Role 1: Compile typed program ahead of time (fixed-point scale alignment + branchless select + runtime plain param)
  const bundle = defineFheProgram('fixed_poly_select_v1', {
    securityBits: 128,
    inputs: {
      x: FheType.vec(FheType.fixed({ scale: 10 }), 16),
      flag: FheType.vec(FheType.bool(), 16)
    },
    plainParams: {
      bias: FheType.vec(FheType.fixed({ scale: 100 }), 16)
    },
    body: (ctx, { x, flag }, { bias }) => {
      const quad = x.poly([1.5, -2.0, 1.0]); // x^2 - 2x + 1.5 (auto output scale = 100)
      const linear = x.addConst(0.5);        // x + 0.5 (scale = 10, auto-aligned to 100 inside select)
      const chosen = ctx.select(flag, quad, linear);
      ctx.output('result', chosen.addPlain(bias));
    }
  });

  // Wire roundtrip of compiled ProgramBundle (Compiler -> Host over JSON/bytes)
  const bundleBytes = bundle.toBytes();

  // Role 2: Thin Client consumes ONLY bundle.manifest (secret key stays strictly private)
  const client = createFheClient(bundle.manifest);
  assert.equal(client.sk, undefined, 'secret key must remain private inside client closure');
  const evalKeys = client.exportEvalKeys();
  const session = client.exportSessionKeys();
  assert.equal(evalKeys.hasRelinKey, true);
  assert.equal(evalKeys.galoisKeyCount, 0, 'manifest requests zero Galois keys when program has no rotations');

  const xVals = [-3.5, -2.0, -1.2, -0.5, 0.0, 0.4, 1.0, 1.5, 2.3, 3.0, 4.1, -4.0, 2.5, -0.8, 1.8, 0.2];
  const flagVals = [true, false, true, false, true, true, false, true, false, true, false, true, false, false, true, true];
  const biasVals = [0.25, -1.10, 2.00, 0.75, -0.50, 1.25, 0.00, -2.50, 3.10, -0.40, 0.90, 1.00, -0.25, 0.60, -1.20, 0.15];

  const encIn = client.encrypt({ x: xVals, flag: flagVals });
  const sealedInBytes = encIn.toBytes({ seal: true, aad: 'sdk-4way-test' });

  const refOutputs = xVals.map((xv, i) => {
    const chosen = flagVals[i] ? (xv * xv - 2 * xv + 1.5) : (xv + 0.5);
    return Number((chosen + biasVals[i]).toFixed(2));
  });

  // Role 3: Execute identical sealed wire bytes across ALL 4 backends and verify 0-ULP ciphertext equality
  let baselineCt = null;
  for (const backend of ['js', 'wasm-simd', 'native-simd', 'webgpu']) {
    const host = await createFheHost({ backend, device: backend === 'webgpu' ? rt.device : null });
    try {
      const progId = host.registerProgram(bundleBytes);
      host.registerClient('alice', evalKeys.bytes, session);
      const res = await host.execute(progId, 'alice', sealedInBytes, {
        plainParams: { bias: biasVals },
        seal: true,
        aad: 'sdk-4way-test'
      });
      assert.equal(res.stats.backend, backend);

      // Verify exact 0-ULP ciphertext bit equality across every backend
      const ctOut = res.chunks[0].result;
      if (!baselineCt) baselineCt = ctOut;
      else assertCtBitExact(ctOut, baselineCt, `4-way SDK parity (${backend} vs js)`);

      // Wire-serialize sealed result + receipt and verify/decrypt on Thin Client
      const resBytes = res.toBytes({ seal: true, aad: 'sdk-4way-test' });
      const dec = client.decrypt(resBytes, { inputPackage: encIn, verifyReceipt: true, aad: 'sdk-4way-test' });
      assert.equal(dec.verified, true);
      for (let i = 0; i < xVals.length; i++) {
        assert.ok(
          Math.abs(dec.values.result[i] - refOutputs[i]) < 1e-9,
          `${backend} slot ${i}: got ${dec.values.result[i]}, expected ${refOutputs[i]}`
        );
      }

      // Tamper check on unsealed result bytes: flipping 1 bit in ciphertext payload must fail receipt before decryption
      if (backend === 'native-simd') {
        const unsealedBytes = res.toBytes({ seal: false });
        const tampered = new Uint8Array(unsealedBytes);
        tampered[120] ^= 0x01;
        assert.throws(
          () => client.decrypt(tampered, { inputPackage: encIn, verifyReceipt: true }),
          /receipt verification failed/i
        );
      }
    } finally {
      host.destroy();
    }
  }
});

test('FHE SDK Linear Algebra (Halevi-Shoup MatMul) & Private Information Retrieval (PIR Lookup)', async () => {
  const W = [
    [2, -1, 0, 3],
    [1, 4, -2, 0],
    [0, 1, 2, -1],
    [-3, 0, 1, 2]
  ];
  const b = [5, -3, 7, 1];
  const publicCatalog = [199, 450, 1250, 89, 3400, 725, 15, 999];

  const bundle = defineFheProgram('linear_and_pir_v1', {
    securityBits: 128,
    inputs: {
      features: FheType.vec(FheType.int(), 4),
      pirMask: FheType.vec(FheType.bool(), 8)
    },
    plainParams: {
      catalog: FheType.vec(FheType.int(), 8)
    },
    body: (ctx, { features, pirMask }, { catalog }) => {
      ctx.output('logits', features.matmul(W, b));
      ctx.output('lookedUpPrice', ctx.pirSelect(pirMask, catalog, { span: 8 }));
    }
  });

  // Depth-0 program requires ZERO relinearization keys
  assert.equal(bundle.manifest.needsRelinKey, false);

  const client = createFheClient(bundle.manifest);
  const evalKeys = client.exportEvalKeys();
  assert.equal(evalKeys.hasRelinKey, false);
  const session = client.exportSessionKeys();

  const host = await createFheHost({ backend: 'auto' });
  try {
    const progId = host.registerProgram(bundle);
    host.registerClient('bob', evalKeys.bytes, session);

    const feat = [7, -4, 3, 2];
    const secretIdx = 4; // Client privately queries catalog[4] == 3400
    const mask = Array.from({ length: 8 }, (_, i) => i === secretIdx);

    const encIn = client.encrypt({ features: feat, pirMask: mask });
    const res = await host.execute(progId, 'bob', encIn, {
      plainParams: { catalog: publicCatalog }
    });
    const dec = client.decrypt(res, { inputPackage: encIn });
    assert.equal(dec.verified, true);

    for (let r = 0; r < 4; r++) {
      const expected = W[r].reduce((acc, w, c) => acc + w * feat[c], b[r]);
      assert.equal(dec.values.logits[r], expected, `matmul row ${r}`);
    }
    assert.equal(dec.values.lookedUpPrice, publicCatalog[secretIdx], 'PIR private table lookup');
  } finally {
    host.destroy();
  }
});

test('FHE SDK Encrypted Data I/O: 10,000-Row Auto-Chunked Table Aggregation, Async Streaming Map-Reduce & Static Noise Guard', async () => {
  // Static noise pre-flight guard: depth-2 + full 4096-slot sum must be flagged OVERFLOW before execution
  const unsafeBundle = defineFheProgram('unsafe_depth2_fullsum', {
    securityBits: 128,
    inputs: { t: FheType.table({ a: FheType.int(), b: FheType.int(), c: FheType.bool() }) },
    body: (ctx, { t }) => {
      ctx.output('bad', t.a.mul(t.b).mul(t.c).sum(), { reduceChunks: 'sum' });
    }
  });
  assert.equal(unsafeBundle.manifest.kleeneStatus, 'FALSE', 'coherent e_0 noise guard must catch depth-2 + 4096-sum overflow');

  // Production depth-1 encrypted table filter + public host pricing multiplier across 10,000 rows (3 chunks)
  const ROWS = 10_000;
  const bundle = defineFheProgram('encrypted_table_revenue_v1', {
    securityBits: 128,
    inputs: {
      orders: FheType.table({
        qty: FheType.int(),
        active: FheType.bool()
      })
    },
    plainParams: {
      unitPrice: FheType.int()
    },
    body: (ctx, { orders }, { unitPrice }) => {
      // Filtered line revenue: (qty * active) * unitPrice -> depth-1 + 4096-slot sum (> 20 bits noise margin)
      const filteredQty = orders.qty.mul(orders.active);
      const lineRev = filteredQty.mulPlain(unitPrice);
      ctx.output('totalRevenue', lineRev.sum(), { reduceChunks: 'sum' });
      ctx.output('activeCount', orders.active.sum(), { reduceChunks: 'sum' });
    }
  });
  assert.equal(bundle.manifest.kleeneStatus, 'TRUE');

  const client = createFheClient(bundle.manifest);
  const evalKeys = client.exportEvalKeys();
  const session = client.exportSessionKeys();

  const unitPrice = 3;
  const qty = new Int32Array(ROWS);
  const active = new Array(ROWS);
  let expectedRev = 0;
  let expectedActive = 0;
  for (let i = 0; i < ROWS; i++) {
    qty[i] = (i % 3) + 1;
    active[i] = (i % 5) === 0;
    if (active[i]) {
      expectedRev += qty[i] * unitPrice;
      expectedActive++;
    }
  }

  const host = await createFheHost({ backend: 'native-simd' });
  try {
    assert.throws(() => host.registerProgram(unsafeBundle), /OVERFLOW/i);

    const progId = host.registerProgram(bundle);
    host.registerClient('stream-client', evalKeys.bytes, session);

    // Path A: Batch auto-chunked execution (10,000 rows -> 3 chunks)
    const encBatch = client.encrypt({ orders: { qty, active } });
    assert.equal(encBatch.chunkCount, 3, '10,000 rows at N=4096 must auto-chunk into 3 chunks');
    const batchRes = await host.execute(progId, 'stream-client', encBatch, {
      plainParams: { unitPrice }
    });
    assert.equal(batchRes.chunkCount, 1, 'reduceChunks:"sum" collapses 3 chunks into 1 reduced ciphertext');
    const decBatch = client.decrypt(batchRes, { inputPackage: encBatch });
    assert.equal(decBatch.verified, true);
    assert.equal(decBatch.values.totalRevenue, expectedRev);
    assert.equal(decBatch.values.activeCount, expectedActive);

    // Path B: True async streaming Data I/O over binary ChunkFrames (2,500-row producer batches -> wire bytes)
    async function* produceOrderBatches() {
      const step = 2500;
      for (let off = 0; off < ROWS; off += step) {
        const end = Math.min(ROWS, off + step);
        yield {
          orders: {
            qty: qty.subarray(off, end),
            active: active.slice(off, end)
          }
        };
      }
    }
    async function* wireBytesStream() {
      for await (const { bytes } of client.encryptStream(produceOrderBatches())) {
        yield bytes;
      }
    }

    const streamRes = await host.executeStream(progId, 'stream-client', wireBytesStream(), {
      plainParams: { unitPrice }
    });
    const decStream = client.decrypt(streamRes, { verifyReceipt: true });
    assert.equal(decStream.verified, true);
    assert.equal(decStream.values.totalRevenue, expectedRev);
    assert.equal(decStream.values.activeCount, expectedActive);
    console.log(
      `  [10,000-Row Encrypted Table Map-Reduce] backend=${batchRes.stats.backend} | ` +
      `batch=${batchRes.stats.computeMs.toFixed(1)} ms (3 chunks) | stream=${streamRes.stats.computeMs.toFixed(1)} ms (4 wire frames) | ` +
      `totalRevenue=${decStream.values.totalRevenue} (exact)`
    );
  } finally {
    host.destroy();
  }
});

test('FHE SDK 256-Bit+ Post-Quantum Profile (N=8192, T=163841, ARX-1024 AEAD & 76-Byte L_863 Receipt)', async () => {
  const bundle256 = defineFheProgram('dot_product_256pq', {
    securityBits: 256,
    inputs: {
      a: FheType.vec(FheType.int(), 16),
      b: FheType.vec(FheType.int(), 16)
    },
    body: (ctx, { a, b }) => {
      ctx.output('innerProd', a.dot(b, { span: 16 }));
    }
  });
  assert.equal(bundle256.manifest.ringN, 8192);
  assert.equal(bundle256.manifest.tMod, 163841);

  const client = createFheClient(bundle256.manifest);
  const evalKeys = client.exportEvalKeys();
  const session = client.exportSessionKeys();
  assert.equal(session.receiptKey.length, 64, '256-PQ tier uses 64-byte receipt/session keys');

  const host = await createFheHost({ backend: 'native-simd' });
  try {
    const progId = host.registerProgram(bundle256.toBytes());
    host.registerClient('pq256', evalKeys.bytes, session);

    const a = Array.from({ length: 16 }, (_, i) => i - 7);
    const b = Array.from({ length: 16 }, (_, i) => 11 - 2 * i);
    const expected = a.reduce((acc, v, i) => acc + v * b[i], 0);

    const encIn = client.encrypt({ a, b });
    const sealedIn = encIn.toBytes({ seal: true, aad: 'pq256-aad' });
    const res = await host.execute(progId, 'pq256', sealedIn, { seal: true, aad: 'pq256-aad' });
    assert.equal(res.receipt.tagBytes, 76, '256-PQ execution receipt must emit 76-byte L_863 tag');

    const dec = client.decrypt(res.toBytes({ seal: true, aad: 'pq256-aad' }), {
      inputPackage: encIn,
      verifyReceipt: true,
      aad: 'pq256-aad'
    });
    assert.equal(dec.verified, true);
    assert.equal(dec.values.innerProd, expected);
    console.log(
      `  [256-Bit+ PQ SDK Dot Product (N=8192)] compute=${res.stats.computeMs.toFixed(2)} ms (${res.stats.backend}) | ` +
      `receipt=76B L_863 verified | dot=${dec.values.innerProd} (exact)`
    );
  } finally {
    host.destroy();
  }
});
