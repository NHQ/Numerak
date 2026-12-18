// Numerak/numerak.js
/**
 * High-level Builder API for Numerak Engine V2
 */
import { NumerakEngineV2 } from './engine_v2.js';
import { processRegistry } from './engine/ProcessRegistry.js';
import { getOrInitRuntime, runtime as defaultRuntime } from './runtime_init.js';
export { NumerakMathAPI, GloatTensor } from './math_api.js';
export { getOrInitRuntime, initWebGPU, runtime } from './runtime_init.js';
export {
    FIB_I32,
    GoldenIntRNG,
    goldenSigmoidFraction,
    goldenSigmoidSample,
    GoldenBoltzmann
} from './deep_learning/GoldenBoltzmann.js';
export {
    fwhtInt32,
    fwhtFibonacciInt32,
    encodeHadamardSignature,
    encodeFibonacciHadamardWaveform,
    decodeHadamardSignature,
    packHadamardVisible,
    inferUnifiedHadamard,
    buildMultiScaleReceptiveFields,
    inferMultiReceptiveHadamard
} from './deep_learning/GoldenHadamard.js';
export {
    GOLDEN_KAN_KNOTS_X,
    GOLDEN_KAN_KNOTS_Y,
    OCTAVE_KAN_SPLINES_Y,
    evalGoldenKanSpline,
    goldenWindowSoftmax,
    peelZeckendorfKanStack,
    GoldenKanCurve
} from './deep_learning/GoldenKAN.js';
export {
    GOLAY_CODE_LENGTH,
    GOLAY_MESSAGE_BITS,
    encodeGolay24Word,
    computeGolay24Syndrome,
    createGolayClassCodebook,
    settleSensoryPixels,
    trainHadamardEccSpecialist,
    inferHadamardEccBrain,
    trainResidualHadamardEccSpecialist,
    inferResidual2Brain
} from './deep_learning/GoldenECC.js';
export {
    TORUS_COS_28,
    TORUS_SIN_28,
    SELF_ATTENTION_ACTIVATIONS,
    computeWeightlessSelfAttention,
    trainCurvatureHadamardEccSpecialist,
    inferCurvatureHadamardEccBrain
} from './deep_learning/GoldenSelfAttention.js';
export {
    FIB_BIG,
    F_C,
    F_B,
    F_A,
    packStateWord,
    extractFixed,
    extractSampled,
    extractRay,
    cellCollisionEnergy,
    addFixedWord,
    removeFixedWord,
    evaluateBoardStateWords,
    induceBlindExclusionGraph,
    extractCliquesOfSize,
    boardRayKey,
    induceForbiddenRelations,
    compileProjectionOperator,
    solveGoldenStateWordCSP,
    solveMazeGoldenCooling,
    evalLogicTruthBit,
    evaluateLogicLoopTrace,
    getBadDemoPathway,
    synthesizeLogicLoopModel
} from './deep_learning/GoldenCSP.js';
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
} from './math/GoldenDerivativeHoleSieve.js';
export {
    GLOAT_OCTAVE_BIAS,
    GLOAT_DEFAULT_RUNGS,
    NEG_PHI_TABLE,
    PISANO_REFLECTION_BANK,
    encodeGloat,
    decodeGloat,
    gloatMultiply,
    gloatDivide,
    projectBilateralGMT,
    solveGloatParabolaRoots,
    evaluateBipartiteDipoleProduct,
    pinchBidirectionalGMTMatrix,
    GoldenGloatParabolaSieveWebGPU,
    MWNGoldenParabolaSieveWebGPU
} from './math/GoldenGloatHoleSieve.js';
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
} from './math/GoldenHarmonicLogSieve.js';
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
} from './math/GoldenCascadePinholeHunter.js';
export {
    EllipticCurveBidirectionalGTower,
    GoldenTowerScalar,
    IteratedPisanoTower,
    buildZPhiAlgebraicFactorBase,
    computePisanoPeriod,
    decodeZeckendorfBitmask,
    encodeZeckendorfBitmask,
    factorProjectiveZPhiElement,
    fibBigAt,
    fibPairMod,
    mulFpPhi,
    normalizeZeckendorfCarryXor,
    powFpPhi,
    sameProjectiveGoldenPoint,
    solveGAdicOrderBlindDLP,
    solveLucasTorusGAdicDLP,
    zeckendorfCarryXorAdd
} from './math/GoldenGTowerCurveDLP.js';
export {
    analyzeEllipticCurveFactorialTowerSmoothness,
    analyzeGTowerSmoothnessVsWallSteepness,
    computeFactorialBaseHiSweetSpot,
    computeNumeralBaseElasticity,
    cyclicFactorialDecode,
    cyclicFactorialEncode,
    polygammaFactorialCascade,
    regressSweetSpotFromEmpiricalRungs,
    solveSuperRatioForTargetSteepness
} from './math/GoldenFactorialTowerSmoothnessAnalyzer.js';
export {
    GoldenSteepnessObservatory,
    SECP256K1_PARAMS,
    computeBitScaleSmoothnessProfile,
    detectEisensteinGLV6,
    generateScaledMWNMontgomeryECCWGSL,
    planMetaScaledECCExecution
} from './math/GoldenMetaScalingEngine.js';
export {
    GoldenAutoScalingECCCrackerWebGPU,
    discoverCurveGeneratorOrderHasse,
    factorPrimePowersBig,
    isProbablePrimeEC,
    optimizeGoldenECCModel,
    solveAnomalousCurveSmartLift
} from './math/GoldenAutoScalingECCCracker.js';
export {
    GoldenECCOpsRegressionTrainer,
    buildTrainingKeyCohort,
    buildZeroShotSnapFeatures,
    classifyGeneralizableVsInSituComponents,
    decodeSmoothQuantizedPolicy,
    diagnoseOpsGapAtBitScale,
    fitSmoothQuadraticOpsSurrogate,
    fitZeroShotSnapMetaLaw,
    snapToMinimalOpsPolicy
} from './math/GoldenECCOpsRegressionTrainer.js';
export {
    DEFAULT_PARTITIONED_RADIX_CAPACITY,
    GoldenSemaevCurveSmoothingCrackerWebGPU,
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
} from './math/GoldenSemaevCurveSmoothingCracker.js';
export {
    GOLDEN_SECP_FUNDAMENTAL_POINT_QPHI,
    analyzeGoldenManifoldToriSmoothingProfile,
    analyzeSecpGoldenFieldLiftAndGTower,
    analyzeSecpIntegerStepTundra,
    analyzeSecpToGoldenConicMorphism,
    computeSecpWeierstrassRealPeriodAGM,
    computeZeroHintSecpGoldenHorizon,
    embedSecpPointOnGoldenLucas2Torus,
    invertGoldenLucas2TorusToSecpPoint,
    makeCanonicalSecpTwinPrimeOrderCurve,
    mapModularSecpPointToGoldenManifoldTorus,
    mapRealSecpPointToGoldenCliffordTorus,
    mapSecpPointToGoldenConic
} from './math/GoldenSecpCurveMorphismAnalyzer.js';
export {
    crackSecpViaAlgebraicGoldenTorusSubgroup,
    detectAlgebraicSubgroupTorusDimension,
    eval40DIsoclinicTorusBasis,
    findGoldenFieldCubeRootOfUnity,
    makeAlgebraicSubgroupSecpCurve,
    mapSecpSubgroupPointViaGoldenTatePairing,
    optimizeHurwitzIsoclinicBasinUniformity,
    run40DIsoclinicTorusHomomorphismExperiment,
    train40DIsoclinicTorusCharacterWarp
} from './math/Golden40DIsoclinicTorusSubgroupRegressor.js';
import { MWNAddProcess } from './engine/processes/MWNAddProcess.js';
import { MWNMultiplyProcess } from './engine/processes/MWNMultiplyProcess.js';
import { MWNFPRoundProcess } from './engine/processes/MWNFPRoundProcess.js';
import { MWNFPFloorProcess } from './engine/processes/MWNFPFloorProcess.js';
import { MWNFPCeilProcess } from './engine/processes/MWNFPCeilProcess.js';
import { MWNExpProcess } from './engine/processes/MWNExpProcess.js';
import { MWNFPMultiplyProcess } from './engine/processes/MWNFPMultiplyProcess.js';
import { MWNFPDivideProcess } from './engine/processes/MWNFPDivideProcess.js';
import { MWNFPExp2Process } from './engine/processes/MWNFPExp2Process.js';
import { MWNFPLog2Process } from './engine/processes/MWNFPLog2Process.js';
import { MWNMinProcess } from './engine/processes/MWNMinProcess.js';
import { MWNMaxProcess } from './engine/processes/MWNMaxProcess.js';
import { MWNMsbProcess } from './engine/processes/MWNMsbProcess.js';
import { MWNLsbProcess } from './engine/processes/MWNLsbProcess.js';
import { MWNModMultiplyProcess } from './engine/processes/MWNModMultiplyProcess.js';
import { MWNModExpProcess } from './engine/processes/MWNModExpProcess.js';
import { MWNFPDynamicExpScaleProcess } from './engine/processes/MWNFPDynamicExpScaleProcess.js';
import { MWNMatMulProcess } from './engine/processes/MWNMatMulProcess.js';
import { MWNSquareIdentitySProcess } from './engine/processes/MWNSquareIdentitySProcess.js';
import { MWNMatrixAddScalarProcess } from './engine/processes/MWNMatrixAddScalarProcess.js';
import { MWNSubtractProcess } from './engine/processes/MWNSubtractProcess.js';
import { MWNTransposeProcess } from './engine/processes/MWNTransposeProcess.js';
import { PbaMatMulProcess } from './engine/processes/PbaMatMulProcess.js';
import { PbaReLUProcess } from './engine/processes/PbaReLUProcess.js';
import { PbaAlgebraicSoftmaxProcess } from './engine/processes/PbaAlgebraicSoftmaxProcess.js';
import { PbaZeckendorfDivProcess } from './engine/processes/PbaZeckendorfDivProcess.js';
import { PbaZeckendorfLookaheadProcess } from './engine/processes/PbaZeckendorfLookaheadProcess.js';
import { GoldenDirtyToMWNProcess } from './engine/processes/GoldenDirtyToMWNProcess.js';
import { Base2DirtyToMWNProcess } from './engine/processes/Base2DirtyToMWNProcess.js';
import { DirtyPbaLog2Process } from './engine/processes/DirtyPbaLog2Process.js';
import { PbaAddProcess } from './engine/processes/PbaAddProcess.js';
import { PbaMultiplyProcess } from './engine/processes/PbaMultiplyProcess.js';
import { LucasMultiplyPipelineProcess } from './engine/processes/LucasMultiplyPipelineProcess.js';
import { LucasDividePipelineProcess } from './engine/processes/LucasDividePipelineProcess.js';
import { GoldenMatrixTransformProcess } from './engine/processes/GoldenMatrixTransformProcess.js';
import { LucasMatrixTransformProcess } from './engine/processes/LucasMatrixTransformProcess.js';
import { BandedLucasMultiplyProcess } from './engine/processes/BandedLucasMultiplyProcess.js';
import { MWNGoldenMultiplyProcess } from './engine/processes/MWNGoldenMultiplyProcess.js';
import { GoldenMaterializeProcess } from './engine/processes/GoldenMaterializeProcess.js';
import { MWNGoldenDivideProcess } from './engine/processes/MWNGoldenDivideProcess.js';
import { MWNDivideProcess } from './engine/processes/MWNDivideProcess.js';
import { MWNAdicProcess } from './engine/processes/MWNAdicProcess.js';
import { MWNPisanoModProcess } from './engine/processes/MWNPisanoModProcess.js';
import { GoldenFibonacciEntropyDecodeProcess } from './engine/processes/GoldenFibonacciEntropyDecodeProcess.js';
import { SRSZKoggeStoneProcess } from './engine/processes/SRSZKoggeStoneProcess.js';
import { GoldenGloatProcess, packGloatGpuConfig, GLOAT_GPU_OPCODES } from './engine/processes/GoldenGloatProcess.js';
import { BoltzmannKanEccProcess } from './deep_learning/GoldenLossyEnergyBottleneck.js';
import AstrolargeFixedPointAdapter, { deriveGoldenDiscriminant } from './afp.js';
export * from './codec/GoldenLogBridge.js';
export * from './codec/GoldenGloat.js';
export * from './codec/SoftIEEEFloat.js';
export * from './codec/GoldenRecursiveASTCodec.js';
export * from './codec/GoldenFibonacciEntropy.js';
export * from './codec/GoldenSpatiotemporalStreamCodec.js';
export * from './codec/GoldenGaussianSplatRenderer.js';
export * from './deep_learning/GoldenLossyEnergyBottleneck.js';
export * from './deep_learning/GoldenPisanoTransformerSSM.js';
export * from './deep_learning/GoldenCausalTransformerWebGPU.js';
export * from './deep_learning/GoldenManifoldBellTrainer.js';
export {
    DEFAULT_BIDIR_TF_CONFIG,
    GOLDEN_BIDIR_TF_CHECKPOINT_FORMAT,
    GoldenBidirectionalTransformerWebGPU,
    GoldenBidirectionalTransformerCPUInference,
    buildGrid2DRelativeIndex,
    resolveRelativeIndexMatrix,
    packBidirDataset
} from './deep_learning/GoldenBidirectionalTransformerWebGPU.js';
export {
    GoBoardFeaturesWebGPU,
    GO_GPU_BOARD_WORDS,
    GO_GPU_META_STRIDE
} from './deep_learning/GoBoardFeaturesWebGPU.js';
export {
    QCSP_MAX_BOARD_N,
    QCSP_MAX_CELLS,
    QCSP_SHAPE_TABLE_SIZE,
    GOLDEN_QCSP_CHECKPOINT_FORMAT,
    DEFAULT_TILED_QCSP_CONFIG,
    DEFAULT_TILED_QCSP9_CONFIG,
    computeQcspChecksum,
    encodeQcspShapeTableSparse,
    decodeQcspShapeTableFromCheckpoint,
    buildQcspCheckpoint,
    generateGoldenAngleEndgames,
    encode3x3Pattern16,
    imprintGoldenAngleShapeTable,
    trainQcspShapeTableFromGames,
    GoTiledQCSPCPUInference,
    GoTiledQCSPWebGPU
} from './deep_learning/GoTiledQCSPWebGPU.js';
export {
    GLOG_Q12_TWO,
    GLOG_Q12_256,
    GLOG_Q12_4096,
    GLOG_Q12_GAMMA_PHI,
    GLOG_Q12_STIRLING_PHI,
    WGSL_MWN_GLOG_ARITH,
    glogQ12JS,
    gexpQ12JS,
    glogDivI32PreJS,
    glogDivShlI32PreJS,
    glogDivI32JS,
    goldenExpPhi256GlogJS,
    goldenExpPhi256PrepJS,
    goldenExpPhi256FastJS,
    elogQ12JS,
    eexpQ12JS,
    hlogQ12JS,
    hexpQ12JS,
    flogQ12JS,
    fexpQ12JS,
    factLogQ12JS
} from './engine/wgsl_libs/mwn_glog_arith.js';
export {
    GoldenDLHypervisor,
    makeStandardOptimAxes,
    makeMultiTaskLossAxes,
    makeSearchPolicyAxes
} from './deep_learning/GoldenDLHypervisor.js';
export {
    GOLDEN_QCSP_SOLVER_FORMAT,
    QCSP_GEN_MAX_AXES,
    QCSP_GEN_MAX_CHANNELS,
    QCSP_GEN_NUM_REGIMES,
    QCSP_GEN_NUM_ACTIONS,
    QCSP_GEN_HASH_SIZE,
    QCSP_GEN_TABLE_WORDS,
    QCSP_ACTION_STAY,
    QCSP_ACTION_LOCAL_STEP,
    QCSP_ACTION_LOCAL_MULTI,
    QCSP_ACTION_CONTINUE_VEL,
    QCSP_ACTION_REVERSE_DIR,
    QCSP_ACTION_DRAMATIC_JUMP,
    QCSP_ACTION_ELITE_BRANCH,
    QCSP_ACTION_SWITCH_NET,
    QCSP_ACTION_NAMES,
    DEFAULT_QCSP_SOLVER_CONFIG,
    encodePairKey24,
    encodeSeqKey24,
    encodeTrajectoryRegime6,
    flipAdversarialRegime6,
    lookupGeneralHashBiasJS,
    upsertGeneralHashEntryJS,
    encodeGeneralHashSparse,
    decodeGeneralHashSparse,
    computeGeneralQcspChecksum,
    GoldenQCSPSolverCPU,
    GoldenQCSPSolverWebGPU,
    GoldenQCSPHypervisor
} from './deep_learning/GoldenQCSPSolver.js';
export {
    IDEAL_FORM_GRID_SIZE,
    IDEAL_FORM_TOKENS,
    IDEAL_FORM_GRID_SIZE_7,
    IDEAL_FORM_TOKENS_7,
    MNIST_CLASS_NAMES,
    FASHION_CLASS_NAMES,
    buildGrid14Topology,
    buildGrid7Topology,
    downsample28To14Signed,
    downsample28To7Signed,
    downsampleForm14To7,
    encodeImage28ToGrid14Sample,
    encodeImage28ToGrid7Sample,
    encodeImage28WithBottleneck14,
    encodeImage28WithBottleneck7,
    makeIdealFormVisionCSPAxes,
    buildHandGeneratedDigitForms14,
    discoverInitialIdealForms14,
    refineIdealFormsEM,
    measureIdealFormSeparation,
    classifyByIdealFormDistance,
    evaluateIdealFormRestoration,
    renderCanvas14Lines,
    renderFormTriptychASCII
} from './deep_learning/GoldenIdealFormVision.js';
export * from './engine/processes/GoldenFibonacciEntropyDecodeProcess.js';
export * from './engine/processes/SRSZKoggeStoneProcess.js';
export * from './engine/processes/GoldenGloatProcess.js';
export * from './engine/LucasDyadicTowerAndSRM.js';
export * from './engine/GoldenSubductiveDiffusionAndPlanner.js';
export * from './crypto/GoldenRingLWEAndCommitments.js';
export * from './crypto/GoldenIntegerLadderKEM.js';
export * from './crypto/GoldenTransportChannel.js';
export * from './crypto/GoldenHomomorphicArithmetic.js';
export * from './crypto/GoldenCryptoWorkerPool.js';
export * from './crypto/GoldenFHEPipeline.js';
export * from './math/GAdicHenselDixonSolver.js';
export * from './math/GoldenSmoothnessAndDiscreteLog.js';
export * from './math/GoldenGTowerCurveDLP.js';
export * from './math/GoldenFactorialTowerSmoothnessAnalyzer.js';
export * from './math/GoldenMetaScalingEngine.js';
export * from './math/GoldenAutoScalingECCCracker.js';

processRegistry.register('PbaZeckendorfLookaheadProcess', PbaZeckendorfLookaheadProcess);
processRegistry.register('lucas_multiply_pipeline', LucasMultiplyPipelineProcess);
processRegistry.register('LucasMultiplyPipelineProcess', LucasMultiplyPipelineProcess);
processRegistry.register('lucas_divide_pipeline', LucasDividePipelineProcess);
processRegistry.register('LucasDividePipelineProcess', LucasDividePipelineProcess);
processRegistry.register('golden_matrix_transform', GoldenMatrixTransformProcess);
processRegistry.register('GoldenMatrixTransformProcess', GoldenMatrixTransformProcess);
processRegistry.register('lucas_matrix_transform', LucasMatrixTransformProcess);
processRegistry.register('LucasMatrixTransformProcess', LucasMatrixTransformProcess);
processRegistry.register('banded_lucas_multiply', BandedLucasMultiplyProcess);
processRegistry.register('BandedLucasMultiplyProcess', BandedLucasMultiplyProcess);
processRegistry.register('mwn_golden_multiply', MWNGoldenMultiplyProcess);
processRegistry.register('MWNGoldenMultiplyProcess', MWNGoldenMultiplyProcess);
processRegistry.register('golden_materialize', GoldenMaterializeProcess);
processRegistry.register('GoldenMaterializeProcess', GoldenMaterializeProcess);
processRegistry.register('mwn_golden_divide', MWNGoldenDivideProcess);
processRegistry.register('MWNGoldenDivideProcess', MWNGoldenDivideProcess);
processRegistry.register('MWNDivideProcess', MWNDivideProcess);
processRegistry.register('mwn_adic', MWNAdicProcess);
processRegistry.register('MWNAdicProcess', MWNAdicProcess);
processRegistry.register('mwn_pisano_mod', MWNPisanoModProcess);
processRegistry.register('MWNPisanoModProcess', MWNPisanoModProcess);

// Pre-register standard libraries
processRegistry.register('MWNAddProcess', MWNAddProcess);
processRegistry.register('MWNMultiplyProcess', MWNMultiplyProcess);
processRegistry.register('MWNFPRoundProcess', MWNFPRoundProcess);
processRegistry.register('MWNFPFloorProcess', MWNFPFloorProcess);
processRegistry.register('MWNFPCeilProcess', MWNFPCeilProcess);
// processRegistry.register('MWNExpProcess', MWNExpProcess);
processRegistry.register('MWNFPMultiplyProcess', MWNFPMultiplyProcess);
processRegistry.register('MWNFPDivideProcess', MWNFPDivideProcess);
processRegistry.register('MWNFPExp2Process', MWNFPExp2Process);
processRegistry.register('MWNFPLog2Process', MWNFPLog2Process);
// processRegistry.register('MWNModMultiplyProcess', MWNModMultiplyProcess);
// processRegistry.register('MWNModExpProcess', MWNModExpProcess);
// processRegistry.register('MWNFPDynamicExpScaleProcess', MWNFPDynamicExpScaleProcess);
processRegistry.register('MWNMatMulProcess', MWNMatMulProcess);
processRegistry.register('MWNSquareIdentitySProcess', MWNSquareIdentitySProcess);
processRegistry.register('PbaMatMulProcess', PbaMatMulProcess);
processRegistry.register('PbaReLUProcess', PbaReLUProcess);
processRegistry.register('PbaAlgebraicSoftmaxProcess', PbaAlgebraicSoftmaxProcess);
processRegistry.register('PbaZeckendorfDivProcess', PbaZeckendorfDivProcess);

class MWNFPSquareIdentitySProcess extends MWNSquareIdentitySProcess {
    constructor() {
        super({ isFP: true });
    }
}
processRegistry.register('MWNFPSquareIdentitySProcess', MWNFPSquareIdentitySProcess);
processRegistry.register('MWNMatrixAddScalarProcess', MWNMatrixAddScalarProcess);
processRegistry.register('MWNSubtractProcess', MWNSubtractProcess);
processRegistry.register('MWNTransposeProcess', MWNTransposeProcess);
processRegistry.register('MWNMinProcess', MWNMinProcess);
processRegistry.register('MWNMaxProcess', MWNMaxProcess);
processRegistry.register('MWNMsbProcess', MWNMsbProcess);
processRegistry.register('MWNLsbProcess', MWNLsbProcess);
processRegistry.register('GoldenDirtyToMWNProcess', GoldenDirtyToMWNProcess);
processRegistry.register('Base2DirtyToMWNProcess', Base2DirtyToMWNProcess);
processRegistry.register('DirtyPbaLog2Process', DirtyPbaLog2Process);
processRegistry.register('PbaAddProcess', PbaAddProcess);
processRegistry.register('PbaMultiplyProcess', PbaMultiplyProcess);
processRegistry.register('GoldenFibonacciEntropyDecodeProcess', GoldenFibonacciEntropyDecodeProcess);
processRegistry.register('golden_fibonacci_entropy_decode', GoldenFibonacciEntropyDecodeProcess);
processRegistry.register('BoltzmannKanEccProcess', BoltzmannKanEccProcess);
processRegistry.register('mwn_boltzmann_kan_ecc', BoltzmannKanEccProcess);
processRegistry.register('SRSZKoggeStoneProcess', SRSZKoggeStoneProcess);
processRegistry.register('mwn_srsz_kogge_stone', SRSZKoggeStoneProcess);
processRegistry.register('GoldenGloatProcess', GoldenGloatProcess);
processRegistry.register('mwn_golden_gloat', GoldenGloatProcess);

export class TensorRef {
    constructor(id) {
        this.id = id;
    }
}

function _bitLenAbsBig(v) {
    const mag = v < 0n ? -v : v;
    return mag === 0n ? 1 : mag.toString(2).length;
}

function _numberToFixedBigInt(valObj, fpBits) {
    if (!Number.isFinite(valObj) || valObj === 0) return 0n;
    const intFloor = Math.floor(valObj);
    const intPart = BigInt(intFloor);
    let fracPart = valObj - intFloor; // strictly in [0, 1)
    let fracBitsVal = 0n;
    for (let i = 0; i < fpBits; i++) {
        fracPart *= 2;
        fracBitsVal <<= 1n;
        if (fracPart >= 1) {
            fracBitsVal |= 1n;
            fracPart -= 1;
        }
    }
    return (intPart << BigInt(fpBits)) + fracBitsVal;
}

function _approxBigToFloat(vBig, shiftRightBits = 0) {
    if (vBig === 0n) return 0.0;
    const sign = vBig < 0n ? -1.0 : 1.0;
    const mag = vBig < 0n ? -vBig : vBig;
    const bits = mag.toString(2).length;
    const drop = Math.max(0, bits - 52);
    const mant = Number(mag >> BigInt(drop));
    return sign * mant * Math.pow(2, drop - shiftRightBits);
}

export class NumerakGraph {
    constructor(options = { limbCount: 8, fpBits: 128 }) {
        this.nodes = [];
        this.nodeCounter = 0;
        this.constants = {};
        this.constantMeta = {};
        this.options = { limbCount: 8, fpBits: 128, ...options };
        this.limbs_per_mwn = this.options.limbCount;
        this._onPrecisionRescaled = null;
    }

    _generateNodeId(prefix) {
        return `${prefix}_${this.nodeCounter++}`;
    }

    _pushNode(node) {
        this.nodes.push(node);
        if (this.options.autoScalePrecision !== false) {
            this.autoScaleForExecution();
        }
        return node;
    }

    addNode(process, inputs, params = {}) {
        const nodeId = this._generateNodeId(process);
        const resolvedInputs = inputs.map(i => this._resolveId(i));
        this._pushNode({ id: nodeId, process, inputs: resolvedInputs, outputs: `${nodeId}_out`, params });
        return new TensorRef(`${nodeId}_out`);
    }

    _resolveId(tensor, meta = null) {
        if (tensor instanceof TensorRef) {
            if (meta && !this.constantMeta[tensor.id]) {
                this.constantMeta[tensor.id] = meta;
            }
            return tensor.id;
        }
        if (typeof tensor === 'string') return tensor;
        
        // Handle raw Numbers or BigInts as constants
        if (typeof tensor === 'number' || typeof tensor === 'bigint') {
            const id = `const_${this.nodeCounter++}`;
            this.constants[id] = BigInt(tensor);
            this.constantMeta[id] = meta || { kind: 'int' };
            if (this.options.autoScalePrecision !== false) {
                this.autoScaleForExecution();
            }
            return id;
        }
        
        // Handle contiguous arrays of BigInts as a single constant tensor
        if (Array.isArray(tensor)) {
            const id = `const_tensor_${this.nodeCounter++}`;
            this.constants[id] = tensor.map(t => BigInt(t));
            this.constantMeta[id] = meta || { kind: 'int' };
            if (this.options.autoScalePrecision !== false) {
                this.autoScaleForExecution();
            }
            return id;
        }
        throw new Error(`Invalid tensor input: ${typeof tensor}. Expected TensorRef, String, Number, or BigInt.`);
    }

    registerConstant(value, meta = null) {
        return new TensorRef(this._resolveId(value, meta));
    }

    _recomputeSingleConstant(oldVal, meta, newFpBits, defaultAdapter) {
        if (!meta || meta.kind === 'int') {
            return oldVal;
        }
        if (meta.kind === 'fp_int') {
            if (Array.isArray(meta.intVals)) {
                return meta.intVals.map(v => BigInt(v) << BigInt(newFpBits));
            }
            return BigInt(meta.intVal ?? 0n) << BigInt(newFpBits);
        }
        if (meta.kind === 'golden') {
            let adp = defaultAdapter;
            const gL = meta.gLarge ?? null;
            const gS = meta.gSmall ?? null;
            const gC = meta.gC ?? null;
            if (
                gL !== (this.options.goldenArgs?.gLarge ?? null) ||
                gS !== (this.options.goldenArgs?.gSmall ?? null) ||
                gC !== (this.options.goldenArgs?.gC ?? null)
            ) {
                adp = new AstrolargeFixedPointAdapter({ precision: newFpBits });
                adp.setGoldenContext(gL, gS, gC);
            }
            switch (meta.symbol) {
                case 'phi': return adp.PHI_FIXED;
                case 'c': return adp.C_QBITS_OFFSET_FIXED;
                case 'log2Phi': return adp.LOG2_PHI_FIXED;
                case 'invLog2Phi': return adp.INV_LOG2_PHI_FIXED;
                case 'delta': return adp.DELTA_FIXED;
                case 'ln2': return adp.LN2_FIXED;
                case 'invLn2': return adp.INV_LN2_FIXED;
                case 'lnPhi': return adp.LN_PHI_FIXED;
                case 'invLnPhi': return adp.INV_LN_PHI_FIXED;
                default: return oldVal;
            }
        }
        if (meta.kind === 'fp_ratio') {
            const num = BigInt(meta.num);
            const den = BigInt(meta.den);
            const scaled = num << BigInt(newFpBits);
            const half = scaled >= 0n ? (den >> 1n) : -(den >> 1n);
            return (scaled + half) / den;
        }
        if (meta.kind === 'fp_number') {
            const applyMask = (v) => {
                if (meta.intBits !== undefined && meta.fracBits !== undefined) {
                    const maskBits = BigInt(meta.intBits + meta.fracBits);
                    const mask = (1n << maskBits) - 1n;
                    const pad = BigInt(Math.max(0, newFpBits - meta.fracBits));
                    return ((v >> pad) & mask) << pad;
                }
                return v;
            };
            if (Array.isArray(meta.numbers)) {
                return meta.numbers.map(num => {
                    if (typeof num === 'bigint') return applyMask(num << BigInt(newFpBits));
                    return applyMask(_numberToFixedBigInt(Number(num), newFpBits));
                });
            }
            const single = meta.number;
            if (typeof single === 'bigint') return applyMask(single << BigInt(newFpBits));
            return applyMask(_numberToFixedBigInt(Number(single), newFpBits));
        }
        if (meta.kind === 'fp_raw') {
            const baseFp = meta.baseFpBits ?? 128;
            const deltaFp = newFpBits - baseFp;
            const shiftFn = (v) => {
                const bv = BigInt(v);
                return deltaFp >= 0 ? (bv << BigInt(deltaFp)) : (bv >> BigInt(-deltaFp));
            };
            return Array.isArray(meta.rawValues)
                ? meta.rawValues.map(shiftFn)
                : shiftFn(meta.rawValues);
        }
        return oldVal;
    }

    /**
     * Rescales graph `{ limbCount, fpBits, maxBins }`, re-derives full-precision Golden Calculus
     * constants (`phi`, `C`, `log2Phi`, `invLog2Phi`, `delta`, `ln2`, `lnPhi`, `invLnPhi`),
     * updates all registered constants in `this.constants`, and refreshes precision uniforms on nodes.
     */
    rescalePrecision({ limbCount = null, fpBits = null, maxBins = null } = {}) {
        const curLimbs = this.options.limbCount || 8;
        const curFpBits = this.options.fpBits || 128;
        const curMaxBins = this.options.maxBins || (curLimbs * 32) || 1024;

        const nextFpBits = fpBits !== null ? Math.max(curFpBits, fpBits) : curFpBits;
        const minLimbsForFp = Math.ceil((nextFpBits + 32) / 32);
        const nextLimbs = Math.max(curLimbs, minLimbsForFp, limbCount !== null ? limbCount : curLimbs);
        const minBinsForLimbs = Math.max(curMaxBins, nextLimbs * 32);
        const nextMaxBins = maxBins !== null ? Math.max(minBinsForLimbs, maxBins) : minBinsForLimbs;

        const fpChanged = nextFpBits !== curFpBits;
        const limbsChanged = nextLimbs !== curLimbs;
        const binsChanged = nextMaxBins !== (this.options.maxBins || 0);

        if (!fpChanged && !limbsChanged && !binsChanged) {
            for (const node of this.nodes) {
                this._syncSingleNodeParams(node);
            }
            return { rescaled: false, limbCount: curLimbs, fpBits: curFpBits, maxBins: curMaxBins };
        }

        this.options.fpBits = nextFpBits;
        this.options.limbCount = nextLimbs;
        this.options.maxBins = nextMaxBins;
        this.limbs_per_mwn = nextLimbs;

        const gArgs = this.options.goldenArgs || { gLarge: null, gSmall: null, gC: null };
        const adapter = new AstrolargeFixedPointAdapter({ precision: nextFpBits });
        adapter.setGoldenContext(gArgs.gLarge, gArgs.gSmall, gArgs.gC);
        this.options.goldenContext = {
            phi: adapter.PHI_FIXED,
            log2Phi: adapter.LOG2_PHI_FIXED,
            invLog2Phi: adapter.INV_LOG2_PHI_FIXED,
            c: adapter.C_QBITS_OFFSET_FIXED,
            delta: adapter.DELTA_FIXED,
            ln2: adapter.LN2_FIXED,
            invLn2: adapter.INV_LN2_FIXED,
            lnPhi: adapter.LN_PHI_FIXED,
            invLnPhi: adapter.INV_LN_PHI_FIXED
        };

        if (fpChanged) {
            for (const [id, oldVal] of Object.entries(this.constants)) {
                const meta = this.constantMeta[id];
                if (meta && meta.kind !== 'int') {
                    this.constants[id] = this._recomputeSingleConstant(oldVal, meta, nextFpBits, adapter);
                }
            }
        }

        for (const node of this.nodes) {
            this._syncSingleNodeParams(node, adapter);
        }

        if (typeof this._onPrecisionRescaled === 'function') {
            this._onPrecisionRescaled({ limbCount: nextLimbs, fpBits: nextFpBits, maxBins: nextMaxBins, adapter });
        }

        return { rescaled: true, limbCount: nextLimbs, fpBits: nextFpBits, maxBins: nextMaxBins };
    }

    _syncSingleNodeParams(node, adapter = null) {
        if (!node || !node.params) return;
        const nextFpBits = this.options.fpBits || 128;
        const nextLimbs = this.options.limbCount || 8;
        const nextMaxBins = Math.max(this.options.maxBins || 0, nextLimbs * 32);
        const fpLimbs = Math.floor(nextFpBits / 32);
        const proc = typeof node.process === 'string' ? node.process : node.process?.constructor?.name;
        if (proc === 'golden_matrix_transform' || proc === 'GoldenMatrixTransformProcess' ||
            proc === 'lucas_matrix_transform' || proc === 'LucasMatrixTransformProcess') {
            node.params.fp_limbs = fpLimbs;
            if (!node.params._customDeltaLocked) {
                const rawDelta = adapter
                    ? adapter.DELTA_FIXED
                    : (this.options.goldenContext?.delta ?? deriveGoldenDiscriminant(nextFpBits));
                node.params.delta_scaled = Number((rawDelta >> BigInt(Math.max(0, nextFpBits - 32))) & 0xFFFFFFFFn);
            }
            if (!node.params.maxBins || node.params.maxBins < nextMaxBins) {
                node.params.maxBins = nextMaxBins;
            }
        } else if (
            proc === 'mwn_golden_multiply' || proc === 'MWNGoldenMultiplyProcess' ||
            proc === 'golden_materialize' || proc === 'GoldenMaterializeProcess' ||
            proc === 'banded_lucas_multiply' || proc === 'BandedLucasMultiplyProcess' ||
            proc === 'mwn_golden_divide' || proc === 'MWNGoldenDivideProcess' ||
            proc === 'lucas_multiply_pipeline' || proc === 'LucasMultiplyPipelineProcess' ||
            proc === 'lucas_divide_pipeline' || proc === 'LucasDividePipelineProcess' ||
            proc === 'mwn_adic' || proc === 'MWNAdicProcess' ||
            proc === 'mwn_pisano_mod' || proc === 'MWNPisanoModProcess'
        ) {
            if (node.params.maxBins !== undefined && node.params.maxBins < nextMaxBins) {
                node.params.maxBins = nextMaxBins;
            }
        } else if (proc === 'MWNExpProcess' && node.params.limbs_per_mwn !== undefined) {
            if (node.params.limbs_per_mwn < nextLimbs) {
                node.params.limbs_per_mwn = nextLimbs;
            }
        }
    }

    /**
     * Propagates proven integer & fractional bit-width budgets across constants, external inputs,
     * and computation nodes, returning `{ limbCount, fpBits, maxBins }` needed to avoid overflow or precision starvation.
     */
    inferRequiredPrecision(dataInputs = {}, batchSize = 1) {
        const curLimbs = this.options.limbCount || 8;
        const curFpBits = this.options.fpBits || 128;
        const curTotalBits = curLimbs * 32;
        const curIntHeadroomForFp = Math.max(16, curTotalBits - curFpBits);

        let reqFpBits = curFpBits;
        let maxPureIntBits = 1;
        let maxFpIntBits = 1;
        let maxOrdinalWords = 1;
        let reqMaxBins = this.options.maxBins || (curLimbs * 32);

        // Info per tensor id: { isFP, intBits, maxAbsFloat, isFpShift, constIntVal }
        const infoMap = new Map();

        for (const [id, val] of Object.entries(this.constants)) {
            const meta = this.constantMeta[id];
            const arr = Array.isArray(val) ? val : [val];
            if (!meta || meta.kind === 'int') {
                let bMax = 1;
                let fMax = 0;
                for (const item of arr) {
                    const b = _bitLenAbsBig(item) + 2; // +2 sign guard bits
                    if (b > bMax) bMax = b;
                    const af = Math.abs(_approxBigToFloat(item, 0));
                    if (af > fMax) fMax = af;
                }
                if (bMax > maxPureIntBits) maxPureIntBits = bMax;
                infoMap.set(id, {
                    isFP: false,
                    intBits: bMax,
                    maxAbsFloat: fMax,
                    isFpShift: false,
                    constIntVal: arr.length === 1 ? arr[0] : null
                });
            } else if (meta.kind === 'fp_int') {
                const rawInts = Array.isArray(meta.intVals) ? meta.intVals : [meta.intVal ?? 1n];
                let bMax = 2;
                let fMax = 0;
                for (const iv of rawInts) {
                    const b = _bitLenAbsBig(BigInt(iv)) + 2;
                    if (b > bMax) bMax = b;
                    const af = Math.abs(_approxBigToFloat(BigInt(iv), 0));
                    if (af > fMax) fMax = af;
                }
                if (bMax > maxFpIntBits) maxFpIntBits = bMax;
                infoMap.set(id, {
                    isFP: true,
                    intBits: bMax,
                    maxAbsFloat: fMax,
                    isFpShift: !meta.isExplicitFpConst && rawInts.length === 1 && BigInt(rawInts[0]) === 1n,
                    constIntVal: null
                });
            } else {
                let bMax = 2;
                let fMax = 0;
                for (const item of arr) {
                    const intPart = item >> BigInt(curFpBits);
                    const b = _bitLenAbsBig(intPart) + 2;
                    if (b > bMax) bMax = b;
                    const af = Math.abs(_approxBigToFloat(item, curFpBits));
                    if (af > fMax) fMax = af;
                }
                if (bMax > maxFpIntBits) maxFpIntBits = bMax;
                infoMap.set(id, { isFP: true, intBits: bMax, maxAbsFloat: fMax, isFpShift: false, constIntVal: null });
            }
        }

        // Inspect external runtime dataInputs if provided
        if (dataInputs && typeof dataInputs === 'object') {
            for (const [extId, buf] of Object.entries(dataInputs)) {
                if (infoMap.has(extId) || !buf) continue;
                const u32 = buf instanceof Uint32Array ? buf : (Array.isArray(buf) ? Uint32Array.from(buf) : null);
                if (u32 && u32.length > 0) {
                    // Find highest active word if single-element buffer
                    const perJob = Math.max(1, Math.floor(u32.length / Math.max(1, batchSize)));
                    let topWord = 0;
                    for (let w = perJob - 1; w >= 0; w--) {
                        if (u32[w] !== 0) {
                            topWord = w;
                            break;
                        }
                    }
                    const topBits = topWord * 32 + (32 - Math.clz32(u32[topWord] || 1)) + 2;
                    if (perJob <= curLimbs * 4 && topBits > maxPureIntBits) {
                        maxPureIntBits = Math.max(maxPureIntBits, Math.min(perJob * 32 + 2, topBits));
                    }
                    infoMap.set(extId, {
                        isFP: false,
                        intBits: Math.min(perJob * 32 + 2, topBits),
                        maxAbsFloat: Infinity,
                        isFpShift: false,
                        constIntVal: null
                    });
                }
            }
        }

        const getInfo = (id) =>
            infoMap.get(id) || {
                isFP: false,
                intBits: Math.min(64, curIntHeadroomForFp),
                maxAbsFloat: Infinity,
                isFpShift: false,
                constIntVal: null
            };

        for (const node of this.nodes) {
            if (!node) continue;
            const proc = typeof node.process === 'string' ? node.process : node.process?.constructor?.name;
            const ins = Array.isArray(node.inputs) ? node.inputs : Object.values(node.inputs || {});
            const outs = Array.isArray(node.outputs)
                ? node.outputs
                : typeof node.outputs === 'string'
                ? [node.outputs]
                : Object.values(node.outputs || {});

            const a = ins[0] ? getInfo(ins[0]) : getInfo('');
            const b = ins[1] ? getInfo(ins[1]) : getInfo('');
            let outInfo = { isFP: a.isFP, intBits: a.intBits, maxAbsFloat: a.maxAbsFloat, isFpShift: false, constIntVal: null };

            if (proc === 'MWNAddProcess' || proc === 'MWNSubtractProcess' || proc === 'MWNMatrixAddScalarProcess') {
                const isFP = a.isFP || b.isFP;
                const intBits = Math.max(a.intBits, b.intBits) + 1;
                const maxAbsFloat = a.maxAbsFloat + b.maxAbsFloat;
                outInfo = { isFP, intBits, maxAbsFloat, isFpShift: false, constIntVal: null };
            } else if (proc === 'MWNMinProcess' || proc === 'MWNMaxProcess') {
                const isFP = a.isFP || b.isFP;
                const intBits = Math.max(a.intBits, b.intBits);
                const maxAbsFloat = Math.max(a.maxAbsFloat, b.maxAbsFloat);
                outInfo = { isFP, intBits, maxAbsFloat, isFpShift: false, constIntVal: null };
            } else if (proc === 'MWNMultiplyProcess') {
                // Detect Int -> FP left-shift `mul(intVal, 1 << fpBits)` vs true integer product `a * b`!
                if (!a.isFP && b.isFpShift) {
                    outInfo = { isFP: true, intBits: a.intBits, maxAbsFloat: a.maxAbsFloat, isFpShift: false, constIntVal: null };
                } else if (!b.isFP && a.isFpShift) {
                    outInfo = { isFP: true, intBits: b.intBits, maxAbsFloat: b.maxAbsFloat, isFpShift: false, constIntVal: null };
                } else {
                    const intBits = a.intBits + b.intBits;
                    outInfo = {
                        isFP: false,
                        intBits,
                        maxAbsFloat: a.maxAbsFloat * b.maxAbsFloat,
                        isFpShift: false,
                        constIntVal: null
                    };
                }
            } else if (proc === 'MWNSquareIdentitySProcess') {
                outInfo = {
                    isFP: false,
                    intBits: a.intBits * 2,
                    maxAbsFloat: a.maxAbsFloat * a.maxAbsFloat,
                    isFpShift: false,
                    constIntVal: null
                };
            } else if (proc === 'MWNFPSquareIdentitySProcess') {
                outInfo = {
                    isFP: true,
                    intBits: a.intBits * 2,
                    maxAbsFloat: a.maxAbsFloat * a.maxAbsFloat,
                    isFpShift: false,
                    constIntVal: null
                };
            } else if (proc === 'MWNExpProcess') {
                const expVal = b.constIntVal !== null && b.constIntVal > 0n ? Number(b.constIntVal) : 2;
                const safeExp = Math.min(64, Math.max(1, expVal));
                outInfo = {
                    isFP: a.isFP,
                    intBits: a.intBits * safeExp,
                    maxAbsFloat: Math.pow(a.maxAbsFloat, safeExp),
                    isFpShift: false,
                    constIntVal: null
                };
            } else if (proc === 'MWNMatMulProcess') {
                const kDim = Number(node.params?.colsA_rowsB || 1);
                const extraBits = Math.ceil(Math.log2(Math.max(1, kDim))) + 2;
                outInfo = {
                    isFP: a.isFP || b.isFP,
                    intBits: a.intBits + b.intBits + extraBits,
                    maxAbsFloat: a.maxAbsFloat * b.maxAbsFloat * kDim,
                    isFpShift: false,
                    constIntVal: null
                };
            } else if (proc === 'MWNFPMultiplyProcess') {
                outInfo = {
                    isFP: true,
                    intBits: a.intBits + b.intBits,
                    maxAbsFloat: a.maxAbsFloat * b.maxAbsFloat,
                    isFpShift: false,
                    constIntVal: null
                };
            } else if (proc === 'MWNFPDivideProcess') {
                // Allow numerator / fractional denominator growth
                const denomFloor = b.maxAbsFloat > 1e-9 && Number.isFinite(b.maxAbsFloat) ? Math.min(1.0, b.maxAbsFloat) : 1.0;
                outInfo = {
                    isFP: true,
                    intBits: Math.max(a.intBits, b.intBits) + 16,
                    maxAbsFloat: a.maxAbsFloat / denomFloor,
                    isFpShift: false,
                    constIntVal: null
                };
            } else if (proc === 'MWNFPLog2Process') {
                // Taking log2 of an integer/FP with `a.intBits` > 96 requires fpBits >= a.intBits + 32
                // so adjacent integers x and x+1 remain distinguishable in log-space (essential for GMT/LMT/gLog!)
                if (a.intBits > curFpBits - 32) {
                    reqFpBits = Math.max(reqFpBits, Math.ceil((a.intBits + 32) / 32) * 32);
                }
                const maxLog2 = Number.isFinite(a.maxAbsFloat) && a.maxAbsFloat > 1
                    ? Math.log2(a.maxAbsFloat) + 1
                    : a.intBits + 2;
                outInfo = {
                    isFP: true,
                    intBits: Math.ceil(Math.log2(Math.max(4, a.intBits + curFpBits))) + 4,
                    maxAbsFloat: maxLog2,
                    isFpShift: false,
                    constIntVal: null
                };
            } else if (proc === 'MWNFPExp2Process') {
                // Output is 2^x! If x <= maxAbsFloat (e.g. fib(400) has x ~ 277.3), output has ceil(x) + 4 integer bits!
                const estExp = Number.isFinite(a.maxAbsFloat) && a.maxAbsFloat < 16384
                    ? Math.ceil(a.maxAbsFloat) + 4
                    : Math.max(a.intBits, 32);
                // To resolve all integer bits of 2^estExp accurately (e.g. round(phi^N / sqrt(5))),
                // Golden constants (phi, C, log2Phi) and EXP2_LUT need fpBits >= estExp + 32!
                if (estExp > curFpBits - 32) {
                    reqFpBits = Math.max(reqFpBits, Math.ceil((estExp + 32) / 32) * 32);
                }
                outInfo = {
                    isFP: true,
                    intBits: estExp,
                    maxAbsFloat: estExp < 1000 ? Math.pow(2, estExp) : Infinity,
                    isFpShift: false,
                    constIntVal: null
                };
            } else if (proc === 'MWNFPRoundProcess' || proc === 'MWNFPFloorProcess' || proc === 'MWNFPCeilProcess') {
                outInfo = { isFP: true, intBits: a.intBits + 1, maxAbsFloat: a.maxAbsFloat + 1, isFpShift: false, constIntVal: null };
            } else if (
                proc === 'golden_matrix_transform' || proc === 'GoldenMatrixTransformProcess' ||
                proc === 'lucas_matrix_transform' || proc === 'LucasMatrixTransformProcess'
            ) {
                if (a.intBits > curFpBits - 32) {
                    reqFpBits = Math.max(reqFpBits, Math.ceil((a.intBits + 32) / 32) * 32);
                }
                const ordBins = Math.ceil(a.intBits / 0.69424) + 16;
                maxOrdinalWords = Math.max(maxOrdinalWords, Math.ceil(ordBins / 32));
                reqMaxBins = Math.max(reqMaxBins, ordBins);
                outInfo = { isFP: false, intBits: a.intBits, maxAbsFloat: a.maxAbsFloat, isFpShift: false, constIntVal: null };
            } else if (
                proc === 'mwn_golden_multiply' || proc === 'MWNGoldenMultiplyProcess' ||
                proc === 'banded_lucas_multiply' || proc === 'BandedLucasMultiplyProcess' ||
                proc === 'lucas_multiply_pipeline' || proc === 'LucasMultiplyPipelineProcess'
            ) {
                const prodBits = a.intBits + b.intBits;
                const ordBins = Math.ceil(prodBits / 0.69424) + 24;
                maxOrdinalWords = Math.max(maxOrdinalWords, Math.ceil(ordBins / 32));
                reqMaxBins = Math.max(reqMaxBins, ordBins);
                outInfo = { isFP: false, intBits: prodBits, maxAbsFloat: a.maxAbsFloat * b.maxAbsFloat, isFpShift: false, constIntVal: null };
            } else if (proc === 'golden_materialize' || proc === 'GoldenMaterializeProcess') {
                outInfo = { isFP: false, intBits: a.intBits + 4, maxAbsFloat: a.maxAbsFloat, isFpShift: false, constIntVal: null };
            } else if (proc === 'MWNDivideProcess' || proc === 'mwn_golden_divide' || proc === 'MWNGoldenDivideProcess') {
                outInfo = { isFP: false, intBits: a.intBits + 2, maxAbsFloat: a.maxAbsFloat, isFpShift: false, constIntVal: null };
            }

            if (outInfo.isFP) {
                if (outInfo.intBits > maxFpIntBits) maxFpIntBits = outInfo.intBits;
            } else {
                if (outInfo.intBits > maxPureIntBits) maxPureIntBits = outInfo.intBits;
            }
            for (const outId of outs) {
                infoMap.set(outId, outInfo);
            }
        }

        // Only expand fpBits or limbCount when required budgets actually exceed current capacity!
        const finalFpBits = reqFpBits > curFpBits ? Math.ceil(reqFpBits / 32) * 32 : curFpBits;
        const neededTotalBitsForPureInt = maxPureIntBits + 4;
        const hasAnyFp = maxFpIntBits > 1 || finalFpBits > curFpBits;
        const neededTotalBitsForFp = hasAnyFp ? (maxFpIntBits + finalFpBits + 8) : 0;
        const neededTotalBits = Math.max(neededTotalBitsForPureInt, neededTotalBitsForFp, maxOrdinalWords * 32);

        let finalLimbs = curLimbs;
        if (neededTotalBits > curTotalBits) {
            const rawLimbs = Math.ceil(neededTotalBits / 32);
            // Align upscaled limbs cleanly to multiples of 4 words (128-bit boundaries)
            finalLimbs = Math.ceil(rawLimbs / 4) * 4;
        }
        const finalMaxBins = Math.max(reqMaxBins, finalLimbs * 32);

        return {
            limbCount: finalLimbs,
            fpBits: finalFpBits,
            maxBins: finalMaxBins
        };
    }

    autoScaleForExecution(dataInputs = {}, batchSize = 1) {
        if (this.options.autoScalePrecision === false) {
            return {
                rescaled: false,
                limbCount: this.options.limbCount,
                fpBits: this.options.fpBits,
                maxBins: this.options.maxBins
            };
        }
        const req = this.inferRequiredPrecision(dataInputs, batchSize);
        return this.rescalePrecision(req);
    }

    optimize(targetIds, options = {}) {
        if (!options.treeShake) return this;
        
        const requiredNodeIds = new Set();
        const requiredConstants = new Set();
        
        const getNodeByOutput = (outId) => {
            return this.nodes.find(n => {
                if (Array.isArray(n.outputs)) return n.outputs.includes(outId);
                if (typeof n.outputs === 'string') return n.outputs === outId;
                if (typeof n.outputs === 'object') return Object.values(n.outputs).includes(outId);
                return false;
            });
        };

        const trace = (targetId) => {
            if (this.constants[targetId] !== undefined) {
                requiredConstants.add(targetId);
                return;
            }
            const node = getNodeByOutput(targetId);
            if (node) {
                if (requiredNodeIds.has(node.id)) return;
                requiredNodeIds.add(node.id);
                const inputs = Array.isArray(node.inputs) ? node.inputs : Object.values(node.inputs || {});
                for (const inputId of inputs) {
                    trace(inputId);
                }
            }
        };

        for (const targetId of targetIds) {
            trace(targetId);
        }

        const clonedOptions = {
            ...this.options,
            goldenContext: this.options.goldenContext ? { ...this.options.goldenContext } : undefined,
            goldenArgs: this.options.goldenArgs ? { ...this.options.goldenArgs } : undefined
        };
        const optimizedGraph = new NumerakGraph({ ...clonedOptions, autoScalePrecision: false });
        optimizedGraph.options.autoScalePrecision = this.options.autoScalePrecision;
        optimizedGraph.nodes = this.nodes
            .filter(n => requiredNodeIds.has(n.id))
            .map(n => ({ ...n, params: n.params ? { ...n.params } : undefined }));
        
        for (const [k, v] of Object.entries(this.constants)) {
            if (requiredConstants.has(k)) {
                optimizedGraph.constants[k] = v;
                if (this.constantMeta[k]) {
                    optimizedGraph.constantMeta[k] = this.constantMeta[k];
                }
            }
        }
        
        optimizedGraph.nodeCounter = this.nodeCounter;
        return optimizedGraph;
    }

    add(tensorA, tensorB, size = 1) {
        const nodeId = this._generateNodeId('add');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this._pushNode({ id: nodeId, process: 'MWNAddProcess', inputs: [idA, idB], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    subtract(tensorA, tensorB, size = 1) {
        const nodeId = this._generateNodeId('subtract');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this._pushNode({ id: nodeId, process: 'MWNSubtractProcess', inputs: [idA, idB], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    mul(tensorA, tensorB, size = 1) {
        const nodeId = this._generateNodeId('mul');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this._pushNode({ id: nodeId, process: 'MWNMultiplyProcess', inputs: [idA, idB], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    lucasMultiply(tensorA, tensorB, options = {}) {
        const nodeId = this._generateNodeId('lucasMultiply');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        const maxBins = options.maxBins || (this.options.limbCount * 32) || 1024;
        this._pushNode({ 
            id: nodeId, 
            process: 'lucas_multiply_pipeline', 
            inputs: [idA, idB], 
            outputs: `${nodeId}_out`, 
            params: { maxBins, ...options } 
        });
        return new TensorRef(`${nodeId}_out`);
    }

    lucasMul(tensorA, tensorB, options = {}) {
        return this.lucasMultiply(tensorA, tensorB, options);
    }

    pbaGoldenMul(tensorA, tensorB, options = {}) {
        return this.lucasMultiply(tensorA, tensorB, options);
    }

    legacyGMul(tensorA, tensorB, options = {}) {
        return this.lucasMultiply(tensorA, tensorB, options);
    }

    goldenMul(tensorA, tensorB, options = {}) {
        return this.mwnGoldenMultiply(tensorA, tensorB, options);
    }

    gMul(tensorA, tensorB, options = {}) {
        return this.mwnGoldenMultiply(tensorA, tensorB, options);
    }

    gmul(tensorA, tensorB, options = {}) {
        return this.mwnGoldenMultiply(tensorA, tensorB, options);
    }

    div(tensorA, tensorB, size = 1) {
        const nodeId = this._generateNodeId('div');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this._pushNode({ id: nodeId, process: 'MWNDivideProcess', inputs: [idA, idB], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    lucasDivide(tensorA, tensorB, options = {}) {
        const nodeId = this._generateNodeId('lucasDivide');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        const maxBins = options.maxBins || (this.options.limbCount * 32) || 1024;
        this._pushNode({ 
            id: nodeId, 
            process: 'lucas_divide_pipeline', 
            inputs: [idA, idB], 
            outputs: `${nodeId}_out`, 
            params: { maxBins, ...options } 
        });
        return new TensorRef(`${nodeId}_out`);
    }

    lucasDiv(tensorA, tensorB, options = {}) {
        return this.lucasDivide(tensorA, tensorB, options);
    }

    pbaGoldenDiv(tensorA, tensorB, options = {}) {
        return this.lucasDivide(tensorA, tensorB, options);
    }

    legacyGDiv(tensorA, tensorB, options = {}) {
        return this.lucasDivide(tensorA, tensorB, options);
    }

    mwnGoldenDivide(tensorA, tensorB, options = {}) {
        const nodeId = this._generateNodeId('mwnGoldenDivide');
        const idA = this._resolveId(tensorA);
        const idB = options.autoGMT
            ? this._resolveId(this.goldenMatrixTransform(tensorB, options))
            : this._resolveId(tensorB);

        const maxBins = options.maxBins || (this.options.limbCount * 32) || 1024;
        const aIsTransformed = Boolean((tensorA && (tensorA.isGMT || tensorA.isPBA)) || options.isGMTA);
        const bIsTransformed = Boolean((tensorB && (tensorB.isGMT || tensorB.isPBA || tensorB.isLucas)) || options.isGMTB || options.autoGMT);
        let ordinalMode = options.ordinal_mode;
        if (ordinalMode === undefined) {
            if (!aIsTransformed && !bIsTransformed) ordinalMode = 0;
            else if (!aIsTransformed && bIsTransformed) ordinalMode = 2;
            else if (aIsTransformed && bIsTransformed) ordinalMode = 3;
            else ordinalMode = 4;
        }
        const returnRemainder = options.return_remainder || (options.withRemainder ? 1 : 0);

        this._pushNode({
            id: nodeId,
            process: 'mwn_golden_divide',
            inputs: [idA, idB],
            outputs: `${nodeId}_out`,
            params: { maxBins, ordinal_mode: ordinalMode, return_remainder: returnRemainder, ...options }
        });
        return new TensorRef(`${nodeId}_out`);
    }

    goldenDivMWN(tensorA, tensorB, options = {}) {
        return this.mwnGoldenDivide(tensorA, tensorB, options);
    }

    goldenDiv(tensorA, tensorB, options = {}) {
        return this.mwnGoldenDivide(tensorA, tensorB, options);
    }

    gDiv(tensorA, tensorB, options = {}) {
        return this.mwnGoldenDivide(tensorA, tensorB, options);
    }

    gdiv(tensorA, tensorB, options = {}) {
        return this.mwnGoldenDivide(tensorA, tensorB, options);
    }

    _fibScalarU32(k) {
        const n = Number(k);
        if (n <= 0) return 0;
        if (n === 1 || n === 2) return 1;
        let a = 1, b = 1;
        for (let i = 3; i <= n; i++) {
            const c = a + b;
            a = b;
            b = c;
        }
        return b;
    }

    mwnAdic(tensorInput, baseVal, numDigits = 8, options = {}) {
        const nodeId = this._generateNodeId('mwnAdic');
        const idInput = this._resolveId(tensorInput);
        const isGoldenSpectrum = Boolean((tensorInput && tensorInput.isGoldenSpectrum) || options.isGoldenSpectrum);
        const isTransformed = Boolean((tensorInput && (tensorInput.isGMT || tensorInput.isPBA) && !isGoldenSpectrum) || options.isGMT);
        const ordinalMode = options.ordinal_mode !== undefined
            ? Number(options.ordinal_mode)
            : (isGoldenSpectrum ? 3 : (isTransformed ? 2 : 0));
        const kBase = options.k_base !== undefined ? Number(options.k_base) : 0;
        const maxDigits = this.options.limbCount || 8;
        const clampedDigits = Math.max(1, Math.min(Number(numDigits), maxDigits));
        const maxBins = options.maxBins || (tensorInput && tensorInput.maxBins) || (maxDigits * 32) || 1024;

        this._pushNode({
            id: nodeId,
            process: 'mwn_adic',
            inputs: [idInput],
            outputs: `${nodeId}_out`,
            params: {
                base_val: Number(baseVal),
                num_digits: clampedDigits,
                ordinal_mode: ordinalMode,
                k_base: kBase,
                maxBins,
                ...options
            }
        });
        return new TensorRef(`${nodeId}_out`);
    }

    gAdic(tensorInput, kBaseIndex = 5, numDigits = 8, options = {}) {
        const fkVal = options.base_val !== undefined ? Number(options.base_val) : this._fibScalarU32(kBaseIndex);
        return this.mwnAdic(tensorInput, fkVal, numDigits, { ...options, k_base: Number(kBaseIndex) });
    }

    pAdic(tensorInput, pBase = 5, numDigits = 8, options = {}) {
        const kBase = options.k_base !== undefined ? Number(options.k_base) : 0;
        return this.mwnAdic(tensorInput, Number(pBase), numDigits, { ...options, k_base: kBase });
    }

    mwnPisanoMod(tensorInput, mBaseIndex = 5, options = {}) {
        const nodeId = this._generateNodeId('mwnPisanoMod');
        const idInput = this._resolveId(tensorInput);
        const isGoldenSpectrum = Boolean((tensorInput && tensorInput.isGoldenSpectrum) || options.isGoldenSpectrum);
        const isTransformed = Boolean((tensorInput && (tensorInput.isGMT || tensorInput.isPBA) && !isGoldenSpectrum) || options.isGMT);
        const ordinalMode = options.ordinal_mode !== undefined
            ? Number(options.ordinal_mode)
            : (isGoldenSpectrum ? 3 : (isTransformed ? 2 : 0));
        const limbCount = this.options.limbCount || 8;
        const defaultBins = Math.max((limbCount * 32) || 1024, Number(mBaseIndex) + 2);
        const maxBins = options.maxBins || (tensorInput && tensorInput.maxBins ? Math.max(tensorInput.maxBins, defaultBins) : defaultBins);

        this._pushNode({
            id: nodeId,
            process: 'mwn_pisano_mod',
            inputs: [idInput],
            outputs: `${nodeId}_out`,
            params: {
                m_base: Number(mBaseIndex),
                ordinal_mode: ordinalMode,
                maxBins,
                ...options
            }
        });
        const outRef = new TensorRef(`${nodeId}_out`);
        outRef.isGoldenSpectrum = true;
        outRef.maxBins = maxBins;
        return outRef;
    }

    pisanoMod(tensorInput, mBaseIndex = 5, options = {}) {
        return this.mwnPisanoMod(tensorInput, mBaseIndex, options);
    }

    gMod(tensorInput, mBaseIndex = 5, options = {}) {
        return this.mwnPisanoMod(tensorInput, mBaseIndex, options);
    }

    gmod(tensorInput, mBaseIndex = 5, options = {}) {
        return this.mwnPisanoMod(tensorInput, mBaseIndex, options);
    }

    _ensureGoldenGraphConstants() {
        if (!this.options.goldenContext || !this.options.goldenContext.ln2) {
            const fpBits = this.options.fpBits || 128;
            const gArgs = this.options.goldenArgs || { gLarge: null, gSmall: null, gC: null };
            const adapter = new AstrolargeFixedPointAdapter({ precision: fpBits });
            adapter.setGoldenContext(gArgs.gLarge, gArgs.gSmall, gArgs.gC);
            this.options.goldenContext = {
                phi: adapter.PHI_FIXED,
                log2Phi: adapter.LOG2_PHI_FIXED,
                invLog2Phi: adapter.INV_LOG2_PHI_FIXED,
                c: adapter.C_QBITS_OFFSET_FIXED,
                delta: adapter.DELTA_FIXED,
                ln2: adapter.LN2_FIXED,
                invLn2: adapter.INV_LN2_FIXED,
                lnPhi: adapter.LN_PHI_FIXED,
                invLnPhi: adapter.INV_LN_PHI_FIXED
            };
        }
    }

    goldenMatrixTransform(tensorInput, tensorGLogOrOptions = {}, maybeOptions = {}) {
        let tensorGLog = null;
        let options = {};
        if (tensorGLogOrOptions instanceof TensorRef || typeof tensorGLogOrOptions === 'string') {
            tensorGLog = tensorGLogOrOptions;
            options = maybeOptions;
        } else {
            options = tensorGLogOrOptions;
        }

        const nodeId = this._generateNodeId('goldenMatrixTransform');
        const idInput = this._resolveId(tensorInput);
        const maxBins = options.maxBins || (this.options.limbCount * 32) || 1024;
        const gArgs = this.options.goldenArgs || { gLarge: null, gSmall: null, gC: null };

        // USE GLOG! USE THE ENGINE!
        let idGLog;
        if (tensorGLog) {
            idGLog = this._resolveId(tensorGLog);
        } else {
            this._ensureGoldenGraphConstants();
            const curFpBits = this.options.fpBits || 128;
            const gc = this.options.goldenContext;
            const shiftVal = 1n << BigInt(curFpBits);
            const idShift = this._resolveId(this.tensor(shiftVal, { kind: 'fp_int', intVal: 1n }));
            const idInputFP = this.mul(idInput, idShift);

            const idC = this._resolveId(this.tensor(gc.c, { kind: 'golden', symbol: 'c', ...gArgs }));
            const idDummy = this._resolveId(this.tensor(0n, { kind: 'fp_int', intVal: 0n }));

            const idLog2 = this.fpLog2(idInputFP, idDummy);
            const idLogPhi = gc.invLog2Phi
                ? this.fpMultiply(idLog2, this._resolveId(this.tensor(gc.invLog2Phi, { kind: 'golden', symbol: 'invLog2Phi', ...gArgs })))
                : this.fpDivide(idLog2, this._resolveId(this.tensor(gc.log2Phi, { kind: 'golden', symbol: 'log2Phi', ...gArgs })));
            idGLog = this.sub(idLogPhi, idC);
        }

        // Re-read fpBits & goldenContext in case fpLog2 above triggered an eager precision upscale!
        const fpBits = this.options.fpBits || 128;
        const fpLimbs = Math.floor(fpBits / 32);
        let customDeltaLocked = false;
        let deltaScaled = options.delta_scaled;
        if (deltaScaled === undefined) {
            this._ensureGoldenGraphConstants();
            const gc = this.options.goldenContext;
            const rawDelta = typeof gc.delta === 'bigint' ? gc.delta : deriveGoldenDiscriminant(fpBits);
            deltaScaled = Number((rawDelta >> BigInt(Math.max(0, fpBits - 32))) & 0xFFFFFFFFn);
        } else if (typeof deltaScaled === 'bigint') {
            customDeltaLocked = true;
            deltaScaled = Number((deltaScaled >> BigInt(Math.max(0, fpBits - 32))) & 0xFFFFFFFFn);
        } else if (deltaScaled && deltaScaled.ref) {
            this._ensureGoldenGraphConstants();
            const gc = this.options.goldenContext;
            const rawDelta = typeof gc.delta === 'bigint' ? gc.delta : deriveGoldenDiscriminant(fpBits);
            deltaScaled = Number((rawDelta >> BigInt(Math.max(0, fpBits - 32))) & 0xFFFFFFFFn);
        } else if (typeof deltaScaled === 'number') {
            customDeltaLocked = true;
        }

        const effMaxBins = Math.max(maxBins, (this.options.limbCount * 32) || 1024);
        this._pushNode({
            id: nodeId,
            process: 'golden_matrix_transform',
            inputs: [idInput, idGLog],
            outputs: `${nodeId}_out`,
            params: { ...options, maxBins: effMaxBins, delta_scaled: deltaScaled, fp_limbs: fpLimbs, _customDeltaLocked: customDeltaLocked }
        });
        return new TensorRef(`${nodeId}_out`);
    }

    gmt(tensorInput, tensorGLogOrOptions = {}, maybeOptions = {}) {
        return this.goldenMatrixTransform(tensorInput, tensorGLogOrOptions, maybeOptions);
    }

    lucasMatrixTransform(tensorInput, tensorGLogOrOptions = {}, maybeOptions = {}) {
        let tensorGLog = null;
        let options = {};
        if (tensorGLogOrOptions instanceof TensorRef || typeof tensorGLogOrOptions === 'string') {
            tensorGLog = tensorGLogOrOptions;
            options = maybeOptions;
        } else {
            options = tensorGLogOrOptions;
        }

        const nodeId = this._generateNodeId('lucasMatrixTransform');
        const idInput = this._resolveId(tensorInput);
        const maxBins = options.maxBins || (this.options.limbCount * 32) || 1024;
        const gArgs = this.options.goldenArgs || { gLarge: null, gSmall: null, gC: null };

        // USE GLOG! USE THE ENGINE!
        let idGLog;
        if (tensorGLog) {
            idGLog = this._resolveId(tensorGLog);
        } else {
            this._ensureGoldenGraphConstants();
            const curFpBits = this.options.fpBits || 128;
            const gc = this.options.goldenContext;
            const shiftVal = 1n << BigInt(curFpBits);
            const idShift = this._resolveId(this.tensor(shiftVal, { kind: 'fp_int', intVal: 1n }));
            const idInputFP = this.mul(idInput, idShift);

            const idC = this._resolveId(this.tensor(gc.c, { kind: 'golden', symbol: 'c', ...gArgs }));
            const idDummy = this._resolveId(this.tensor(0n, { kind: 'fp_int', intVal: 0n }));

            const idLog2 = this.fpLog2(idInputFP, idDummy);
            const idLogPhi = gc.invLog2Phi
                ? this.fpMultiply(idLog2, this._resolveId(this.tensor(gc.invLog2Phi, { kind: 'golden', symbol: 'invLog2Phi', ...gArgs })))
                : this.fpDivide(idLog2, this._resolveId(this.tensor(gc.log2Phi, { kind: 'golden', symbol: 'log2Phi', ...gArgs })));
            idGLog = this.sub(idLogPhi, idC);
        }

        const fpBits = this.options.fpBits || 128;
        const fpLimbs = Math.floor(fpBits / 32);
        let customDeltaLocked = false;
        let deltaScaled = options.delta_scaled;
        if (deltaScaled === undefined) {
            this._ensureGoldenGraphConstants();
            const gc = this.options.goldenContext;
            const rawDelta = typeof gc.delta === 'bigint' ? gc.delta : deriveGoldenDiscriminant(fpBits);
            deltaScaled = Number((rawDelta >> BigInt(Math.max(0, fpBits - 32))) & 0xFFFFFFFFn);
        } else if (typeof deltaScaled === 'bigint') {
            customDeltaLocked = true;
            deltaScaled = Number((deltaScaled >> BigInt(Math.max(0, fpBits - 32))) & 0xFFFFFFFFn);
        } else if (deltaScaled && deltaScaled.ref) {
            this._ensureGoldenGraphConstants();
            const gc = this.options.goldenContext;
            const rawDelta = typeof gc.delta === 'bigint' ? gc.delta : deriveGoldenDiscriminant(fpBits);
            deltaScaled = Number((rawDelta >> BigInt(Math.max(0, fpBits - 32))) & 0xFFFFFFFFn);
        } else if (typeof deltaScaled === 'number') {
            customDeltaLocked = true;
        }

        const effMaxBins = Math.max(maxBins, (this.options.limbCount * 32) || 1024);
        this._pushNode({
            id: nodeId,
            process: 'lucas_matrix_transform',
            inputs: [idInput, idGLog],
            outputs: `${nodeId}_out`,
            params: { ...options, maxBins: effMaxBins, delta_scaled: deltaScaled, fp_limbs: fpLimbs, _customDeltaLocked: customDeltaLocked }
        });
        return new TensorRef(`${nodeId}_out`);
    }

    lmt(tensorInput, tensorGLogOrOptions = {}, maybeOptions = {}) {
        return this.lucasMatrixTransform(tensorInput, tensorGLogOrOptions, maybeOptions);
    }

    fmt(tensorInput, tensorGLogOrOptions = {}, maybeOptions = {}) {
        return this.lucasMatrixTransform(tensorInput, tensorGLogOrOptions, maybeOptions);
    }

    bandedLucasMultiply(tensorA, tensorB, options = {}) {
        const nodeId = this._generateNodeId('bandedLucasMultiply');
        const idA = this._resolveId(tensorA);
        
        let idB;
        if (options.isLucasB) {
            idB = this._resolveId(tensorB);
        } else {
            // Automatically transform B into Lucas basis via LMT!
            idB = this._resolveId(this.lucasMatrixTransform(tensorB, options));
        }

        const maxBins = options.maxBins || (this.options.limbCount * 32) || 1024;
        const wordsPerBand = options.words_per_band || 1;

        this._pushNode({
            id: nodeId,
            process: 'banded_lucas_multiply',
            inputs: [idA, idB],
            outputs: `${nodeId}_out`,
            params: { maxBins, words_per_band: wordsPerBand, ...options }
        });
        return new TensorRef(`${nodeId}_out`);
    }

    bandedMul(tensorA, tensorB, options = {}) {
        return this.bandedLucasMultiply(tensorA, tensorB, options);
    }

    mwnGoldenMultiply(tensorA, tensorB, options = {}) {
        const nodeId = this._generateNodeId('mwnGoldenMultiply');
        const idA = this._resolveId(tensorA);
        const idB = options.autoLMT
            ? this._resolveId(this.lucasMatrixTransform(tensorB, options))
            : this._resolveId(tensorB);

        const maxBins = options.maxBins || (this.options.limbCount * 32) || 1024;
        const wordsPerBand = options.words_per_band || 1;
        const ordinalMode = options.ordinal_mode || 0;

        this._pushNode({
            id: nodeId,
            process: 'mwn_golden_multiply',
            inputs: [idA, idB],
            outputs: `${nodeId}_out`,
            params: { maxBins, words_per_band: wordsPerBand, ordinal_mode: ordinalMode, ...options }
        });
        return new TensorRef(`${nodeId}_out`);
    }

    goldenMulMWN(tensorA, tensorB, options = {}) {
        return this.mwnGoldenMultiply(tensorA, tensorB, options);
    }

    goldenMaterialize(tensorSpectrum, options = {}) {
        const nodeId = this._generateNodeId('goldenMaterialize');
        const idSpectrum = this._resolveId(tensorSpectrum);
        const maxBins = options.maxBins || (this.options.limbCount * 32) || 1024;
        const isBitpacked = Boolean((tensorSpectrum && (tensorSpectrum.isGMT || tensorSpectrum.isPBA) && !tensorSpectrum.isGoldenSpectrum) || options.isBitpacked);
        const inputMode = options.input_mode !== undefined ? Number(options.input_mode) : (isBitpacked ? 1 : 0);

        this._pushNode({
            id: nodeId,
            process: 'golden_materialize',
            inputs: [idSpectrum],
            outputs: `${nodeId}_out`,
            params: { maxBins, input_mode: inputMode, ...options }
        });
        return new TensorRef(`${nodeId}_out`);
    }

    gMaterialize(tensorSpectrum, options = {}) {
        return this.goldenMaterialize(tensorSpectrum, options);
    }

    materialize(tensorSpectrum, options = {}) {
        return this.goldenMaterialize(tensorSpectrum, options);
    }

    toMWN(tensorSpectrum, options = {}) {
        return this.goldenMaterialize(tensorSpectrum, options);
    }

    fpRound(tensorA) {
        const nodeId = this._generateNodeId('fpRound');
        const idA = this._resolveId(tensorA);
        this._pushNode({ id: nodeId, process: 'MWNFPRoundProcess', inputs: [idA], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    fpFloor(tensorA) {
        const nodeId = this._generateNodeId('fpFloor');
        const idA = this._resolveId(tensorA);
        this._pushNode({ id: nodeId, process: 'MWNFPFloorProcess', inputs: [idA], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    fpCeil(tensorA) {
        const nodeId = this._generateNodeId('fpCeil');
        const idA = this._resolveId(tensorA);
        this._pushNode({ id: nodeId, process: 'MWNFPCeilProcess', inputs: [idA], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    fpLog2(tensorA, invLn2Node) {
        const nodeId = this._generateNodeId('fpLog2');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(invLn2Node);
        this._pushNode({ id: nodeId, process: 'MWNFPLog2Process', inputs: [idA, idB], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    exp(baseId, exponentId, outputSize = this.limbs_per_mwn) {
        return this.addNode('MWNExpProcess', [baseId, exponentId], { limbs_per_mwn: outputSize });
    }


    square(inputId, size = 1) {
        return this.addNode('MWNSquareIdentitySProcess', [inputId], { size });
    }

    pow(baseId, exponentVal, outputSize = this.limbs_per_mwn) {
        if (exponentVal === 2 || exponentVal === 2n) {
            return this.square(baseId, outputSize);
        }
        return this.exp(baseId, BigInt(exponentVal), outputSize);
    }

    matMul(tensorA, tensorB, rowsA, colsA_rowsB, colsB) {
        const nodeId = this._generateNodeId('matMul');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this._pushNode({ 
            id: nodeId, 
            process: 'MWNMatMulProcess', 
            inputs: [idA, idB], 
            outputs: `${nodeId}_out`,
            params: { rowsA, colsA_rowsB, colsB }
        });
        return new TensorRef(`${nodeId}_out`);
    }

    transpose(tensorA, rows, cols) {
        const nodeId = this._generateNodeId('transpose');
        const idA = this._resolveId(tensorA);
        this._pushNode({ 
            id: nodeId, 
            process: 'MWNTransposeProcess', 
            inputs: [idA], 
            outputs: `${nodeId}_out`,
            params: { rows, cols }
        });
        return new TensorRef(`${nodeId}_out`);
    }

    matrixAddScalar(tensorMatrix, tensorScalar, size) {
        const nodeId = this._generateNodeId('matrixAddScalar');
        const idA = this._resolveId(tensorMatrix);
        const idB = this._resolveId(tensorScalar);
        this._pushNode({ 
            id: nodeId, 
            process: 'MWNMatrixAddScalarProcess', 
            inputs: [idA, idB], 
            outputs: `${nodeId}_out`,
            params: { matrix_size: size, size: size } // Pass size for GraphCompiler and matrix_size for WGSL
        });
        return new TensorRef(`${nodeId}_out`);
    }

    fpMultiply(tensorA, tensorB, size = 1) {
        const nodeId = this._generateNodeId('fpMultiply');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this._pushNode({ id: nodeId, process: 'MWNFPMultiplyProcess', inputs: [idA, idB], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    fpSquare(tensorA, size = 1) {
        const nodeId = this._generateNodeId('fpSquare');
        const idA = this._resolveId(tensorA);
        this._pushNode({ id: nodeId, process: 'MWNFPSquareIdentitySProcess', inputs: [idA], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    fpDivide(tensorA, tensorB, size = 1, size_B = 1) {
        const nodeId = this._generateNodeId('fpDivide');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this._pushNode({ id: nodeId, process: 'MWNFPDivideProcess', inputs: [idA, idB], outputs: `${nodeId}_out`, params: { size, size_B } });
        return new TensorRef(`${nodeId}_out`);
    }

    fpExp2(tensorA, ln2Fp) {
        const nodeId = this._generateNodeId('fpExp2');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(ln2Fp);
        this._pushNode({ id: nodeId, process: 'MWNFPExp2Process', inputs: [idA, idB], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    sub(tensorA, tensorB, size = 1) {
        return this.subtract(tensorA, tensorB, size);
    }

    min(tensorA, tensorB, size = 1) {
        const nodeId = this._generateNodeId('min');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this._pushNode({ id: nodeId, process: 'MWNMinProcess', inputs: [idA, idB], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    max(tensorA, tensorB, size = 1) {
        const nodeId = this._generateNodeId('max');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this._pushNode({ id: nodeId, process: 'MWNMaxProcess', inputs: [idA, idB], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    msb(tensorA, size = 1) {
        const nodeId = this._generateNodeId('msb');
        const idA = this._resolveId(tensorA);
        this._pushNode({ id: nodeId, process: 'MWNMsbProcess', inputs: [idA], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    lsb(tensorA, size = 1) {
        const nodeId = this._generateNodeId('lsb');
        const idA = this._resolveId(tensorA);
        this._pushNode({ id: nodeId, process: 'MWNLsbProcess', inputs: [idA], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    gModMultiply(tensorA, tensorB, tensorMod) {
        const nodeId = this._generateNodeId('modMultiply');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        const idC = this._resolveId(tensorMod);
        this._pushNode({ id: nodeId, process: 'MWNModMultiplyProcess', inputs: [idA, idB, idC], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    modMultiply(tensorA, tensorB, modulus) {
        const nodeId = this._generateNodeId('modMultiply');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        const idC = this._resolveId(modulus);
        this._pushNode({ id: nodeId, process: 'MWNModMultiplyProcess', inputs: [idA, idB, idC], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    modExp(base, exponent, modulus) {
        const nodeId = this._generateNodeId('modExp');
        const idA = this._resolveId(base);
        const idB = this._resolveId(exponent);
        const idC = this._resolveId(modulus);
        this._pushNode({ id: nodeId, process: 'MWNModExpProcess', inputs: [idA, idB, idC], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    fpDynamicExpScale(nVal, ratio, offset, ln2Fp) {
        const nodeId = this._generateNodeId('fpDynamicExpScale');
        const idA = this._resolveId(nVal);
        const idB = this._resolveId(ratio);
        const idC = this._resolveId(offset);
        const idD = this._resolveId(ln2Fp);
        this._pushNode({ id: nodeId, process: 'MWNFPDynamicExpScaleProcess', inputs: [idA, idB, idC, idD], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    // --- PBA Deep Learning Macros ---

    pbaMatMul(tensorA, tensorB, rows, cols, inner) {
        const nodeId = this._generateNodeId('pbaMatMul');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this._pushNode({ 
            id: nodeId, 
            process: 'PbaMatMulProcess', 
            inputs: [idA, idB], 
            outputs: `${nodeId}_out`,
            params: { rows, cols, inner }
        });
        return new TensorRef(`${nodeId}_out`);
    }

    pbaReLU(tensorA, numElements = 1) {
        const nodeId = this._generateNodeId('pbaReLU');
        const idA = this._resolveId(tensorA);
        this._pushNode({ id: nodeId, process: 'PbaReLUProcess', inputs: [idA], outputs: `${nodeId}_out`, params: { numElements } });
        return new TensorRef(`${nodeId}_out`);
    }

    pbaAlgebraicSoftmax(tensorScores, seqLength = 1) {
        const nodeId = this._generateNodeId('pbaAlgebraicSoftmax');
        const idA = this._resolveId(tensorScores);
        this._pushNode({ id: nodeId, process: 'PbaAlgebraicSoftmaxProcess', inputs: [idA], outputs: `${nodeId}_out`, params: { seqLength } });
        return new TensorRef(`${nodeId}_out`);
    }

    pbaZeckendorfDiv(tensorNumerator, tensorDenominator, numElements = 1) {
        const nodeId = this._generateNodeId('pbaZeckendorfDiv');
        const idA = this._resolveId(tensorNumerator);
        const idB = this._resolveId(tensorDenominator);
        this._pushNode({ id: nodeId, process: 'PbaZeckendorfDivProcess', inputs: [idA, idB], outputs: `${nodeId}_out`, params: { numElements } });
        return new TensorRef(`${nodeId}_out`);
    }

    fibonacciEntropyDecode(packedStream, bitOffsets, symbolCount = 8, maxBits = 256, streamWords = 8) {
        const nodeId = this._generateNodeId('fibEntropyDecode');
        const idStream = this._resolveId(packedStream);
        const idOffsets = this._resolveId(bitOffsets);
        this._pushNode({
            id: nodeId,
            process: 'GoldenFibonacciEntropyDecodeProcess',
            inputs: [idStream, idOffsets],
            outputs: `${nodeId}_out`,
            params: { symbol_count: symbolCount, max_bits: maxBits, stream_words: streamWords }
        });
        return new TensorRef(`${nodeId}_out`);
    }

    boltzmannKanInhibit(probIn, connIn, hiddenSize = 64, gateBits = 1) {
        const nodeId = this._generateNodeId('boltzmannKanInhibit');
        const idProb = this._resolveId(probIn);
        const idConn = this._resolveId(connIn);
        const hOut = `${nodeId}_h_out`;
        const gainOut = `${nodeId}_gain_out`;
        this._pushNode({
            id: nodeId,
            process: 'BoltzmannKanEccProcess',
            inputs: [idProb, idConn],
            outputs: [hOut, gainOut],
            params: { hidden_size: hiddenSize, gate_bits: gateBits }
        });
        return { h: new TensorRef(hOut), gain: new TensorRef(gainOut) };
    }

    srszKoggeStone(posA, negA, posB, negB, wordCount = 8) {
        const nodeId = this._generateNodeId('srszKoggeStone');
        const idPosA = this._resolveId(posA);
        const idNegA = this._resolveId(negA);
        const idPosB = this._resolveId(posB);
        const idNegB = this._resolveId(negB);
        const outPos = `${nodeId}_pos_out`;
        const outNeg = `${nodeId}_neg_out`;
        this._pushNode({
            id: nodeId,
            process: 'SRSZKoggeStoneProcess',
            inputs: [idPosA, idNegA, idPosB, idNegB],
            outputs: [outPos, outNeg],
            params: { word_count: wordCount }
        });
        return { pos: new TensorRef(outPos), neg: new TensorRef(outNeg) };
    }

    goldenGloat(inA, inB = 0n, { elemCount = 8, op = 'MUL', config = 16 } = {}) {
        const nodeId = this._generateNodeId('goldenGloat');
        const idA = this._resolveId(inA);
        const idB = this._resolveId(inB);
        const opCode = typeof op === 'number' ? op : (GLOAT_GPU_OPCODES[String(op).toUpperCase()] ?? GLOAT_GPU_OPCODES.MUL);
        const packedCfg = packGloatGpuConfig(config);
        this._pushNode({
            id: nodeId,
            process: 'GoldenGloatProcess',
            inputs: [idA, idB],
            outputs: `${nodeId}_out`,
            params: { elem_count: elemCount, op_code: opCode, packed_cfg: packedCfg }
        });
        return new TensorRef(`${nodeId}_out`);
    }

    // --- High-Level Orchestration Macros ---
    
    fpTaylorExp(x, terms = 15) {
        // e^x = 1 + x + x^2/2! + x^3/3! + ...
        const fpBits = this.options.fpBits || 128;
        const oneRef = this.tensor(1n << BigInt(fpBits), { kind: 'fp_int', intVal: 1n });
        let result = oneRef;
        let term = x;
        result = this.add(result, term);
        
        for (let i = 2; i <= terms; i++) {
            term = this.fpMultiply(term, x);
            const curFp = this.options.fpBits || 128;
            const iRef = this.tensor(BigInt(i) << BigInt(curFp), { kind: 'fp_int', intVal: BigInt(i) });
            term = this.fpDivide(term, iRef);
            result = this.add(result, term);
        }
        return result;
    }

    fpTaylorExp2(x, terms = 15) {
        // 2^x = e^{x \ln(2)} with dynamically scaled arbitrary-precision ln(2)!
        this._ensureGoldenGraphConstants();
        const ln2Ref = this.tensor(this.options.goldenContext.ln2, { kind: 'golden', symbol: 'ln2' });
        const x_ln2 = this.fpMultiply(x, ln2Ref);
        return this.fpTaylorExp(x_ln2, terms);
    }
    
    // Explicit macro to inject contiguous data structures
    tensor(array_of_bigints, meta = null) {
        return new TensorRef(this._resolveId(array_of_bigints, meta));
    }
    
    // Allows users to inject external data pointers (e.g. 'fuzz_a')
    input(external_id) {
        return new TensorRef(external_id);
    }
}

export class Numerak {
    static async compute(runtime, graph, dataInputs = {}, batchSize = 1, targetRef = null) {
        const p1 = performance.now();
        if (graph && typeof graph.autoScaleForExecution === 'function' && graph.options?.autoScalePrecision !== false) {
            graph.autoScaleForExecution(dataInputs, batchSize);
        }
        const engineOptions = graph.options || { limbCount: 8, fpBits: 128 };
        const activeRuntime = await getOrInitRuntime(runtime, engineOptions);
        
        if (!activeRuntime.engineCache) {
            activeRuntime.engineCache = {};
        }
        const cacheKey = (typeof batchSize === 'number' ? `batch_${batchSize}` : 'single') + `_${engineOptions.limbCount}_${engineOptions.fpBits}_${engineOptions.maxBins || ''}`;
        
        let engine = activeRuntime.engineCache[cacheKey];
        if (!engine) {
            engine = new NumerakEngineV2(activeRuntime, engineOptions);
            activeRuntime.engineCache[cacheKey] = engine;
        }
        const p2 = performance.now();
        if (!activeRuntime.has_logged_p2 && (typeof window !== 'undefined' || process.env.NUMERAK_VERBOSE)) {
            console.log(`[Timer] Engine Init: ${(p2 - p1).toFixed(2)} ms`);
            activeRuntime.has_logged_p2 = true;
        }
        // --- SYNTACTIC SUGAR FOR CONSTANTS ---
        // Dynamically compile constants into engine-sized Uint32Arrays
        const finalInputs = { ...dataInputs };
        if (graph.constants) {
            for (const [id, value] of Object.entries(graph.constants)) {
                if (!finalInputs[id]) {
                    const limbCount = engine.compiler.options.limbCount;
                    if (Array.isArray(value)) {
                        const buffer = new Uint32Array(limbCount * value.length * batchSize);
                        for (let b = 0; b < batchSize; b++) {
                            for (let t = 0; t < value.length; t++) {
                                const val = value[t];
                                for (let i = 0; i < limbCount; i++) {
                                    buffer[(b * value.length * limbCount) + (t * limbCount) + i] = Number((val >> BigInt(i * 32)) & 0xFFFFFFFFn);
                                }
                            }
                        }
                        finalInputs[id] = buffer;
                    } else {
                        const buffer = new Uint32Array(limbCount * batchSize);
                        for (let b = 0; b < batchSize; b++) {
                            for (let i = 0; i < limbCount; i++) {
                                buffer[(b * limbCount) + i] = Number((value >> BigInt(i * 32)) & 0xFFFFFFFFn);
                            }
                        }
                        finalInputs[id] = buffer;
                    }
                }
            }
        }

        const resolvedTargetId = (targetRef && typeof targetRef === 'object' && targetRef.id) ? targetRef.id : targetRef;

        if (graph.nodes.length === 0) {
            let buffer;
            if (resolvedTargetId && finalInputs[resolvedTargetId]) {
                buffer = finalInputs[resolvedTargetId];
            } else {
                let firstInput = Object.values(finalInputs)[0];
                buffer = firstInput || new Uint32Array(engineOptions.limbCount * batchSize);
            }
            let out = [];
            let outRef = resolvedTargetId || 'results';
            for (let i = 0; i < batchSize; i++) {
                let single_result = buffer.slice(i * engineOptions.limbCount, (i + 1) * engineOptions.limbCount);
                single_result.limbCount = engineOptions.limbCount;
                single_result.fpBits = engineOptions.fpBits;
                out.push({
                    [outRef]: single_result,
                    results: single_result,
                    limbCount: engineOptions.limbCount,
                    fpBits: engineOptions.fpBits
                });
            }
            out.limbCount = engineOptions.limbCount;
            out.fpBits = engineOptions.fpBits;
            return Promise.resolve(out);
        }

        // Find the final output tensor ID (assuming it's the last node's output if not provided)
        let finalOutputId = resolvedTargetId;
        if (!finalOutputId) {
            const finalNode = graph.nodes[graph.nodes.length - 1];
            finalOutputId = finalNode.outputs;
        }
        
        return new Promise((resolve, reject) => {
            const jobId = engine.exec(graph.nodes, finalInputs, finalOutputId, batchSize);
            engine.on(jobId, (err, result) => {
                if (err) reject(err);
                else {
                    if (result && result.heap) {
                        const { heap, map, finalOutputId } = result;
                        const finalIndex = map.get(finalOutputId).heap_index;
                        const finalSize = map.get(finalOutputId).size || 1;
                        const limbCount = engine.compiler.options.limbCount;
                        const fpBits = engine.compiler.options.fpBits;
                        const finalData = heap.slice(finalIndex * limbCount, (finalIndex + finalSize) * limbCount);
                        // Attach the full heap and precision metadata for decoding/debugging
                        finalData.fullHeap = heap;
                        finalData.heapMap = map;
                        finalData.instructions = result.instructions;
                        finalData.limbCount = limbCount;
                        finalData.fpBits = fpBits;
                        resolve(finalData);
                    } else {
                        resolve(result);
                    }
                }
            });
        });
    }
}

if (typeof window !== 'undefined') {
    window.NumerakGraph = NumerakGraph;
    window.Numerak = Numerak;
}
