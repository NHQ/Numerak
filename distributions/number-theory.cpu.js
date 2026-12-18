/**
 * Numerak Distribution: `number-theory/js` (Pure JS-Only Number Theory, Sieves, Semaev & DLP)
 *
 * Exports CPU/JS number-theory, G-Adic Hensel-Dixon, G-Tower DLP, smoothness analyzers,
 * ECC Ops Regression Trainer, Semaev Curve-Smoothing math, and `core-math/js` without WebGPU
 * accelerator classes, `deep_learning/`, or `crypto/`.
 */
export * from './core-math.cpu.js';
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
  pinchBidirectionalGMTMatrix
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
  ClosedLoopGloatController
} from '../math/GoldenHarmonicLogSieve.js';
export {
  GOLDEN_COLD_SPOT_MODULI,
  encodeBigIntResidualGloat,
  encodeBigIntResidualBaseHi,
  normalizePinholeObservation,
  fireMacroColdSpotHoles,
  slimWithGloatOctaves,
  convergeWithBaseHi,
  solveCascadeBranchPinhole
} from '../math/GoldenCascadePinholeHunter.js';
export * from '../math/GAdicHenselDixonSolver.js';
export * from '../math/GoldenSmoothnessAndDiscreteLog.js';
export * from '../math/GoldenGTowerCurveDLP.js';
export * from '../math/GoldenFactorialTowerSmoothnessAnalyzer.js';
export {
  GoldenSteepnessObservatory,
  SECP256K1_PARAMS,
  computeBitScaleSmoothnessProfile,
  detectEisensteinGLV6,
  planMetaScaledECCExecution
} from '../math/GoldenMetaScalingEngine.js';
export {
  discoverCurveGeneratorOrderHasse,
  factorPrimePowersBig,
  isProbablePrimeEC,
  optimizeGoldenECCModel,
  solveAnomalousCurveSmartLift
} from '../math/GoldenAutoScalingECCCracker.js';
export * from '../math/GoldenECCOpsRegressionTrainer.js';
export {
  DEFAULT_PARTITIONED_RADIX_CAPACITY,
  PartitionedRadixMacroIceSheet,
  PartitionedRadixSemaevTable,
  analyzeCurveSmoothnessAndScaleDeficit,
  analyzeUniversalSuperscaleAndIcingHorizon,
  buildUnwrappedPinholeFactorBase,
  canonicalizeMontgomeryPointOrbit,
  canonicalizeUnwrappedPointOrbit,
  compareNarrowVsWideIceSheetHorizon,
  computeOptimalSemaevScaleForBits,
  evalSemaevS3ModP,
  evalSemaevS4ModP,
  oneShotSuperscaleAndIcingLaw,
  oneShotWideIceSheetLaw,
  semaevS3QuadraticCoeffsModP,
  semaevSplitMultiplicity,
  solveSparseSemaevLinearSystemModN,
  tonelliShanksSquareRootModP,
  traceCurveSemaevPinholeCascade
} from '../math/GoldenSemaevCurveSmoothingCracker.js';
export * from '../math/GoldenSecpCurveMorphismAnalyzer.js';
export * from '../math/Golden40DIsoclinicTorusSubgroupRegressor.js';

export const DISTRIBUTION_META = Object.freeze({
  tier: 'number-theory',
  backend: 'js',
  includesDeepLearning: false,
  includesCrypto: false
});
