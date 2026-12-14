/**
 * Pure-JS Zero-Dependency ISO/IEC 18004 QR Code Matrix Generator (Versions 1..12, Byte Mode, ECC Level L).
 * Produces an exact boolean module grid rendered as a crisp responsive SVG for mobile camera scanning.
 */

// Total codewords & ECC codewords per block (1-block / 2-block ECC Level L, Versions 1..12)
// Format: [totalDataBytes, ecCodewordsPerBlock, numBlocksGroup1, dataPerBlockG1, numBlocksGroup2, dataPerBlockG2, alignCoords]
const QR_VERSION_SPECS_L = [
  null,
  [19,  7,  1, 19,  0, 0,  []],
  [34,  10, 1, 34,  0, 0,  [6, 18]],
  [55,  15, 1, 55,  0, 0,  [6, 22]],
  [80,  20, 1, 80,  0, 0,  [6, 26]],
  [108, 26, 1, 108, 0, 0,  [6, 30]],
  [136, 18, 2, 68,  0, 0,  [6, 34]],
  [156, 20, 2, 78,  0, 0,  [6, 22, 38]],
  [194, 24, 2, 97,  0, 0,  [6, 24, 42]],
  [232, 30, 2, 116, 0, 0,  [6, 26, 46]],
  [274, 18, 2, 68,  2, 69, [6, 28, 50]],
  [324, 20, 4, 81,  0, 0,  [6, 30, 54]],
  [370, 24, 2, 92,  2, 93, [6, 32, 58]]
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_EXP[i + 255] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeRemainder(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    for (let j = 0; j < ecLen; j++) {
      rem[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return rem;
}

function pickVersionForBytes(byteLen) {
  for (let v = 1; v <= 12; v++) {
    const cap = QR_VERSION_SPECS_L[v][0];
    const headerBits = 4 + (v <= 9 ? 8 : 16);
    const usableBytes = Math.floor((cap * 8 - headerBits) / 8);
    if (byteLen <= usableBytes) return v;
  }
  throw new RangeError(`QR payload too long (${byteLen} bytes > Version 12-L max)`);
}

function encodeDataCodewords(utf8Bytes, version) {
  const totalDataBytes = QR_VERSION_SPECS_L[version][0];
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };

  // Byte mode indicator = 0100
  pushBits(0b0100, 4);
  pushBits(utf8Bytes.length, version <= 9 ? 8 : 16);
  for (let i = 0; i < utf8Bytes.length; i++) pushBits(utf8Bytes[i], 8);

  const maxBits = totalDataBytes * 8;
  const term = Math.min(4, maxBits - bits.length);
  pushBits(0, term);
  while ((bits.length & 7) !== 0) bits.push(0);

  const codewords = new Uint8Array(totalDataBytes);
  let byteIdx = 0;
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let k = 0; k < 8; k++) b = (b << 1) | bits[i + k];
    codewords[byteIdx++] = b;
  }
  const pads = [0xec, 0x11];
  let pIdx = 0;
  while (byteIdx < totalDataBytes) {
    codewords[byteIdx++] = pads[pIdx & 1];
    pIdx++;
  }
  return codewords;
}

function interleaveBlocks(dataCodewords, version) {
  const [, ecLen, g1Blocks, g1Data, g2Blocks, g2Data] = QR_VERSION_SPECS_L[version];
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (let b = 0; b < g1Blocks; b++) {
    const slice = dataCodewords.subarray(offset, offset + g1Data);
    offset += g1Data;
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeRemainder(slice, ecLen));
  }
  for (let b = 0; b < g2Blocks; b++) {
    const slice = dataCodewords.subarray(offset, offset + g2Data);
    offset += g2Data;
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeRemainder(slice, ecLen));
  }

  const out = [];
  const maxDataLen = Math.max(g1Data, g2Data);
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) out.push(blk[i]);
    }
  }
  for (let i = 0; i < ecLen; i++) {
    for (const eblk of ecBlocks) out.push(eblk[i]);
  }
  return new Uint8Array(out);
}

function computeFormatBitsL(mask) {
  // ECC Level L = 01
  const data = (0b01 << 3) | (mask & 7);
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= (0x537 << (i - 10));
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version) {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= (0x1f25 << (i - 12));
  }
  return (version << 12) | rem;
}

export function generateQrMatrix(text) {
  const utf8 = new TextEncoder().encode(String(text));
  const version = pickVersionForBytes(utf8.length);
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (x, y, dark) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    modules[y][x] = dark ? 1 : 0;
    isFunc[y][x] = 1;
  };

  const placeFinder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFunc(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
    }
  };

  placeFinder(3, 3);
  placeFinder(size - 4, 3);
  placeFinder(3, size - 4);

  // Timing patterns
  for (let i = 0; i < size; i++) {
    if (!isFunc[6][i]) setFunc(i, 6, i % 2 === 0);
    if (!isFunc[i][6]) setFunc(6, i, i % 2 === 0);
  }

  // Alignment patterns
  const align = QR_VERSION_SPECS_L[version][6];
  for (let i = 0; i < align.length; i++) {
    for (let j = 0; j < align.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) {
        continue;
      }
      const cx = align[i], cy = align[j];
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          setFunc(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }
  }

  // Reserve format info & dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
    if (i < 8) {
      setFunc(size - 1 - i, 8, false);
      setFunc(8, size - 1 - i, false);
    }
  }
  setFunc(8, size - 8, true);

  // Version info for v >= 7
  if (version >= 7) {
    const vBits = computeVersionBits(version);
    for (let i = 0; i < 18; i++) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  // Zig-zag data placement
  const allCodewords = interleaveBlocks(encodeDataCodewords(utf8, version), version);
  let bitIdx = 0;
  const totalBits = allCodewords.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!isFunc[y][x] && bitIdx < totalBits) {
          const b = (allCodewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
          modules[y][x] = b;
          bitIdx++;
        }
      }
    }
  }

  // Apply Mask 0 ((x + y) % 2 === 0) and write format bits
  const mask = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!isFunc[y][x] && ((x + y) & 1) === 0) {
        modules[y][x] ^= 1;
      }
    }
  }

  const fmt = computeFormatBitsL(mask);
  for (let i = 0; i <= 5; i++) setFunc(8, i, ((fmt >>> i) & 1) === 1);
  setFunc(8, 7, ((fmt >>> 6) & 1) === 1);
  setFunc(8, 8, ((fmt >>> 7) & 1) === 1);
  setFunc(7, 8, ((fmt >>> 8) & 1) === 1);
  for (let i = 9; i < 15; i++) setFunc(14 - i, 8, ((fmt >>> i) & 1) === 1);

  for (let i = 0; i < 8; i++) setFunc(size - 1 - i, 8, ((fmt >>> i) & 1) === 1);
  for (let i = 8; i < 15; i++) setFunc(8, size - 15 + i, ((fmt >>> i) & 1) === 1);
  setFunc(8, size - 8, true);

  return { size, version, modules };
}

export function buildQrSvgPath(matrix, margin = 3) {
  const { size, modules } = matrix;
  const parts = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (modules[y][x]) {
        parts.push(`M${x + margin},${y + margin}h1v1h-1z`);
      }
    }
  }
  return {
    viewSize: size + margin * 2,
    pathData: parts.join('')
  };
}
