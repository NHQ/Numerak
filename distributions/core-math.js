/**
 * Numerak Distribution: `core-math` (Hybrid WebGPU + Deterministic JS Fallback)
 *
 * Pure Golden/MWN/Fixed-Point/Gloat/Dorf/Calculus/SRSZ/Golay Mathematics & Codecs.
 * Strictly zero `deep_learning/` neural network modules and zero `crypto/` modules.
 */
import { NumerakMathAPI, IntTensor, FPTensor, GloatTensor } from '../math_api.js';
import { getOrInitRuntime, initWebGPU, createJsRuntime, runtime } from '../runtime_init.js';

export const DISTRIBUTION_META = Object.freeze({
  tier: 'core-math',
  backend: 'hybrid',
  includesDeepLearning: false,
  includesCrypto: false
});

export async function createCoreMathAPI({ allowCpuFallback = true, mode = 'auto' } = {}) {
  const rt = mode === 'js'
    ? createJsRuntime()
    : await getOrInitRuntime(null, { allowCpuFallback });
  return new NumerakMathAPI(rt);
}

export {
  NumerakMathAPI,
  IntTensor,
  FPTensor,
  GloatTensor,
  getOrInitRuntime,
  initWebGPU,
  createJsRuntime,
  runtime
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
