import { VM_OPCODES } from './GraphCompiler.js';
import {
  createGloatConfig,
  gloatRecip,
  gloatNeg,
  gloatCmp,
  gloatMul,
  gloatDiv,
  gloatSqrt,
  gloatRsqrt,
  gloatAdd,
  gloatSub,
  gloatGLog,
  gloatGExp,
  gloatELog,
  gloatEExp,
  gloatHLog,
  gloatHExp,
  gloatFLog,
  gloatFExp,
  ugloatSwarRecipU32,
  ugloatAdd,
  projectLowBitsAndPrimes
} from '../codec/GoldenGloat.js';
import {
  softFP16RecipU32,
  softFP16MulU32,
  softFP16RsqrtU32,
  softFP16AddU32
} from '../codec/SoftIEEEFloat.js';
import { decodeFibonacciLanesParallel } from '../codec/GoldenFibonacciEntropy.js';
import { GLOAT_GPU_OPCODES } from './processes/GoldenGloatProcess.js';
import {
  srszAddCarryFree,
  srszKoggeStoneCanonicalize
} from './processes/SRSZKoggeStoneProcess.js';

/**
 * CpuGraphInterpreter — Deterministic Pure-JS MWN Opcode VM & HEAP Interpreter.
 *
 * Executes the exact 8-word `INSTRUCTIONS` tape produced by `GraphCompiler.compile()`
 * over a flat `Uint32Array` `HEAP` across `batchSize` jobs with bit-exact parity against
 * the WebGPU Megakernel (`NumerakEngineV2`).
 *
 * Zero WebGPU dependency, zero `deep_learning/` imports, zero `crypto/` imports.
 */

const CUSTOM_CPU_HANDLERS = new Map();
const GLOAT_MODES_BY_CODE = ['regular', 'super_octave', 'uniform_glog', 'recursive'];

/**
 * Registers an external process CPU handler `(ctx) => void` without introducing static imports.
 */
export function registerCpuProcessHandler(processClassName, handlerFn) {
  CUSTOM_CPU_HANDLERS.set(processClassName, handlerFn);
}

export function readMwnBig(heap, basePtr, limbCount) {
  let acc = 0n;
  for (let i = limbCount - 1; i >= 0; i--) {
    acc = (acc << 32n) | BigInt(heap[basePtr + i] >>> 0);
  }
  return acc;
}

export function writeMwnBig(heap, basePtr, limbCount, valBig) {
  let v = valBig;
  for (let i = 0; i < limbCount; i++) {
    heap[basePtr + i] = Number(v & 0xffffffffn) >>> 0;
    v >>= 32n;
  }
}

function bitLengthBig(v) {
  if (v <= 0n) return 0;
  let len = 0;
  let cur = v;
  while (cur >= 0x100000000n) {
    cur >>= 32n;
    len += 32;
  }
  const n = Number(cur) >>> 0;
  return len + (n === 0 ? 0 : (32 - Math.clz32(n)));
}

function trailingZerosBig(v, maxBits) {
  if (v === 0n) return 0;
  let tz = 0;
  let cur = v;
  while (tz < maxBits && (cur & 0xffffffffn) === 0n) {
    cur >>= 32n;
    tz += 32;
  }
  const low32 = Number(cur & 0xffffffffn) >>> 0;
  if (low32 === 0) return 0;
  return tz + (31 - Math.clz32(low32 & -low32));
}

function powModBig(base, exp, mod) {
  if (mod <= 1n) return 0n;
  let res = 1n % mod;
  let b = ((base % mod) + mod) % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) res = (res * b) % mod;
    b = (b * b) % mod;
    e >>= 1n;
  }
  return res;
}

function fibBigIntAt(index) {
  const n = index | 0;
  if (n <= 0) return 0n;
  if (n === 1 || n === 2) return 1n;
  let a = 0n;
  let b = 1n;
  const topBit = 31 - Math.clz32(n);
  for (let bit = topBit; bit >= 0; bit--) {
    const c = a * ((b << 1n) - a);
    const d = a * a + b * b;
    if ((n >>> bit) & 1) {
      a = d;
      b = c + d;
    } else {
      a = c;
      b = d;
    }
  }
  return a;
}

function pisanoReflectZ(z, mBase) {
  const rank = Math.floor(z / mBase) >>> 0;
  const i = (z % mBase) >>> 0;
  if (i === 0) return [0, 1];
  const isOdd = (mBase & 1) === 1;
  if (isOdd) {
    if (rank === 0) return [i, 1];
    if (rank === 2) return [i, 0];
    const j = (mBase - i) >>> 0;
    const iOdd = (i & 1) === 1;
    if (rank === 1) return [j, iOdd ? 1 : 0];
    return [j, iOdd ? 0 : 1];
  }
  if (rank === 0) return [i, 1];
  const j = (mBase - i) >>> 0;
  const jOdd = (j & 1) === 1;
  return [j, jOdd ? 1 : 0];
}

function unpackGloatCfg(packedCfg) {
  const width = packedCfg & 0xff;
  const pBits = (packedCfg >>> 8) & 0xff;
  const modeCode = (packedCfg >>> 16) & 0xff;
  const mode = GLOAT_MODES_BY_CODE[modeCode] || 'regular';
  return createGloatConfig({ width: width || 16, pBits: pBits || undefined, mode });
}

function materializeOrdinalOperandBig(heap, basePtr, limbCount, maxBins, modeFlag) {
  // modeFlag: 'mwn' | 'sparse' | 'bitpacked'
  if (modeFlag === 'mwn') {
    return readMwnBig(heap, basePtr, limbCount);
  }
  if (modeFlag === 'sparse') {
    const n = Math.min(heap[basePtr] >>> 0, maxBins >>> 0);
    let sum = 0n;
    for (let idx = 0; idx < n; idx++) {
      const ord = heap[basePtr + 1 + idx] >>> 0;
      if (ord >= 1 && ord < maxBins) {
        sum += fibBigIntAt(ord);
      }
    }
    return sum;
  }
  // bitpacked GMT ordinals across limbCount words (bit s corresponds to F_s for s >= 1)
  let sum = 0n;
  let fPrev = 0n;
  let fCur = 1n;
  const totalBits = limbCount * 32;
  for (let s = 1; s < totalBits; s++) {
    const w = heap[basePtr + (s >>> 5)] >>> 0;
    if ((w >>> (s & 31)) & 1) {
      sum += fCur;
    }
    const fNext = fPrev + fCur;
    fPrev = fCur;
    fCur = fNext;
  }
  return sum;
}

export function writeInputsToCpuHeap(heap, heapMap, inputs, batchSize, totalHeapPerJob, limbCount) {
  if (!inputs) return;
  for (const [extId, heapInfo] of heapMap.entries()) {
    const data = inputs[extId];
    if (data === undefined || data === null) continue;

    let dataBuffer;
    if (data instanceof Uint32Array) {
      dataBuffer = data;
    } else if (ArrayBuffer.isView(data)) {
      dataBuffer = new Uint32Array(data.buffer, data.byteOffset, Math.floor(data.byteLength / 4));
    } else if (Array.isArray(data)) {
      dataBuffer = new Uint32Array(data);
    } else if (typeof data === 'object') {
      dataBuffer = new Uint32Array(Object.values(data));
    } else {
      continue;
    }

    const slotSize = heapInfo.size || 1;
    const totalElements = slotSize * batchSize;
    const expectedWords = totalElements * limbCount;
    if (
      dataBuffer.length > 0 &&
      dataBuffer.length < expectedWords &&
      dataBuffer.length % totalElements === 0
    ) {
      const srcLimbs = dataBuffer.length / totalElements;
      const widened = new Uint32Array(expectedWords);
      for (let el = 0; el < totalElements; el++) {
        widened.set(dataBuffer.subarray(el * srcLimbs, (el + 1) * srcLimbs), el * limbCount);
      }
      dataBuffer = widened;
    }

    if (batchSize === 1) {
      const wordOffset = heapInfo.heap_index * limbCount;
      const maxCopy = Math.min(dataBuffer.length, heap.length - wordOffset);
      if (maxCopy > 0) heap.set(dataBuffer.subarray(0, maxCopy), wordOffset);
    } else {
      const elementsPerJob = Math.floor(dataBuffer.length / batchSize);
      for (let j = 0; j < batchSize; j++) {
        const jobSlice = dataBuffer.subarray(j * elementsPerJob, (j + 1) * elementsPerJob);
        const wordOffset = j * totalHeapPerJob + heapInfo.heap_index * limbCount;
        const maxCopy = Math.min(jobSlice.length, heap.length - wordOffset);
        if (maxCopy > 0) heap.set(jobSlice.subarray(0, maxCopy), wordOffset);
      }
    }
  }
}

/**
 * Executes a compiled `GraphCompiler` program on the CPU over `heap` (`Uint32Array`).
 */
export function executeInstructionsOnCpuHeap({
  heap,
  instructions,
  instructionCount,
  opcodeMap,
  heapMap,
  exp2LutBuffer,
  options,
  batchSize = 1,
  totalHeapPerJob
}) {
  const limbCount = options.limbCount || 8;
  const fpBits = options.fpBits ?? 128;
  const maxBins = options.maxBins || 8192;
  const maxVmTicks = Math.max(1, (options.maxVmTicks | 0) || 4096);
  const totalBits = limbCount * 32;
  const modVal = 1n << BigInt(totalBits);
  const mask = modVal - 1n;
  const fpShift = BigInt(fpBits);

  const codeToProcessName = new Map();
  if (opcodeMap) {
    for (const [procName, code] of opcodeMap.entries()) {
      codeToProcessName.set(code >>> 0, procName);
    }
  }

  const slotSizeByHeapIndex = new Map();
  if (heapMap) {
    for (const info of heapMap.values()) {
      const prev = slotSizeByHeapIndex.get(info.heap_index) || 1;
      if ((info.size || 1) > prev) {
        slotSizeByHeapIndex.set(info.heap_index, info.size || 1);
      }
    }
  }
  const getSlotSize = (heapIdx) => slotSizeByHeapIndex.get(heapIdx >>> 0) || 1;

  // Pre-decode EXP2_LUT rows into BigInts for 0-ULP bit-exact MWNFPExp2Process parity
  let exp2LutBig = null;
  if (exp2LutBuffer && exp2LutBuffer.length >= fpBits * limbCount) {
    exp2LutBig = new Array(fpBits);
    for (let k = 0; k < fpBits; k++) {
      exp2LutBig[k] = readMwnBig(exp2LutBuffer, k * limbCount, limbCount);
    }
  }

  const fpMulTrunc = (a, b) => (((a * b) >> fpShift) & mask);

  for (let jobId = 0; jobId < batchSize; jobId++) {
    const jobBase = jobId * totalHeapPerJob;
    const ptrOf = (heapSlot) => jobBase + (heapSlot >>> 0) * limbCount;
    const loopCtr = new Uint32Array(4);
    let pc = 0;
    let ticks = 0;

    while (pc < instructionCount && ticks < maxVmTicks) {
      const opPtr = pc * 8;
      const opcode = instructions[opPtr] >>> 0;

      // 1. VM Control-Flow Opcodes (0xFFF0 .. 0xFFF7)
      if (opcode >= 0xFFF0 && opcode <= 0xFFF7) {
        if (opcode === VM_OPCODES.OP_HALT) {
          pc = instructionCount;
        } else if (opcode === VM_OPCODES.OP_JMP) {
          pc = instructions[opPtr + 1] >>> 0;
        } else if (opcode === VM_OPCODES.OP_LOOP_INIT) {
          const reg = instructions[opPtr + 1] & 3;
          const useHeap = instructions[opPtr + 4] >>> 0;
          let cnt = instructions[opPtr + 2] >>> 0;
          if (useHeap !== 0) {
            cnt = heap[ptrOf(instructions[opPtr + 3])] >>> 0;
          }
          loopCtr[reg] = cnt;
          const skipPc = instructions[opPtr + 5] >>> 0;
          if (cnt === 0 && skipPc !== 0xFFFFFFFF) {
            pc = skipPc;
          } else {
            pc = pc + 1;
          }
        } else if (opcode === VM_OPCODES.OP_LOOP_DEC_JNZ) {
          const reg = instructions[opPtr + 1] & 3;
          const targetPc = instructions[opPtr + 2] >>> 0;
          if (loopCtr[reg] > 1) {
            loopCtr[reg] = (loopCtr[reg] - 1) >>> 0;
            pc = targetPc;
          } else {
            loopCtr[reg] = 0;
            pc = pc + 1;
          }
        } else if (opcode === VM_OPCODES.OP_JZ_HEAP) {
          const base = ptrOf(instructions[opPtr + 1]);
          let isZero = true;
          for (let li = 0; li < limbCount; li++) {
            if (heap[base + li] !== 0) {
              isZero = false;
              break;
            }
          }
          pc = isZero ? (instructions[opPtr + 2] >>> 0) : (pc + 1);
        } else if (opcode === VM_OPCODES.OP_JNZ_HEAP) {
          const base = ptrOf(instructions[opPtr + 1]);
          let isNz = false;
          for (let li = 0; li < limbCount; li++) {
            if (heap[base + li] !== 0) {
              isNz = true;
              break;
            }
          }
          pc = isNz ? (instructions[opPtr + 2] >>> 0) : (pc + 1);
        } else if (opcode === VM_OPCODES.OP_JZ_SYNDROME_CLEAN) {
          const synBase = ptrOf(instructions[opPtr + 1]);
          let clean = true;
          for (let li = 0; li < limbCount; li++) {
            if (heap[synBase + li] !== 0) {
              clean = false;
              break;
            }
          }
          const minMargin = instructions[opPtr + 3] >>> 0;
          if (clean && minMargin > 0) {
            const marBase = ptrOf(instructions[opPtr + 2]);
            let marOk = (heap[marBase] >>> 0) >= minMargin;
            for (let li = 1; li < limbCount; li++) {
              if (heap[marBase + li] !== 0) {
                marOk = true;
                break;
              }
            }
            clean = marOk;
          }
          if (clean) {
            const tickSlot = instructions[opPtr + 5] >>> 0;
            if (tickSlot !== 0xFFFFFFFF) {
              const tickBase = ptrOf(tickSlot);
              heap[tickBase] = (ticks + 1) >>> 0;
              for (let li = 1; li < limbCount; li++) heap[tickBase + li] = 0;
            }
            pc = instructions[opPtr + 4] >>> 0;
          } else {
            pc = pc + 1;
          }
        } else if (opcode === VM_OPCODES.OP_STORE_TICKS) {
          const outBase = ptrOf(instructions[opPtr + 1]);
          heap[outBase] = (ticks + 1) >>> 0;
          for (let li = 1; li < limbCount; li++) heap[outBase + li] = 0;
          pc = pc + 1;
        }
        ticks++;
        continue;
      }

      // 2. Registered MWN / Golden Process Opcodes
      const procName = codeToProcessName.get(opcode);
      if (!procName) {
        pc = instructionCount;
        break;
      }

      switch (procName) {
        case 'MWNAddProcess': {
          const outSlot = instructions[opPtr + 1];
          const aSlot = instructions[opPtr + 2];
          const bSlot = instructions[opPtr + 3];
          const sz = getSlotSize(outSlot);
          const outBase = ptrOf(outSlot);
          const aBase = ptrOf(aSlot);
          const bBase = ptrOf(bSlot);
          for (let e = 0; e < sz; e++) {
            const off = e * limbCount;
            const a = readMwnBig(heap, aBase + off, limbCount);
            const b = readMwnBig(heap, bBase + off, limbCount);
            writeMwnBig(heap, outBase + off, limbCount, (a + b) & mask);
          }
          break;
        }

        case 'MWNSubtractProcess': {
          const outSlot = instructions[opPtr + 1];
          const aSlot = instructions[opPtr + 2];
          const bSlot = instructions[opPtr + 3];
          const sz = (instructions[opPtr + 4] >>> 0) || getSlotSize(outSlot);
          const outBase = ptrOf(outSlot);
          const aBase = ptrOf(aSlot);
          const bBase = ptrOf(bSlot);
          for (let e = 0; e < sz; e++) {
            const off = e * limbCount;
            const a = readMwnBig(heap, aBase + off, limbCount);
            const b = readMwnBig(heap, bBase + off, limbCount);
            writeMwnBig(heap, outBase + off, limbCount, (a - b + modVal) & mask);
          }
          break;
        }

        case 'MWNMultiplyProcess': {
          const outSlot = instructions[opPtr + 1];
          const aSlot = instructions[opPtr + 2];
          const bSlot = instructions[opPtr + 3];
          const sz = getSlotSize(outSlot);
          const outBase = ptrOf(outSlot);
          const aBase = ptrOf(aSlot);
          const bBase = ptrOf(bSlot);
          for (let e = 0; e < sz; e++) {
            const off = e * limbCount;
            const a = readMwnBig(heap, aBase + off, limbCount);
            const b = readMwnBig(heap, bBase + off, limbCount);
            writeMwnBig(heap, outBase + off, limbCount, (a * b) & mask);
          }
          break;
        }

        case 'MWNDivideProcess': {
          const outSlot = instructions[opPtr + 1];
          const aSlot = instructions[opPtr + 2];
          const bSlot = instructions[opPtr + 3];
          const sz = getSlotSize(outSlot);
          const outBase = ptrOf(outSlot);
          const aBase = ptrOf(aSlot);
          const bBase = ptrOf(bSlot);
          for (let e = 0; e < sz; e++) {
            const off = e * limbCount;
            const a = readMwnBig(heap, aBase + off, limbCount);
            const b = readMwnBig(heap, bBase + off, limbCount);
            writeMwnBig(heap, outBase + off, limbCount, b === 0n ? 0n : ((a / b) & mask));
          }
          break;
        }

        case 'MWNExpProcess': {
          const outBase = ptrOf(instructions[opPtr + 1]);
          const a = readMwnBig(heap, ptrOf(instructions[opPtr + 2]), limbCount);
          const b = readMwnBig(heap, ptrOf(instructions[opPtr + 3]), limbCount);
          writeMwnBig(heap, outBase, limbCount, powModBig(a, b, modVal));
          break;
        }

        case 'MWNMinProcess': {
          const outSlot = instructions[opPtr + 1];
          const aBase = ptrOf(instructions[opPtr + 2]);
          const bBase = ptrOf(instructions[opPtr + 3]);
          const sz = (instructions[opPtr + 4] >>> 0) || getSlotSize(outSlot);
          const outBase = ptrOf(outSlot);
          for (let e = 0; e < sz; e++) {
            const off = e * limbCount;
            const a = readMwnBig(heap, aBase + off, limbCount);
            const b = readMwnBig(heap, bBase + off, limbCount);
            writeMwnBig(heap, outBase + off, limbCount, a < b ? a : b);
          }
          break;
        }

        case 'MWNMaxProcess': {
          const outSlot = instructions[opPtr + 1];
          const aBase = ptrOf(instructions[opPtr + 2]);
          const bBase = ptrOf(instructions[opPtr + 3]);
          const sz = (instructions[opPtr + 4] >>> 0) || getSlotSize(outSlot);
          const outBase = ptrOf(outSlot);
          for (let e = 0; e < sz; e++) {
            const off = e * limbCount;
            const a = readMwnBig(heap, aBase + off, limbCount);
            const b = readMwnBig(heap, bBase + off, limbCount);
            writeMwnBig(heap, outBase + off, limbCount, a > b ? a : b);
          }
          break;
        }

        case 'MWNMsbProcess': {
          const outSlot = instructions[opPtr + 1];
          const aBase = ptrOf(instructions[opPtr + 2]);
          const sz = (instructions[opPtr + 3] >>> 0) || getSlotSize(outSlot);
          const outBase = ptrOf(outSlot);
          for (let e = 0; e < sz; e++) {
            const off = e * limbCount;
            const a = readMwnBig(heap, aBase + off, limbCount);
            const msb = a === 0n ? 0 : (bitLengthBig(a) - 1);
            writeMwnBig(heap, outBase + off, limbCount, BigInt(msb >>> 0));
          }
          break;
        }

        case 'MWNLsbProcess': {
          const outSlot = instructions[opPtr + 1];
          const aBase = ptrOf(instructions[opPtr + 2]);
          const sz = (instructions[opPtr + 3] >>> 0) || getSlotSize(outSlot);
          const outBase = ptrOf(outSlot);
          for (let e = 0; e < sz; e++) {
            const off = e * limbCount;
            const a = readMwnBig(heap, aBase + off, limbCount);
            const lsb = a === 0n ? 0 : trailingZerosBig(a, totalBits);
            writeMwnBig(heap, outBase + off, limbCount, BigInt(lsb >>> 0));
          }
          break;
        }

        case 'MWNModMultiplyProcess': {
          const outBase = ptrOf(instructions[opPtr + 1]);
          const a = readMwnBig(heap, ptrOf(instructions[opPtr + 2]), limbCount);
          const b = readMwnBig(heap, ptrOf(instructions[opPtr + 3]), limbCount);
          const m = readMwnBig(heap, ptrOf(instructions[opPtr + 4]), limbCount);
          writeMwnBig(heap, outBase, limbCount, m === 0n ? 0n : (((a % m) * (b % m)) % m));
          break;
        }

        case 'MWNModExpProcess': {
          const outBase = ptrOf(instructions[opPtr + 1]);
          const a = readMwnBig(heap, ptrOf(instructions[opPtr + 2]), limbCount);
          const b = readMwnBig(heap, ptrOf(instructions[opPtr + 3]), limbCount);
          const m = readMwnBig(heap, ptrOf(instructions[opPtr + 4]), limbCount);
          writeMwnBig(heap, outBase, limbCount, powModBig(a, b, m));
          break;
        }

        case 'MWNSquareIdentitySProcess': {
          const outSlot = instructions[opPtr + 1];
          const xBase = ptrOf(instructions[opPtr + 2]);
          const sz = (instructions[opPtr + 3] >>> 0) || getSlotSize(outSlot);
          const outBase = ptrOf(outSlot);
          for (let e = 0; e < sz; e++) {
            const off = e * limbCount;
            const x = readMwnBig(heap, xBase + off, limbCount);
            writeMwnBig(heap, outBase + off, limbCount, (x * x) & mask);
          }
          break;
        }

        case 'MWNFPSquareIdentitySProcess': {
          const outSlot = instructions[opPtr + 1];
          const xBase = ptrOf(instructions[opPtr + 2]);
          const sz = (instructions[opPtr + 3] >>> 0) || getSlotSize(outSlot);
          const outBase = ptrOf(outSlot);
          for (let e = 0; e < sz; e++) {
            const off = e * limbCount;
            const x = readMwnBig(heap, xBase + off, limbCount);
            writeMwnBig(heap, outBase + off, limbCount, fpMulTrunc(x, x));
          }
          break;
        }

        case 'MWNFPMultiplyProcess': {
          const outSlot = instructions[opPtr + 1];
          const aBase = ptrOf(instructions[opPtr + 2]);
          const bBase = ptrOf(instructions[opPtr + 3]);
          const sz = getSlotSize(outSlot);
          const outBase = ptrOf(outSlot);
          for (let e = 0; e < sz; e++) {
            const off = e * limbCount;
            const a = readMwnBig(heap, aBase + off, limbCount);
            const b = readMwnBig(heap, bBase + off, limbCount);
            writeMwnBig(heap, outBase + off, limbCount, fpMulTrunc(a, b));
          }
          break;
        }

        case 'MWNFPDivideProcess': {
          const outBase = ptrOf(instructions[opPtr + 1]);
          const aBase = ptrOf(instructions[opPtr + 2]);
          const bBase = ptrOf(instructions[opPtr + 3]);
          const sz = (instructions[opPtr + 4] >>> 0) || 1;
          const szB = (instructions[opPtr + 5] >>> 0) || 1;
          const divBy = szB > 0 ? szB : 1;
          for (let e = 0; e < sz; e++) {
            const a = readMwnBig(heap, aBase + e * limbCount, limbCount);
            const b = readMwnBig(heap, bBase + (e % divBy) * limbCount, limbCount);
            const q = b === 0n ? mask : (((a << fpShift) / b) & mask);
            writeMwnBig(heap, outBase + e * limbCount, limbCount, q);
          }
          break;
        }

        case 'MWNFPFloorProcess': {
          const outSlot = instructions[opPtr + 1];
          const aBase = ptrOf(instructions[opPtr + 2]);
          const sz = getSlotSize(outSlot);
          const outBase = ptrOf(outSlot);
          for (let e = 0; e < sz; e++) {
            const off = e * limbCount;
            const a = readMwnBig(heap, aBase + off, limbCount);
            writeMwnBig(heap, outBase + off, limbCount, ((a >> fpShift) << fpShift) & mask);
          }
          break;
        }

        case 'MWNFPRoundProcess': {
          const outSlot = instructions[opPtr + 1];
          const aBase = ptrOf(instructions[opPtr + 2]);
          const sz = getSlotSize(outSlot);
          const outBase = ptrOf(outSlot);
          const half = fpBits > 0 ? (1n << BigInt(fpBits - 1)) : 0n;
          for (let e = 0; e < sz; e++) {
            const off = e * limbCount;
            const a = readMwnBig(heap, aBase + off, limbCount);
            const sum = (a + half) & mask;
            writeMwnBig(heap, outBase + off, limbCount, ((sum >> fpShift) << fpShift) & mask);
          }
          break;
        }

        case 'MWNFPCeilProcess': {
          const outSlot = instructions[opPtr + 1];
          const aBase = ptrOf(instructions[opPtr + 2]);
          const sz = getSlotSize(outSlot);
          const outBase = ptrOf(outSlot);
          const fracMask = fpBits > 0 ? ((1n << fpShift) - 1n) : 0n;
          const oneFp = 1n << fpShift;
          for (let e = 0; e < sz; e++) {
            const off = e * limbCount;
            const a = readMwnBig(heap, aBase + off, limbCount);
            const floorVal = (a >> fpShift) << fpShift;
            const res = (a & fracMask) !== 0n ? ((floorVal + oneFp) & mask) : (floorVal & mask);
            writeMwnBig(heap, outBase + off, limbCount, res);
          }
          break;
        }

        case 'MWNFPExp2Process': {
          const outBase = ptrOf(instructions[opPtr + 1]);
          const aBase = ptrOf(instructions[opPtr + 2]);
          const a = readMwnBig(heap, aBase, limbCount);
          const integerPart = Number((a >> fpShift) & 0xffffffffn) >>> 0;
          const shift = fpBits + integerPart;
          const powerOf2 = shift < totalBits ? (1n << BigInt(shift)) : 0n;

          let sum = fpBits < totalBits ? (1n << fpShift) : 0n;
          if (exp2LutBig) {
            for (let k = 0; k < fpBits; k++) {
              const bitIdx = BigInt(fpBits - 1 - k);
              if (((a >> bitIdx) & 1n) === 1n) {
                sum = fpMulTrunc(sum, exp2LutBig[k]);
              }
            }
          }
          writeMwnBig(heap, outBase, limbCount, fpMulTrunc(powerOf2, sum));
          break;
        }

        case 'MWNFPLog2Process': {
          const outBase = ptrOf(instructions[opPtr + 1]);
          const aBase = ptrOf(instructions[opPtr + 2]);
          const a = readMwnBig(heap, aBase, limbCount);
          if (a === 0n) {
            writeMwnBig(heap, outBase, limbCount, 0n);
            break;
          }
          const totalMsbPos = bitLengthBig(a) - 1;
          let y = totalMsbPos > fpBits
            ? (a >> BigInt(totalMsbPos - fpBits))
            : ((a << BigInt(fpBits - totalMsbPos)) & mask);
          const twoFp = (fpBits + 1) < totalBits ? (1n << BigInt(fpBits + 1)) : 0n;
          let fracRes = 0n;

          for (let i = 0; i < fpBits; i++) {
            y = fpMulTrunc(y, y);
            if (y >= twoFp) {
              y >>= 1n;
              fracRes |= (1n << BigInt(fpBits - 1 - i));
            }
          }

          let res;
          if (totalMsbPos >= fpBits) {
            const pMwn = (BigInt(totalMsbPos - fpBits) << fpShift) & mask;
            res = (pMwn + fracRes) & mask;
          } else {
            const pMwn = (BigInt(fpBits - totalMsbPos) << fpShift) & mask;
            res = (fracRes - pMwn + modVal) & mask;
          }
          writeMwnBig(heap, outBase, limbCount, res);
          break;
        }

        case 'MWNFPDynamicExpScaleProcess': {
          const outBase = ptrOf(instructions[opPtr + 1]);
          const nVal = readMwnBig(heap, ptrOf(instructions[opPtr + 2]), limbCount);
          const ratio = readMwnBig(heap, ptrOf(instructions[opPtr + 3]), limbCount);
          const offset = readMwnBig(heap, ptrOf(instructions[opPtr + 4]), limbCount);
          const ln2Fp = readMwnBig(heap, ptrOf(instructions[opPtr + 5]), limbCount);

          const scaledN = fpMulTrunc(nVal, ratio);
          const exponentVal = (scaledN + offset) & mask;
          const intPart = Number((exponentVal >> fpShift) & 0xffffffffn) >>> 0;
          const fracMask = fpBits > 0 ? ((1n << fpShift) - 1n) : 0n;
          const fracPart = exponentVal & fracMask;

          const term = fpMulTrunc(fracPart, ln2Fp);
          const oneFp = fpBits < totalBits ? (1n << fpShift) : 0n;
          const approx2f = (oneFp + term) & mask;
          const shift = fpBits + intPart;
          const pow2Fp = shift < totalBits ? (1n << BigInt(shift)) : 0n;
          writeMwnBig(heap, outBase, limbCount, fpMulTrunc(pow2Fp, approx2f));
          break;
        }

        case 'MWNMatMulProcess': {
          const baseOut = ptrOf(instructions[opPtr + 1]);
          const baseA = ptrOf(instructions[opPtr + 2]);
          const baseB = ptrOf(instructions[opPtr + 3]);
          const rowsA = instructions[opPtr + 4] >>> 0;
          const colsA = instructions[opPtr + 5] >>> 0;
          const colsB = instructions[opPtr + 6] >>> 0;

          for (let r = 0; r < rowsA; r++) {
            for (let c = 0; c < colsB; c++) {
              let acc = 0n;
              for (let k = 0; k < colsA; k++) {
                const aVal = readMwnBig(heap, baseA + (r * colsA + k) * limbCount, limbCount);
                const bVal = readMwnBig(heap, baseB + (k * colsB + c) * limbCount, limbCount);
                acc = (acc + fpMulTrunc(aVal, bVal)) & mask;
              }
              writeMwnBig(heap, baseOut + (r * colsB + c) * limbCount, limbCount, acc);
            }
          }
          break;
        }

        case 'MWNMatrixAddScalarProcess': {
          const baseOut = ptrOf(instructions[opPtr + 1]);
          const baseMatrix = ptrOf(instructions[opPtr + 2]);
          const baseScalar = ptrOf(instructions[opPtr + 3]);
          const matrixSize = instructions[opPtr + 4] >>> 0;
          const scalarVal = readMwnBig(heap, baseScalar, limbCount);

          for (let idx = 0; idx < matrixSize; idx++) {
            const off = idx * limbCount;
            const mVal = readMwnBig(heap, baseMatrix + off, limbCount);
            writeMwnBig(heap, baseOut + off, limbCount, (mVal + scalarVal) & mask);
          }
          break;
        }

        case 'MWNTransposeProcess': {
          const baseOut = ptrOf(instructions[opPtr + 1]);
          const baseIn = ptrOf(instructions[opPtr + 2]);
          const rows = instructions[opPtr + 3] >>> 0;
          const cols = instructions[opPtr + 4] >>> 0;
          const total = rows * cols;
          const tmp = new Uint32Array(total * limbCount);
          tmp.set(heap.subarray(baseIn, baseIn + total * limbCount));
          for (let idx = 0; idx < total; idx++) {
            const r = Math.floor(idx / cols);
            const c = idx % cols;
            const outIdx = c * rows + r;
            heap.set(
              tmp.subarray(idx * limbCount, (idx + 1) * limbCount),
              baseOut + outIdx * limbCount
            );
          }
          break;
        }

        case 'MWNGoldenMultiplyProcess': {
          const outSpec = ptrOf(instructions[opPtr + 1]);
          const inA = ptrOf(instructions[opPtr + 2]);
          const inBLucas = ptrOf(instructions[opPtr + 3]);
          const bins = (instructions[opPtr + 4] >>> 0) || maxBins;
          const ordMode = instructions[opPtr + 6] >>> 0;

          const aOrds = [];
          const bOrds = [];
          if (ordMode === 1) {
            const na = Math.min(heap[inA] >>> 0, bins);
            for (let i = 0; i < na; i++) aOrds.push(heap[inA + 1 + i] >>> 0);
            const nb = Math.min(heap[inBLucas] >>> 0, bins);
            for (let i = 0; i < nb; i++) bOrds.push(heap[inBLucas + 1 + i] >>> 0);
          } else {
            for (let w = 0; w < limbCount; w++) {
              let wa = heap[inA + w] >>> 0;
              while (wa !== 0) {
                const b = 31 - Math.clz32(wa & -wa);
                wa = (wa & (wa - 1)) >>> 0;
                aOrds.push(w * 32 + b);
              }
              let wb = heap[inBLucas + w] >>> 0;
              while (wb !== 0) {
                const b = 31 - Math.clz32(wb & -wb);
                wb = (wb & (wb - 1)) >>> 0;
                bOrds.push(w * 32 + b);
              }
            }
          }

          const spec = new Int32Array(bins);
          for (let ai = 0; ai < aOrds.length; ai++) {
            const r = aOrds[ai];
            for (let bi = 0; bi < bOrds.length; bi++) {
              const k = bOrds[bi];
              const sumRk = r + k;
              if (sumRk < bins) spec[sumRk] = (spec[sumRk] + 1) | 0;
              if (r > k) {
                const diffRk = r - k;
                if (diffRk < bins) {
                  spec[diffRk] = (spec[diffRk] + ((k & 1) === 0 ? 1 : -1)) | 0;
                }
              } else if (r < k) {
                const diffKr = k - r;
                if (diffKr < bins) {
                  spec[diffKr] = (spec[diffKr] + ((r & 1) !== 0 ? 1 : -1)) | 0;
                }
              }
            }
          }
          for (let s = 0; s < bins; s++) {
            heap[outSpec + s] = spec[s] >>> 0;
          }
          break;
        }

        case 'GoldenMaterializeProcess': {
          const outMwn = ptrOf(instructions[opPtr + 1]);
          const inSpec = ptrOf(instructions[opPtr + 2]);
          const bins = (instructions[opPtr + 3] >>> 0) || maxBins;
          const inputMode = instructions[opPtr + 4] >>> 0;

          let maxS = 0;
          if (inputMode === 1) {
            const totalB = Math.min(bins, limbCount * 32);
            for (let s = 1; s < totalB; s++) {
              if (((heap[inSpec + (s >>> 5)] >>> (s & 31)) & 1) !== 0) maxS = s;
            }
          } else {
            for (let s = 1; s < bins; s++) {
              if ((heap[inSpec + s] | 0) !== 0) maxS = s;
            }
          }

          let u = 0n;
          let v = 0n;
          for (let s = maxS; s >= 1; s--) {
            let w = 0n;
            if (inputMode === 1) {
              w = BigInt((heap[inSpec + (s >>> 5)] >>> (s & 31)) & 1);
            } else {
              w = BigInt(heap[inSpec + s] | 0);
            }
            const nextU = u + v + w;
            v = u;
            u = nextU;
          }
          writeMwnBig(heap, outMwn, limbCount, ((u % modVal) + modVal) & mask);
          break;
        }

        case 'MWNGoldenDivideProcess': {
          const outMwn = ptrOf(instructions[opPtr + 1]);
          const inA = ptrOf(instructions[opPtr + 2]);
          const inB = ptrOf(instructions[opPtr + 3]);
          const bins = (instructions[opPtr + 4] >>> 0) || maxBins;
          const ordMode = instructions[opPtr + 5] >>> 0;
          const returnRem = instructions[opPtr + 6] >>> 0;

          const aFlag = (ordMode === 0 || ordMode === 2) ? 'mwn' : (ordMode === 1 ? 'sparse' : 'bitpacked');
          const bFlag = (ordMode === 0 || ordMode === 4) ? 'mwn' : (ordMode === 1 ? 'sparse' : 'bitpacked');
          const dividend = materializeOrdinalOperandBig(heap, inA, limbCount, bins, aFlag);
          const divisor = materializeOrdinalOperandBig(heap, inB, limbCount, bins, bFlag);

          let outVal;
          if (divisor === 0n) {
            outVal = returnRem ? dividend : 0n;
          } else {
            outVal = returnRem ? (dividend % divisor) : (dividend / divisor);
          }
          writeMwnBig(heap, outMwn, limbCount, outVal & mask);
          break;
        }

        case 'MWNPisanoModProcess': {
          const outSpec = ptrOf(instructions[opPtr + 1]);
          const inA = ptrOf(instructions[opPtr + 2]);
          const mBase = Math.max(3, instructions[opPtr + 3] >>> 0);
          const mode = instructions[opPtr + 4] >>> 0;
          const bins = Math.max(instructions[opPtr + 5] >>> 0, mBase + 2);
          const pPeriod = (mBase & 1) === 1 ? (4 * mBase) : (2 * mBase);
          const weights = new Int32Array(bins);

          if (mode === 0) {
            const nBig = readMwnBig(heap, inA, limbCount);
            const z = Number(nBig % BigInt(pPeriod)) >>> 0;
            const [rRaw, signPos] = pisanoReflectZ(z, mBase);
            if (rRaw > 0) {
              if (signPos === 1) {
                weights[rRaw] = (weights[rRaw] + 1) | 0;
              } else {
                const r = rRaw === 1 ? 2 : rRaw;
                if (r < mBase) {
                  const diff = mBase - r;
                  const numTerms = diff >>> 1;
                  for (let k = 0; k < numTerms; k++) {
                    weights[mBase - 1 - 2 * k] += 1;
                  }
                  if ((diff & 1) === 1 && r > 1) {
                    weights[r - 1] += 1;
                  }
                }
              }
            }
          } else if (mode === 1) {
            const cnt = heap[inA] >>> 0;
            for (let idx = 0; idx < cnt; idx++) {
              const rootN = heap[inA + 1 + idx] >>> 0;
              const [rRaw, signPos] = pisanoReflectZ(rootN % pPeriod, mBase);
              if (rRaw > 0) {
                if (signPos === 1) weights[rRaw] += 1;
                else {
                  weights[mBase] += 1;
                  weights[rRaw] -= 1;
                }
              }
            }
          } else if (mode === 2) {
            for (let s = 1; s < totalBits; s++) {
              if (((heap[inA + (s >>> 5)] >>> (s & 31)) & 1) === 1) {
                const [rRaw, signPos] = pisanoReflectZ(s % pPeriod, mBase);
                if (rRaw > 0) {
                  if (signPos === 1) weights[rRaw] += 1;
                  else {
                    weights[mBase] += 1;
                    weights[rRaw] -= 1;
                  }
                }
              }
            }
          } else {
            for (let s = 1; s < bins; s++) {
              const rawW = heap[inA + s] | 0;
              if (rawW !== 0) {
                const absW = rawW > 0 ? rawW : -rawW;
                const [rRaw, signPos] = pisanoReflectZ(s % pPeriod, mBase);
                if (rRaw > 0) {
                  const effPos = rawW > 0 ? signPos : (1 - signPos);
                  if (effPos === 1) weights[rRaw] = (weights[rRaw] + absW) | 0;
                  else {
                    weights[mBase] = (weights[mBase] + absW) | 0;
                    weights[rRaw] = (weights[rRaw] - absW) | 0;
                  }
                }
              }
            }
          }

          for (let s = 0; s < bins; s++) {
            heap[outSpec + s] = weights[s] >>> 0;
          }
          break;
        }

        case 'MWNAdicProcess': {
          const outMwn = ptrOf(instructions[opPtr + 1]);
          const inA = ptrOf(instructions[opPtr + 2]);
          const baseVal = BigInt(Math.max(2, instructions[opPtr + 3] >>> 0));
          const numDigits = Math.min(Math.max(1, instructions[opPtr + 4] >>> 0), Math.min(limbCount, 32));
          const mode = instructions[opPtr + 5] >>> 0;
          const bins = Math.max(instructions[opPtr + 7] >>> 0, totalBits);

          const modAdic = baseVal ** BigInt(numDigits);
          let val = 0n;
          if (mode === 0) {
            val = readMwnBig(heap, inA, limbCount) % modAdic;
          } else if (mode === 1) {
            val = materializeOrdinalOperandBig(heap, inA, limbCount, bins, 'sparse') % modAdic;
          } else if (mode === 2) {
            val = materializeOrdinalOperandBig(heap, inA, limbCount, bins, 'bitpacked') % modAdic;
          } else {
            let sum = 0n;
            for (let s = 1; s < bins; s++) {
              const w = heap[inA + s] | 0;
              if (w !== 0) sum += BigInt(w) * fibBigIntAt(s);
            }
            val = ((sum % modAdic) + modAdic) % modAdic;
          }

          let cur = ((val % modAdic) + modAdic) % modAdic;
          for (let l = 0; l < limbCount; l++) {
            if (l < numDigits) {
              heap[outMwn + l] = Number(cur % baseVal) >>> 0;
              cur /= baseVal;
            } else {
              heap[outMwn + l] = 0;
            }
          }
          break;
        }

        case 'SRSZKoggeStoneProcess': {
          const outPos = ptrOf(instructions[opPtr + 1]);
          const outNeg = ptrOf(instructions[opPtr + 2]);
          const posA = ptrOf(instructions[opPtr + 3]);
          const negA = ptrOf(instructions[opPtr + 4]);
          const posB = ptrOf(instructions[opPtr + 5]);
          const negB = ptrOf(instructions[opPtr + 6]);
          const wc = Math.max(1, instructions[opPtr + 7] >>> 0);

          const pA = heap.slice(posA, posA + wc);
          const nA = heap.slice(negA, negA + wc);
          const pB = heap.slice(posB, posB + wc);
          const nB = heap.slice(negB, negB + wc);

          const { pos, neg } = srszAddCarryFree(pA, nA, pB, nB);
          let anyNeg = false;
          for (let k = 0; k < wc; k++) {
            if ((neg[k] >>> 0) !== 0) {
              anyNeg = true;
              break;
            }
          }
          if (!anyNeg) {
            const canon = srszKoggeStoneCanonicalize(pos.subarray(0, wc), null);
            for (let k = 0; k < wc; k++) {
              heap[outPos + k] = (canon[k] || 0) >>> 0;
              heap[outNeg + k] = 0;
            }
          } else {
            for (let k = 0; k < wc; k++) {
              heap[outPos + k] = (pos[k] || 0) >>> 0;
              heap[outNeg + k] = (neg[k] || 0) >>> 0;
            }
          }
          break;
        }

        case 'GoldenGloatProcess': {
          const outRes = ptrOf(instructions[opPtr + 1]);
          const inA = ptrOf(instructions[opPtr + 2]);
          const inB = ptrOf(instructions[opPtr + 3]);
          const elemCount = instructions[opPtr + 4] >>> 0;
          const opCode = instructions[opPtr + 5] >>> 0;
          const packedCfg = instructions[opPtr + 6] >>> 0;
          const cfg = unpackGloatCfg(packedCfg);

          for (let i = 0; i < elemCount; i++) {
            const a = heap[inA + i] >>> 0;
            const b = heap[inB + i] >>> 0;
            let res = a;
            switch (opCode) {
              case GLOAT_GPU_OPCODES.RECIP: res = gloatRecip(a, cfg); break;
              case GLOAT_GPU_OPCODES.NEG: res = gloatNeg(a, cfg); break;
              case GLOAT_GPU_OPCODES.CMP: {
                const c = gloatCmp(a, b, cfg);
                res = Number.isNaN(c) ? 3 : (c < 0 ? 0 : c === 0 ? 1 : 2);
                break;
              }
              case GLOAT_GPU_OPCODES.MUL: res = gloatMul(a, b, cfg); break;
              case GLOAT_GPU_OPCODES.DIV: res = gloatDiv(a, b, cfg); break;
              case GLOAT_GPU_OPCODES.SQRT: res = gloatSqrt(a, cfg); break;
              case GLOAT_GPU_OPCODES.RSQRT: res = gloatRsqrt(a, cfg); break;
              case GLOAT_GPU_OPCODES.ADD: res = gloatAdd(a, b, cfg); break;
              case GLOAT_GPU_OPCODES.SUB: res = gloatSub(a, b, cfg); break;
              case GLOAT_GPU_OPCODES.GLOG: res = gloatGLog(a, cfg); break;
              case GLOAT_GPU_OPCODES.GEXP: res = gloatGExp(a, cfg); break;
              case GLOAT_GPU_OPCODES.ELOG: res = gloatELog(a, cfg); break;
              case GLOAT_GPU_OPCODES.EEXP: res = gloatEExp(a, cfg); break;
              case GLOAT_GPU_OPCODES.HLOG: res = gloatHLog(a, cfg); break;
              case GLOAT_GPU_OPCODES.HEXP: res = gloatHExp(a, cfg); break;
              case GLOAT_GPU_OPCODES.FLOG: res = gloatFLog(a, cfg); break;
              case GLOAT_GPU_OPCODES.FEXP: res = gloatFExp(a, cfg); break;
              case GLOAT_GPU_OPCODES.UGLOAT_SWAR_RECIP: res = ugloatSwarRecipU32(a); break;
              case GLOAT_GPU_OPCODES.UGLOAT_ADD: res = ugloatAdd(a, b, cfg); break;
              case GLOAT_GPU_OPCODES.VIEW2_PRIMES: {
                const p = projectLowBitsAndPrimes(a).primeResidues;
                res = ((p[89] & 0xff) | ((p[233] & 0xff) << 8) | ((p[1597] & 0xfff) << 16)) >>> 0;
                break;
              }
              case GLOAT_GPU_OPCODES.SOFTFP16_RECIP: res = softFP16RecipU32(a); break;
              case GLOAT_GPU_OPCODES.SOFTFP16_MUL: res = softFP16MulU32(a, b); break;
              case GLOAT_GPU_OPCODES.SOFTFP16_RSQRT: res = softFP16RsqrtU32(a); break;
              case GLOAT_GPU_OPCODES.SOFTFP16_ADD: res = softFP16AddU32(a, b); break;
              default: res = a;
            }
            heap[outRes + i] = res >>> 0;
          }
          break;
        }

        case 'GoldenFibonacciEntropyDecodeProcess': {
          const outBase = ptrOf(instructions[opPtr + 1]);
          const streamBase = ptrOf(instructions[opPtr + 2]);
          const offsetsBase = ptrOf(instructions[opPtr + 3]);
          const symCount = instructions[opPtr + 4] >>> 0;
          const maxBitsStream = instructions[opPtr + 5] >>> 0;
          const streamWords = Math.max(1, Math.ceil(maxBitsStream / 32));
          const packedWords = heap.subarray(streamBase, streamBase + streamWords);
          const bitOffsets = heap.subarray(offsetsBase, offsetsBase + symCount);
          const decoded = decodeFibonacciLanesParallel(packedWords, bitOffsets, symCount, {
            signed: false,
            bitLength: maxBitsStream
          });
          for (let i = 0; i < symCount; i++) {
            heap[outBase + i] = decoded[i] >>> 0;
          }
          break;
        }

        default: {
          if (CUSTOM_CPU_HANDLERS.has(procName)) {
            CUSTOM_CPU_HANDLERS.get(procName)({
              heap,
              instructions,
              opPtr,
              ptrOf,
              getSlotSize,
              limbCount,
              fpBits,
              maxBins,
              jobId
            });
          } else {
            throw new Error(`CpuGraphInterpreter: Unsupported CPU opcode for process '${procName}'`);
          }
        }
      }

      pc = pc + 1;
      ticks++;
    }
  }

  return heap;
}
