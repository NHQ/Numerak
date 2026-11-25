/**
 * Pure-Integer / Binary MNIST Dataset Loader & Offline Generator for GoldenBoltzmann.
 *
 * Compatible with:
 *  1. Real IDX3 / IDX1 MNIST files cached in `data/` or project root
 *     (`train-images-idx3-ubyte[.gz]`, `train-labels-idx1-ubyte[.gz]`,
 *      `t10k-images-idx3-ubyte[.gz]`,  `t10k-labels-idx1-ubyte[.gz]`)
 *     using zero TensorFlow / float32 dependencies (pure Uint8Array binary pixels: byte >= 128 => 1).
 *  2. Deterministic pure-integer 28x28 multi-variant handwritten-style digit synthesis
 *     for instant offline CLI tests and browser visualizers.
 */

export const IMAGE_DIM = 28;
export const IMAGE_SIZE = 784;
export const NUM_CLASSES = 10;

const IMAGE_HEADER_MAGIC = 2051;
const IMAGE_HEADER_BYTES = 16;
const LABEL_HEADER_MAGIC = 2049;
const LABEL_HEADER_BYTES = 8;
const BASE_URL = 'https://storage.googleapis.com/cvdf-datasets/mnist/';

// Pure integer sine table (10-degree increments * 1000) — zero floating-point trig!
const SIN10_X1000 = new Int16Array([
  0, 174, 342, 500, 643, 766, 866, 940, 985, 1000,
  985, 940, 866, 766, 643, 500, 342, 174, 0, -174,
  -342, -500, -643, -766, -866, -940, -985, -1000, -985, -940,
  -866, -766, -643, -500, -342, -174
]);

/**
 * Pure-integer 28x28 binary MNIST-style digit rasterizer.
 * Supports translation jitter, stroke thickness, and calligraphic slant variants.
 *
 * @param {number} digit - Digit class 0..9
 * @param {number} [variant=4] - Variant index (variant=4 is centered canonical)
 * @returns {Uint8Array} Flat 784-element binary array {0, 1}
 */
export function rasterizeMnistDigit(digit, variant = 4) {
  const img = new Uint8Array(IMAGE_SIZE);
  const dx = (variant % 3) - 1;
  const dy = (((variant / 3) | 0) % 3) - 1;
  const thick = variant >= 9 ? 2 : 1;
  const slantNum = variant >= 18 ? 1 : 0; // subtle integer shear

  function plot(x, y) {
    const shearX = slantNum ? (((14 - y) / 6) | 0) : 0;
    for (let oy = -thick; oy <= thick; oy++) {
      for (let ox = -thick; ox <= thick; ox++) {
        if (ox * ox + oy * oy <= thick * thick + 1) {
          const px = x + shearX + ox + dx;
          const py = y + oy + dy;
          if (px >= 2 && px < 26 && py >= 2 && py < 26) {
            img[py * IMAGE_DIM + px] = 1;
          }
        }
      }
    }
  }

  function line(x0, y0, x1, y1) {
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    const adx = Math.abs(x1 - x0);
    const ady = -Math.abs(y1 - y0);
    let err = adx + ady;
    let cx = x0;
    let cy = y0;
    while (true) {
      plot(cx, cy);
      if (cx === x1 && cy === y1) break;
      const e2 = err << 1;
      if (e2 >= ady) { err += ady; cx += sx; }
      if (e2 <= adx) { err += adx; cy += sy; }
    }
  }

  function arc(cx, cy, rx, ry, a0Deg, a1Deg) {
    const steps = Math.abs(a1Deg - a0Deg);
    const dir = a1Deg >= a0Deg ? 1 : -1;
    let prevX = null;
    let prevY = null;
    for (let s = 0; s <= steps; s += 10) {
      const deg = (((a0Deg + dir * s) % 360) + 360) % 360;
      const idx = ((deg / 10) | 0) % 36;
      const cosIdx = (idx + 9) % 36;
      const x = cx + (((rx * SIN10_X1000[cosIdx] + (SIN10_X1000[cosIdx] >= 0 ? 500 : -500)) / 1000) | 0);
      const y = cy + (((ry * SIN10_X1000[idx] + (SIN10_X1000[idx] >= 0 ? 500 : -500)) / 1000) | 0);
      if (prevX !== null) {
        line(prevX, prevY, x, y);
      } else {
        plot(x, y);
      }
      prevX = x;
      prevY = y;
    }
  }

  switch (digit | 0) {
    case 0:
      arc(14, 14, 6, 9, 0, 360);
      break;
    case 1:
      line(14, 5, 14, 23);
      line(10, 8, 14, 5);
      line(10, 23, 18, 23);
      break;
    case 2:
      arc(14, 10, 6, 5, 190, 380);
      line(19, 12, 8, 22);
      line(8, 22, 20, 22);
      break;
    case 3:
      arc(13, 9, 5, 4, 200, 430);
      arc(13, 18, 6, 5, 290, 520);
      line(11, 13, 15, 13);
      break;
    case 4:
      line(17, 5, 8, 16);
      line(8, 16, 21, 16);
      line(17, 5, 17, 23);
      break;
    case 5:
      line(19, 5, 9, 5);
      line(9, 5, 9, 13);
      arc(14, 17, 6, 5, 240, 490);
      break;
    case 6:
      line(17, 5, 9, 15);
      arc(14, 18, 5, 5, 0, 360);
      break;
    case 7:
      line(8, 6, 20, 6);
      line(20, 6, 12, 23);
      line(11, 14, 18, 14);
      break;
    case 8:
      arc(14, 9, 5, 4, 0, 360);
      arc(14, 18, 6, 5, 0, 360);
      break;
    case 9:
      arc(14, 10, 5, 5, 0, 360);
      line(19, 10, 13, 23);
      break;
  }
  return img;
}

/**
 * Corrupts a binary 28x28 digit using deterministic Golden Weyl integer salt-and-pepper noise
 * and/or horizontal band occlusion.
 *
 * @param {Uint8Array} cleanImg
 * @param {object} [opts]
 * @param {number} [opts.flipPercent=10] - Integer percentage 0..50 of pixels flipped
 * @param {boolean} [opts.occludeBand=false] - Zero out a 3-row horizontal band
 * @param {number} [opts.seed=144] - Integer seed
 * @returns {Uint8Array}
 */
export function corruptMnistDigit(cleanImg, { flipPercent = 10, occludeBand = false, seed = 144 } = {}) {
  const out = new Uint8Array(cleanImg);
  let state = (seed | 0) || 1;
  for (let i = 0; i < IMAGE_SIZE; i++) {
    state = (state + 0x9E3779B9) | 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
    const u = (z ^ (z >>> 16)) >>> 0;
    if ((u % 100) < (flipPercent | 0)) {
      out[i] ^= 1;
    }
  }
  if (occludeBand) {
    for (let r = 12; r <= 14; r++) {
      for (let c = 0; c < IMAGE_DIM; c++) out[r * IMAGE_DIM + c] = 0;
    }
  }
  return out;
}

/**
 * Generates class-separated batches `batches[0..9]` of pure-integer binary 28x28 digits.
 *
 * @param {number} [perClass=9] - Number of samples per digit class
 * @returns {{ classBatches: Uint8Array[][], canonicalDigits: Uint8Array[], source: string }}
 */
export function generateSyntheticMnist(perClass = 9) {
  const classBatches = Array.from({ length: NUM_CLASSES }, (_, d) =>
    Array.from({ length: perClass }, (__, k) => rasterizeMnistDigit(d, k))
  );
  const canonicalDigits = Array.from({ length: NUM_CLASSES }, (_, d) => rasterizeMnistDigit(d, 4));
  return { classBatches, canonicalDigits, source: 'synthetic-golden-28x28' };
}

export const FASHION_MNIST_LABELS = [
  'T-shirt/top', 'Trouser', 'Pullover', 'Dress', 'Coat',
  'Sandal', 'Shirt', 'Sneaker', 'Bag', 'Ankle boot'
];

const FASHION_BASE_URL = 'https://raw.githubusercontent.com/zalandoresearch/fashion-mnist/master/data/fashion/';

/**
 * Parses an uncompressed IDX3 image buffer into Uint8Array(784) records.
 * When `threshold === null` (or `< 0`), preserves exact raw `0..255` grayscale bytes.
 * Otherwise applies pure integer threshold `byte >= threshold ? 1 : 0`.
 */
export function parseIdxImages(u8Buffer, threshold = 128, maxCount = Infinity) {
  const view = new DataView(u8Buffer.buffer, u8Buffer.byteOffset, u8Buffer.byteLength);
  const magic = view.getUint32(0, false);
  if (magic !== IMAGE_HEADER_MAGIC) {
    throw new Error(`Invalid IDX3 magic ${magic} (expected ${IMAGE_HEADER_MAGIC})`);
  }
  const total = Math.min(view.getUint32(4, false), maxCount);
  const rows = view.getUint32(8, false);
  const cols = view.getUint32(12, false);
  const recBytes = rows * cols;
  const images = new Array(total);
  const keepRaw = threshold === null || threshold < 0;
  let offset = IMAGE_HEADER_BYTES;
  for (let n = 0; n < total; n++) {
    if (keepRaw) {
      images[n] = u8Buffer.slice(offset, offset + recBytes);
      offset += recBytes;
    } else {
      const img = new Uint8Array(recBytes);
      for (let i = 0; i < recBytes; i++) {
        img[i] = u8Buffer[offset++] >= threshold ? 1 : 0;
      }
      images[n] = img;
    }
  }
  return images;
}

/**
 * Parses an uncompressed IDX1 label buffer into a Uint8Array of class IDs 0..9.
 */
export function parseIdxLabels(u8Buffer, maxCount = Infinity) {
  const view = new DataView(u8Buffer.buffer, u8Buffer.byteOffset, u8Buffer.byteLength);
  const magic = view.getUint32(0, false);
  if (magic !== LABEL_HEADER_MAGIC) {
    throw new Error(`Invalid IDX1 magic ${magic} (expected ${LABEL_HEADER_MAGIC})`);
  }
  const total = Math.min(view.getUint32(4, false), maxCount);
  return u8Buffer.slice(LABEL_HEADER_BYTES, LABEL_HEADER_BYTES + total);
}

export const MNIST_FILES = [
  'train-images-idx3-ubyte',
  'train-labels-idx1-ubyte',
  't10k-images-idx3-ubyte',
  't10k-labels-idx1-ubyte'
];

function expectedMagicForFile(baseName) {
  return baseName.includes('images') ? IMAGE_HEADER_MAGIC : LABEL_HEADER_MAGIC;
}

/**
 * Downloads (from Google Cloud Storage CVDF mirror or custom `baseUrl`) and caches the 4
 * uncompressed IDX `.ubyte` files into `cacheDir` if not already cached on disk.
 *
 * Subsequent runs read directly from the local cache with zero network I/O.
 */
export async function downloadAndCacheMnist({
  cacheDir = null,
  verbose = true,
  baseUrl = BASE_URL,
  label = 'MNIST'
} = {}) {
  const isNode = typeof process !== 'undefined' && Boolean(process.versions?.node);
  if (!isNode) {
    throw new Error('downloadAndCacheMnist is only supported in Node.js environments.');
  }

  const fs = await import('node:fs');
  const path = await import('node:path');
  const zlib = await import('node:zlib');
  const https = await import('node:https');
  const { fileURLToPath } = await import('node:url');

  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const resolvedDir = cacheDir ? path.resolve(cacheDir) : moduleDir;
  fs.mkdirSync(resolvedDir, { recursive: true });

  function hasValidCachedFile(filePath, expectedMagic) {
    if (!fs.existsSync(filePath)) return false;
    const stat = fs.statSync(filePath);
    if (stat.size < 16) return false;
    const fd = fs.openSync(filePath, 'r');
    try {
      const hdr = Buffer.alloc(4);
      fs.readSync(fd, hdr, 0, 4, 0);
      return hdr.readUInt32BE(0) === expectedMagic;
    } finally {
      fs.closeSync(fd);
    }
  }

  function fetchBufferWithRedirects(url, redirectsLeft = 5) {
    return new Promise((resolve, reject) => {
      https.get(url, (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirectsLeft > 0
        ) {
          res.resume();
          const nextUrl = new URL(res.headers.location, url).toString();
          resolve(fetchBufferWithRedirects(nextUrl, redirectsLeft - 1));
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode} downloading ${url}`));
          return;
        }
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      }).on('error', reject);
    });
  }

  const files = {};
  let downloadedCount = 0;

  for (const baseName of MNIST_FILES) {
    const targetPath = path.join(resolvedDir, baseName);
    const gzPath = `${targetPath}.gz`;
    const magic = expectedMagicForFile(baseName);

    if (hasValidCachedFile(targetPath, magic)) {
      files[baseName] = targetPath;
      if (verbose) console.log(`[MNIST cache hit]  ${targetPath}`);
      continue;
    }

    if (fs.existsSync(gzPath)) {
      const raw = zlib.gunzipSync(fs.readFileSync(gzPath));
      if (raw.readUInt32BE(0) !== magic) {
        throw new Error(`Invalid IDX header in ${gzPath}`);
      }
      const tmpPath = `${targetPath}.tmp-${process.pid}`;
      fs.writeFileSync(tmpPath, raw);
      fs.renameSync(tmpPath, targetPath);
      files[baseName] = targetPath;
      if (verbose) console.log(`[MNIST unpacked]   ${targetPath}`);
      continue;
    }

    const url = `${baseUrl}${baseName}.gz`;
    if (verbose) console.log(`[${label} download] Fetching ${url} ...`);
    const gzBuf = await fetchBufferWithRedirects(url);
    const rawBuf = zlib.gunzipSync(gzBuf);
    if (rawBuf.readUInt32BE(0) !== magic) {
      throw new Error(`Corrupt IDX magic in downloaded ${baseName}`);
    }
    const tmpPath = `${targetPath}.tmp-${process.pid}`;
    fs.writeFileSync(tmpPath, rawBuf);
    fs.renameSync(tmpPath, targetPath);
    files[baseName] = targetPath;
    downloadedCount++;
    if (verbose) {
      console.log(`[${label} cached]   Saved ${baseName} (${(rawBuf.byteLength / (1024 * 1024)).toFixed(2)} MB)`);
    }
  }

  return { cacheDir: resolvedDir, files, downloadedCount };
}

/**
 * Downloads and caches Fashion-MNIST IDX `.ubyte` files into `data/fashion-mnist/`.
 */
export async function downloadAndCacheFashionMnist({ cacheDir = null, verbose = true } = {}) {
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const resolved = cacheDir ? path.resolve(cacheDir) : path.join(moduleDir, 'fashion-mnist');
  return downloadAndCacheMnist({
    cacheDir: resolved,
    verbose,
    baseUrl: FASHION_BASE_URL,
    label: 'Fashion-MNIST'
  });
}

/**
 * Loads real IDX binary files from `data/` (downloading & caching automatically when
 * `allowDownload: true`), returning class-separated `Uint8Array(784)` training batches
 * and held-out `t10k` test batches. Falls back cleanly to synthetic 28x28 digits if offline
 * and uncached.
 */
export async function loadGoldenMnist({
  perClass = 16,
  testPerClass = 20,
  dataDir = null,
  allowDownload = true,
  verbose = false,
  threshold = 128,
  rawGrayscale = false,
  strided = false,
  loadAll = false,
  baseUrl = BASE_URL,
  datasetLabel = 'MNIST',
  sourceName = 'idx-mnist-disk'
} = {}) {
  const isNode = typeof process !== 'undefined' && Boolean(process.versions?.node);
  if (!isNode) {
    const syn = generateSyntheticMnist(perClass);
    return { ...syn, testBatches: syn.classBatches };
  }

  const fs = await import('node:fs');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');

  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const targetDir = dataDir ? path.resolve(dataDir) : moduleDir;

  try {
    const allCached = MNIST_FILES.every((f) => fs.existsSync(path.join(targetDir, f)));
    if (!allCached && allowDownload) {
      await downloadAndCacheMnist({ cacheDir: targetDir, verbose, baseUrl, label: datasetLabel });
    }

    const trainImgPath = path.join(targetDir, 'train-images-idx3-ubyte');
    const trainLblPath = path.join(targetDir, 'train-labels-idx1-ubyte');
    const testImgPath = path.join(targetDir, 't10k-images-idx3-ubyte');
    const testLblPath = path.join(targetDir, 't10k-labels-idx1-ubyte');
    const parseThresh = rawGrayscale ? null : threshold;

    if (fs.existsSync(trainImgPath) && fs.existsSync(trainLblPath)) {
      const effectivePerClass = loadAll ? 60000 : perClass;
      const maxTrainScan = (loadAll || effectivePerClass > 2000)
        ? 60000
        : (strided ? 30000 : Math.min(60000, Math.max(3000, effectivePerClass * 30)));
      const trainImages = parseIdxImages(new Uint8Array(fs.readFileSync(trainImgPath)), parseThresh, maxTrainScan);
      const trainLabels = parseIdxLabels(new Uint8Array(fs.readFileSync(trainLblPath)), maxTrainScan);

      let classBatches;
      if (strided && !loadAll) {
        const buckets = Array.from({ length: NUM_CLASSES }, () => []);
        for (let i = 0; i < trainLabels.length; i++) {
          const c = trainLabels[i];
          if (c >= 0 && c < NUM_CLASSES) buckets[c].push(trainImages[i]);
        }
        classBatches = buckets.map((b) => {
          const cnt = Math.min(effectivePerClass, b.length);
          const step = Math.max(1, (b.length / Math.max(1, cnt)) | 0);
          return Array.from({ length: cnt }, (_, k) => b[k * step]);
        });
      } else {
        classBatches = Array.from({ length: NUM_CLASSES }, () => []);
        for (let i = 0; i < trainLabels.length; i++) {
          const c = trainLabels[i];
          if (c >= 0 && c < NUM_CLASSES && classBatches[c].length < effectivePerClass) {
            classBatches[c].push(trainImages[i]);
          }
        }
      }

      let testBatches = classBatches;
      if (fs.existsSync(testImgPath) && fs.existsSync(testLblPath)) {
        const effectiveTestPerClass = loadAll ? 10000 : testPerClass;
        const maxTestScan = (loadAll || strided || effectiveTestPerClass >= 500)
          ? 10000
          : Math.min(10000, Math.max(2000, effectiveTestPerClass * 25));
        const testImages = parseIdxImages(new Uint8Array(fs.readFileSync(testImgPath)), parseThresh, maxTestScan);
        const testLabels = parseIdxLabels(new Uint8Array(fs.readFileSync(testLblPath)), maxTestScan);
        let tBatches;
        if (strided && !loadAll && effectiveTestPerClass < 800) {
          const tBuckets = Array.from({ length: NUM_CLASSES }, () => []);
          for (let i = 0; i < testLabels.length; i++) {
            const c = testLabels[i];
            if (c >= 0 && c < NUM_CLASSES) tBuckets[c].push(testImages[i]);
          }
          tBatches = tBuckets.map((b) => {
            const cnt = Math.min(effectiveTestPerClass, b.length);
            const step = Math.max(1, (b.length / Math.max(1, cnt)) | 0);
            return Array.from({ length: cnt }, (_, k) => b[k * step]);
          });
        } else {
          tBatches = Array.from({ length: NUM_CLASSES }, () => []);
          for (let i = 0; i < testLabels.length; i++) {
            const c = testLabels[i];
            if (c >= 0 && c < NUM_CLASSES && tBatches[c].length < effectiveTestPerClass) {
              tBatches[c].push(testImages[i]);
            }
          }
        }
        if (tBatches.every((b) => b.length > 0)) {
          testBatches = tBatches;
        }
      }

      if (classBatches.every((b) => b.length > 0)) {
        const canonicalDigits = classBatches.map((b) => b[0]);
        return {
          classBatches,
          testBatches,
          canonicalDigits,
          source: sourceName
        };
      }
    }
  } catch (err) {
    if (verbose) {
      console.warn(`[${datasetLabel} fallback] Could not load/download IDX (${err.message}); using synthetic 28x28.`);
    }
  }

  const syn = generateSyntheticMnist(perClass);
  return { ...syn, testBatches: syn.classBatches };
}

/**
 * Loads Fashion-MNIST (`60k` train / `10k` test, 10 garment classes) from `data/fashion-mnist/`,
 * defaulting to `rawGrayscale: true` (exact `0..255` Uint8Array(784) pixel bytes).
 */
export async function loadFashionMnist({
  perClass = 2000,
  testPerClass = 1000,
  dataDir = null,
  allowDownload = true,
  verbose = true,
  rawGrayscale = true,
  threshold = 64,
  strided = false,
  loadAll = false
} = {}) {
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const targetDir = dataDir ? path.resolve(dataDir) : path.join(moduleDir, 'fashion-mnist');
  return loadGoldenMnist({
    perClass,
    testPerClass,
    dataDir: targetDir,
    allowDownload,
    verbose,
    threshold,
    rawGrayscale,
    strided,
    loadAll,
    baseUrl: FASHION_BASE_URL,
    datasetLabel: 'Fashion-MNIST',
    sourceName: 'idx-fashion-mnist-disk'
  });
}

// Allow running `node data/mnist_golden.js [--fashion]` directly to populate/verify disk cache
if (typeof process !== 'undefined' && process.argv?.[1]?.endsWith('mnist_golden.js')) {
  const isFashion = process.argv.includes('--fashion');
  const fn = isFashion ? downloadAndCacheFashionMnist : downloadAndCacheMnist;
  const tag = isFashion ? 'Fashion-MNIST' : 'MNIST';
  fn({ verbose: true }).then(({ cacheDir, downloadedCount }) => {
    console.log(`${tag} cache ready in ${cacheDir} (${downloadedCount} newly downloaded).`);
  }).catch((err) => {
    console.error(`${tag} download failed:`, err.message);
    process.exit(1);
  });
}

