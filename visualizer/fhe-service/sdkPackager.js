/**
 * sdkPackager.js — Pure-JS POSIX USTAR + Gzip SDK Archive Builder for `curl` Distribution.
 *
 * Packages real, runnable, zero-dependency Numerak FHE + ZK SDK bundles directly from the
 * canonical source tree using only `node:fs/promises`, `node:path`, and `node:zlib` (zero
 * shell invocations, zero external dependencies).
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { goldenSpongeHash } from '../../crypto/GoldenRandom.js';
import { bytesToHex } from '../../crypto/sdk/FheClientCore.js';

const gzipAsync = promisify(zlib.gzip);

const CLIENT_SDK_FILES = [
  'crypto/GoldenRandom.js',
  'crypto/sdk/FheClientCore.js',
  'crypto/sdk/FheSchemaAndCodec.js',
  'crypto/sdk/FheClient.js',
  'distributions/fhe-sdk.client.js'
];

const FULL_SDK_FILES = [
  ...CLIENT_SDK_FILES,
  'crypto/sdk/FheCompiler.js',
  'crypto/sdk/FheThresholdPrimitives.js',
  'crypto/sdk/FheBlindTapePrimitives.js',
  'crypto/sdk/ZkLatticePrimitives.js',
  'crypto/sdk/ZkFriPrimitives.js',
  'distributions/fhe-sdk.compiler.js',
  'distributions/fhe-sdk.threshold.js',
  'distributions/fhe-sdk.tape.js',
  'distributions/fhe-sdk.zk-lattice.js',
  'distributions/fhe-sdk.zk-fri.js',
  'engine/NumerakCpuSimd.js',
  'native/numerak-cpu-simd/pkg/numerak_cpu_simd.wasm'
];

function writeOctal(buf, offset, length, value) {
  const str = value.toString(8).padStart(length - 1, '0');
  for (let i = 0; i < length - 1; i++) {
    buf[offset + i] = str.charCodeAt(i);
  }
  buf[offset + length - 1] = 0;
}

function writeAscii(buf, offset, maxLen, str) {
  const bytes = Buffer.from(str, 'utf8');
  const len = Math.min(bytes.length, maxLen);
  bytes.copy(buf, offset, 0, len);
}

/**
 * Encodes an array of `{ name, content: Buffer, mode? }` entries into a standard POSIX USTAR tarball.
 */
function createPosixTar(entries) {
  const blocks = [];
  const mtime = Math.floor(Date.now() / 1000);

  for (const entry of entries) {
    const data = Buffer.isBuffer(entry.content) ? entry.content : Buffer.from(entry.content, 'utf8');
    const hdr = Buffer.alloc(512, 0);

    let name = entry.name;
    let prefix = '';
    if (name.length > 100) {
      const idx = name.lastIndexOf('/', 155);
      if (idx > 0) {
        prefix = name.slice(0, idx);
        name = name.slice(idx + 1);
      }
    }

    writeAscii(hdr, 0, 100, name);
    writeOctal(hdr, 100, 8, entry.mode ?? 0o644);
    writeOctal(hdr, 108, 8, 0);
    writeOctal(hdr, 116, 8, 0);
    writeOctal(hdr, 124, 12, data.length);
    writeOctal(hdr, 136, 12, mtime);
    hdr.fill(0x20, 148, 156); // Checksum placeholder spaces
    hdr[156] = 0x30; // '0' regular file
    writeAscii(hdr, 257, 6, 'ustar\0');
    writeAscii(hdr, 263, 2, '00');
    writeAscii(hdr, 265, 32, 'numerak');
    writeAscii(hdr, 297, 32, 'numerak');
    if (prefix) writeAscii(hdr, 345, 155, prefix);

    let sum = 0;
    for (let i = 0; i < 512; i++) sum += hdr[i];
    writeOctal(hdr, 148, 7, sum);
    hdr[155] = 0x20;

    blocks.push(hdr);
    if (data.length > 0) {
      blocks.push(data);
      const rem = data.length % 512;
      if (rem !== 0) blocks.push(Buffer.alloc(512 - rem, 0));
    }
  }

  // Two 512-byte zero blocks mark end-of-archive
  blocks.push(Buffer.alloc(1024, 0));
  return Buffer.concat(blocks);
}

function buildGeneratedPackageJson(bundleKind) {
  const exportsMap = bundleKind === 'client'
    ? {
        '.': './distributions/fhe-sdk.client.js',
        './client': './distributions/fhe-sdk.client.js'
      }
    : {
        '.': './distributions/fhe-sdk.client.js',
        './client': './distributions/fhe-sdk.client.js',
        './compiler': './distributions/fhe-sdk.compiler.js',
        './threshold': './distributions/fhe-sdk.threshold.js',
        './tape': './distributions/fhe-sdk.tape.js',
        './zk-lattice': './distributions/fhe-sdk.zk-lattice.js',
        './zk-fri': './distributions/fhe-sdk.zk-fri.js',
        './cpu-simd': './engine/NumerakCpuSimd.js'
      };

  return JSON.stringify(
    {
      name: bundleKind === 'client' ? 'numerak-fhe-client-sdk' : 'numerak-fhe-zk-sdk',
      version: '1.0.0',
      type: 'module',
      description: 'Post-quantum exact-integer FHE, Enclave Re-Encryption, and ZK (zk-lattice + zk-fri) SDK with zero external dependencies.',
      exports: exportsMap
    },
    null,
    2
  ) + '\n';
}

function buildQuickstartExample(bundleKind) {
  if (bundleKind === 'client') {
    return `/**
 * Thin Zero-WGSL Client Quickstart (Zero secret key leaves client).
 * Run: node examples/quickstart.mjs http://127.0.0.1:8787
 */
import { createFheClient } from '../distributions/fhe-sdk.client.js';

const baseUrl = process.argv[2] || 'http://127.0.0.1:8787';
const status = await (await fetch(baseUrl + '/api/status')).json();
console.log('Connected to blind host:', status.hardware.activeBackend, 'epoch:', status.bootstrap.epochId);
console.log('Thin client loaded cleanly; ready to bind to any compiled ProgramManifest.');
`;
  }
  return `/**
 * Complete Client -> Blind FHE Host -> Encrypted Vault -> ZK Verification Quickstart.
 * Run: node examples/quickstart.mjs http://127.0.0.1:8787
 */
import { defineFheProgram, FheType } from '../distributions/fhe-sdk.compiler.js';
import { createFheClient } from '../distributions/fhe-sdk.client.js';
import { loadWasmCpuSimd } from '../engine/NumerakCpuSimd.js';
import { zkFriProve, zkFriVerify, defineZkAirProgram, fpAdd, fpMul, fpNorm } from '../distributions/fhe-sdk.zk-fri.js';

const baseUrl = process.argv[2] || 'http://127.0.0.1:8787';
const wasmSimd = await loadWasmCpuSimd();

// 1. Compile confidential settlement program AOT
const prog = defineFheProgram('confidential-clearing-v1', {
  securityBits: 128,
  inputs: {
    bid: FheType.vec(FheType.int(), 8),
    qty: FheType.vec(FheType.int(), 8)
  },
  body: (_ctx, { bid, qty }) => ({ notional: bid.mul(qty).addConst(100) })
});

// 2. Client keygen strictly local (zero secret key leaves client)
const client = createFheClient(prog.manifest, { cpuSimd: wasmSimd });
const evalKeys = client.exportEvalKeys();
const encPkg = client.encrypt({ bid: [120, 95, 140, 80, 110, 105, 130, 90], qty: [3, 5, 2, 4, 6, 3, 2, 5] });

// 3. Register program + eval keys and execute blindly on remote host
await fetch(baseUrl + '/api/fhe/register-program', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ programBundleBase64: Buffer.from(prog.toBytes()).toString('base64') })
});
await fetch(baseUrl + '/api/fhe/register-client', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    clientId: 'cli-quickstart',
    evalKeysBase64: Buffer.from(evalKeys.bytes).toString('base64'),
    receiptKeyBase64: Buffer.from(client.exportSessionKeys().receiptKey).toString('base64')
  })
});
const execResp = await (await fetch(baseUrl + '/api/fhe/execute', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    programId: prog.manifest.programDigestHex,
    clientId: 'cli-quickstart',
    inputPackageBase64: Buffer.from(encPkg.toBytes()).toString('base64')
  })
})).json();

const out = client.decrypt(Buffer.from(execResp.resultPackageBase64, 'base64'), { inputPackage: encPkg });
console.log('Verified F_P receipt & decrypted locally:', Array.from(out.values.notional.slice(0, 8)));

// 4. Generate & verify a transparent PQ zk-fri range-checked proof
const air = defineZkAirProgram('solvency-range8-v1', {
  numCols: 4,
  maxConstraintDegree: 2,
  everyRowConstraints: [
    (c, ops) => ops.mul(c[0], ops.sub(c[0], ops.const(1))),
    (c, ops) => ops.sub(c[3], ops.add(ops.mul(c[1], c[1]), c[2]))
  ],
  transitionConstraints: [
    (c, n, ops) => ops.sub(n[1], ops.add(ops.add(c[1], c[1]), c[0])),
    (c, n, ops) => ops.sub(n[2], c[2])
  ],
  boundaryConstraints: (pub) => [
    { col: 1, row: 0, value: 0 },
    { col: 3, row: 8, value: pub.pubSum }
  ]
});
const x = 185, y = 4200, N = 64;
const b = new Uint32Array(N), acc = new Uint32Array(N), cy = new Uint32Array(N), chk = new Uint32Array(N);
for (let i = 0; i < 8; i++) b[i] = (x >>> (7 - i)) & 1;
for (let i = 0; i < N; i++) {
  cy[i] = y;
  if (i > 0) acc[i] = fpAdd(fpAdd(acc[i - 1], acc[i - 1]), b[i - 1]);
  chk[i] = fpAdd(fpMul(acc[i], acc[i]), cy[i]);
}
const proof = zkFriProve(air, [b, acc, cy, chk], { pubSum: fpNorm(x * x + y) }, { blowup: 16, numQueries: 40, cpuSimd: wasmSimd });
console.log('Transparent zk-fri STARK verified:', zkFriVerify(air, proof, { pubSum: fpNorm(x * x + y) }));
`;
}

function buildSmartContractSolidityExample() {
  return `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title ConfidentialSealedAuctionSettlement
 * @notice Minimal on-chain settlement anchor for off-chain blind FHE clearing + PQ ZK verification.
 *
 * Workflow:
 *  1. Bidders encrypt bids locally using Numerak Thin Client SDK under the vault RLWE public key,
 *     attach a zk-lattice well-formed RLWE proof, and store ciphertexts in the encrypted vault.
 *  2. Blind FHE compute hosts execute the content-addressed clearing ProgramBundle, emitting
 *     deterministic 0-ULP F_P execution receipts and encrypted settlement commitments.
 *  3. The isolated key-shard enclave executes 1-round auditable Recipient Key-Switch (with 4-equation
 *     zk-lattice shard proofs) into the winning bidder's public key and verifies the zk-fri solvency STARK.
 *  4. This contract commits the immutable vault digest, program digest, zk-fri proof hash, and
 *     F_P receipt digest on-chain for verifiable settlement finality.
 */
contract ConfidentialSealedAuctionSettlement {
    struct RoundCommitment {
        bytes32 programDigest;
        bytes32 encryptedVaultDigest;
        bytes32 zkFriProofDigest;
        bytes32 fpExecutionReceiptDigest;
        uint64 enclaveEpochId;
        bool settled;
    }

    mapping(uint256 => RoundCommitment) public rounds;
    address public verifierGateway;

    event RoundCommitted(
        uint256 indexed roundId,
        bytes32 programDigest,
        bytes32 encryptedVaultDigest,
        uint64 enclaveEpochId
    );
    event RoundSettled(
        uint256 indexed roundId,
        bytes32 zkFriProofDigest,
        bytes32 fpExecutionReceiptDigest
    );

    constructor(address _verifierGateway) {
        verifierGateway = _verifierGateway;
    }

    function commitEncryptedRound(
        uint256 roundId,
        bytes32 programDigest,
        bytes32 encryptedVaultDigest,
        uint64 enclaveEpochId
    ) external {
        require(!rounds[roundId].settled, "Round already settled");
        rounds[roundId] = RoundCommitment({
            programDigest: programDigest,
            encryptedVaultDigest: encryptedVaultDigest,
            zkFriProofDigest: bytes32(0),
            fpExecutionReceiptDigest: bytes32(0),
            enclaveEpochId: enclaveEpochId,
            settled: false
        });
        emit RoundCommitted(roundId, programDigest, encryptedVaultDigest, enclaveEpochId);
    }

    function settleVerifiedRound(
        uint256 roundId,
        bytes32 zkFriProofDigest,
        bytes32 fpExecutionReceiptDigest
    ) external {
        require(msg.sender == verifierGateway, "Only verified gateway");
        RoundCommitment storage r = rounds[roundId];
        require(r.programDigest != bytes32(0) && !r.settled, "Invalid round state");
        r.zkFriProofDigest = zkFriProofDigest;
        r.fpExecutionReceiptDigest = fpExecutionReceiptDigest;
        r.settled = true;
        emit RoundSettled(roundId, zkFriProofDigest, fpExecutionReceiptDigest);
    }
}
`;
}

function buildSdkReadme(bundleKind) {
  return `# Numerak ${bundleKind === 'client' ? 'Thin Client' : 'Complete FHE + ZK'} SDK

Zero-dependency post-quantum ES module SDK (100% browser and Node.js isomorphic, zero WGSL on client).

## Included Subpaths
${bundleKind === 'client'
    ? '- `./distributions/fhe-sdk.client.js` (97.5 KB zero-WGSL thin client: keygen, encrypt, decrypt, F_P receipt verify)'
    : `- \`./distributions/fhe-sdk.client.js\` — Zero-WGSL thin client (secret-key custody, encrypt, decrypt, receipt verify)
- \`./distributions/fhe-sdk.compiler.js\` — Ahead-of-time typed FHE DSL compiler & static noise pre-flight
- \`./distributions/fhe-sdk.threshold.js\` — RLWE public-key codec, key-shard enclave depth refresh & recipient key-switch
- \`./distributions/fhe-sdk.tape.js\` — Tier 2/3 blind universal encrypted program tapes
- \`./distributions/fhe-sdk.zk-lattice.js\` — Lattice-native ZK over R_{Q_90} (RLWE well-formed encryption & auditable key-switch ZK)
- \`./distributions/fhe-sdk.zk-fri.js\` — Transparent PQ FRI-AIR ZK-STARK over F_{q_0^4} (120-bit soundness)
- \`./engine/NumerakCpuSimd.js\` + \`./native/numerak-cpu-simd/pkg/numerak_cpu_simd.wasm\` (147 KB no_std WASM simd128)`}

## Quickstart
\`\`\`sh
node examples/quickstart.mjs http://127.0.0.1:8787
\`\`\`
`;
}

export function createSdkPackager(repoRoot) {
  const archiveCache = new Map();

  async function buildArchive(bundleKind) {
    if (archiveCache.has(bundleKind)) return archiveCache.get(bundleKind);
    const fileList = bundleKind === 'client' ? CLIENT_SDK_FILES : FULL_SDK_FILES;
    const prefix = bundleKind === 'client' ? 'numerak-fhe-client-sdk' : 'numerak-fhe-sdk';
    const entries = [];
    const manifestFiles = [];

    for (const rel of fileList) {
      const abs = path.join(repoRoot, rel);
      const data = await fs.readFile(abs);
      const digest = bytesToHex(goldenSpongeHash(['sdk-file-v1', data], 16));
      entries.push({ name: `${prefix}/${rel}`, content: data });
      manifestFiles.push({ path: rel, bytes: data.length, spongeDigestHex: digest });
    }

    entries.push({ name: `${prefix}/package.json`, content: buildGeneratedPackageJson(bundleKind) });
    entries.push({ name: `${prefix}/README.md`, content: buildSdkReadme(bundleKind) });
    entries.push({ name: `${prefix}/examples/quickstart.mjs`, content: buildQuickstartExample(bundleKind) });
    if (bundleKind === 'full') {
      entries.push({
        name: `${prefix}/examples/ConfidentialSealedAuction.sol`,
        content: buildSmartContractSolidityExample()
      });
    }

    const tarBuf = createPosixTar(entries);
    const gzBuf = await gzipAsync(tarBuf, { level: 9 });
    const digestHex = bytesToHex(goldenSpongeHash(['sdk-archive-v1', gzBuf], 32));
    const pkg = Object.freeze({
      kind: bundleKind,
      filename: bundleKind === 'client' ? 'numerak-fhe-client.tar.gz' : 'numerak-fhe-sdk.tar.gz',
      gzipBuffer: gzBuf,
      gzipBytes: gzBuf.length,
      tarBytes: tarBuf.length,
      digestHex,
      files: Object.freeze(manifestFiles)
    });
    archiveCache.set(bundleKind, pkg);
    return pkg;
  }

  return Object.freeze({
    buildArchive,
    async getManifest(originUrl) {
      const [clientPkg, fullPkg] = await Promise.all([buildArchive('client'), buildArchive('full')]);
      const base = originUrl.replace(/\/+$/, '');
      return Object.freeze({
        format: 'numerak-sdk-manifest-v1',
        bundles: {
          full: {
            filename: fullPkg.filename,
            url: `${base}/sdk/download/${fullPkg.filename}`,
            curlCommand: `curl -fsSL ${base}/sdk/download/${fullPkg.filename} | tar -xz`,
            gzipBytes: fullPkg.gzipBytes,
            tarBytes: fullPkg.tarBytes,
            fileCount: fullPkg.files.length,
            spongeDigestHex: fullPkg.digestHex,
            files: fullPkg.files
          },
          client: {
            filename: clientPkg.filename,
            url: `${base}/sdk/download/${clientPkg.filename}`,
            curlCommand: `curl -fsSL ${base}/sdk/download/${clientPkg.filename} | tar -xz`,
            gzipBytes: clientPkg.gzipBytes,
            tarBytes: clientPkg.tarBytes,
            fileCount: clientPkg.files.length,
            spongeDigestHex: clientPkg.digestHex,
            files: clientPkg.files
          }
        }
      });
    },
    getSmartContractSolidity: buildSmartContractSolidityExample
  });
}
