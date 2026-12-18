/**
 * Numerak Distribution: `number-theory` (Hybrid WebGPU + JS Number Theory, Sieves, Semaev & DLP)
 *
 * Includes `core-math` plus G-Adic Hensel-Dixon Linear Solver, Golden Derivative / Gloat /
 * Harmonic Log Sieves, Cascade Pinhole Hunter, G-Tower Curve DLP, Factorial Tower Smoothness,
 * Meta-Scaling Engine (`SECP256K1_PARAMS`), Auto-Scaling ECC Cracker, ECC Ops Regression Trainer,
 * and Semaev Curve-Smoothing Ice-Sheet Blaster. Zero `deep_learning/`, zero `crypto/`.
 */
export * from './core-math.js';
export {
  FIB_TABLE,
  LUCAS_TABLE,
  GOLDEN_COPRIME_MODULI,
  GOLDEN_PARABOLA_MODULI,
  computeGoldenHoleTemperature,
  solveTrajectoryPinhole,
  projectGMT,
  projectLMT,
  bipartiteDipoleIndices,
  buildGoldenDerivativeMatrix,
  punchBipartiteGoldenMatrixHoles,
  sieveGoldenParabolaHoles,
  factorViaGoldenDerivativeMatrix
} from '../math/GoldenDerivativeHoleSieve.js';
export {
  GLOAT_OCTAVE_BIAS,
  GLOAT_DEFAULT_RUNGS,
  NEG_PHI_TABLE,
  PISANO_REFLECTION_BANK,
  gloatMultiply,
  gloatDivide,
  projectBilateralGMT,
  solveGloatParabolaRoots,
  evaluateBipartiteDipoleProduct,
  pinchBidirectionalGMTMatrix,
  GoldenGloatParabolaSieveWebGPU,
  MWNGoldenParabolaSieveWebGPU
} from '../math/GoldenGloatHoleSieve.js';
export {
  EULER_GAMMA,
  HARMONIC_TABLE,
  harmonicNumber,
  bigIntNatLog,
  baseHiLog,
  baseHiExp,
  encodeBaseHi,
  decodeBaseHi,
  harmonicPrimeGloatWeight,
  isProbablePrimeBig,
  tonelliShanks32,
  evaluateKSMultiplierEnrichment,
  selectOptimalKSMultiplier,
  lnDickmanRho,
  GoldenHarmonicScalingMemory,
  optimizeHarmonicSieveModel,
  selectHarmonicSieveParams,
  buildHarmonicFactorBase,
  SelfInitializingGTower,
  ClosedLoopGloatController,
  GoldenHarmonicLogSieveWebGPU
} from '../math/GoldenHarmonicLogSieve.js';
export {
  GOLDEN_COLD_SPOT_MODULI,
  encodeBigIntResidualGloat,
  encodeBigIntResidualBaseHi,
  normalizePinholeObservation,
  fireMacroColdSpotHoles,
  slimWithGloatOctaves,
  convergeWithBaseHi,
  solveCascadeBranchPinhole,
  GoldenCascadePinholeWebGPU
} from '../math/GoldenCascadePinholeHunter.js';
export * from '../math/GAdicHenselDixonSolver.js';
export * from '../math/GoldenSmoothnessAndDiscreteLog.js';
export * from '../math/GoldenGTowerCurveDLP.js';
export * from '../math/GoldenFactorialTowerSmoothnessAnalyzer.js';
export * from '../math/GoldenMetaScalingEngine.js';
export * from '../math/GoldenAutoScalingECCCracker.js';
export * from '../math/GoldenECCOpsRegressionTrainer.js';
export * from '../math/GoldenSemaevCurveSmoothingCracker.js';
export * from '../math/GoldenSecpCurveMorphismAnalyzer.js';
export * from '../math/Golden40DIsoclinicTorusSubgroupRegressor.js';

export const DISTRIBUTION_META = Object.freeze({
  tier: 'number-theory',
  backend: 'hybrid',
  includesDeepLearning: false,
  includesCrypto: false
});
