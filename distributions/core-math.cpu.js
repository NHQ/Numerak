/**
 * Numerak Distribution: `core-math/js` (Pure JS-Only / CPU Execution)
 *
 * Executes all MWN, Fixed-Point, Matrix, Golden/Lucas, SRSZ, Gloat, Dorf, and Calculus
 * computations deterministically in JavaScript via `CpuGraphInterpreter` with zero WebGPU
 * shader compilation, zero WGSL bundle payload, zero `deep_learning/`, and zero `crypto/`.
 */
import { NumerakMathAPI, IntTensor, FPTensor, GloatTensor } from '../math_api.js';
import { createJsRuntime } from '../runtime_init.js';

export const DISTRIBUTION_META = Object.freeze({
  tier: 'core-math',
  backend: 'js',
  includesDeepLearning: false,
  includesCrypto: false
});

export const jsRuntime = createJsRuntime();

export function createCoreMathJsAPI(overrides = {}) {
  return new NumerakMathAPI(createJsRuntime(overrides));
}

export {
  NumerakMathAPI,
  IntTensor,
  FPTensor,
  GloatTensor,
  createJsRuntime
};
export {
  TensorRef,
  NumerakGraph,
  Numerak,
  MWNFPSquareIdentitySProcess
} from '../engine/NumerakCore.js';
export { NumerakEngineV2 } from '../engine_v2.js';
export { GraphCompiler, VM_OPCODES } from '../engine/GraphCompiler.js';
export {
  executeInstructionsOnCpuHeap,
  writeInputsToCpuHeap,
  registerCpuProcessHandler,
  readMwnBig,
  writeMwnBig
} from '../engine/CpuGraphInterpreter.js';
export { default as AstrolargeFixedPointAdapter, deriveGoldenDiscriminant } from '../afp.js';
export { GoldenDorf } from '../engine/GoldenDorf.js';
export { GoldenObject } from '../engine/GoldenObject.js';
export { CalculusParser, GoldenAST } from '../engine/CalculusParser.js';
export * from '../codec/GoldenGolay24.js';
export * from '../codec/GoldenLogBridge.js';
export * from '../codec/GoldenGloat.js';
export * from '../codec/SoftIEEEFloat.js';
export * from '../codec/GoldenFibonacciEntropy.js';
export * from '../engine/processes/SRSZKoggeStoneProcess.js';
export * from '../engine/processes/GoldenGloatProcess.js';
export * from '../engine/processes/GoldenFibonacciEntropyDecodeProcess.js';
export * from '../engine/LucasDyadicTowerAndSRM.js';
export * from '../engine/GoldenCoreRns7.js';
