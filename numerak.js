// Numerak/numerak.js
/**
 * Full Umbrella Entrypoint for Numerak Engine V2 (Core Math + Codecs + Number Theory + Cryptography + QCSP/SMT + Deep Learning).
 *
 * For lightweight zero-DL or domain-scoped builds, import from modular subpath distributions:
 *   - `Numerak/core-math`        (or `Numerak/core-math/js`, `Numerak/core-math/webgpu`)
 *   - `Numerak/number-theory`    (or `Numerak/number-theory/js`)
 *   - `Numerak/crypto-bootstrap` (or `Numerak/crypto-bootstrap/js`, `Numerak/crypto-bootstrap/webgpu`)
 *   - `Numerak/crypto-he`        (or `Numerak/crypto-he/js`, `Numerak/crypto-he/webgpu`)
 *   - `Numerak/qcsp`             (or `Numerak/qcsp/js`, `Numerak/qcsp/webgpu`)
 *   - `Numerak/smt`              (or `Numerak/smt/js`, `Numerak/smt/webgpu`)
 *   - `Numerak/ast-bridges`
 */
import { processRegistry } from './engine/ProcessRegistry.js';
import { NumerakMathAPI, GloatTensor } from './math_api.js';
import { attachMathApiDL } from './deep_learning/attachMathApiDL.js';
import { BoltzmannKanEccProcess } from './deep_learning/GoldenLossyEnergyBottleneck.js';
import {
    TensorRef,
    NumerakGraph,
    Numerak,
    MWNFPSquareIdentitySProcess
} from './engine/NumerakCore.js';

attachMathApiDL(NumerakMathAPI);
processRegistry.register('BoltzmannKanEccProcess', BoltzmannKanEccProcess);
processRegistry.register('mwn_boltzmann_kan_ecc', BoltzmannKanEccProcess);

export {
    TensorRef,
    NumerakGraph,
    Numerak,
    MWNFPSquareIdentitySProcess,
    NumerakMathAPI,
    GloatTensor
};
export {
    getOrInitRuntime,
    initWebGPU,
    createJsRuntime,
    runtime
} from './runtime_init.js';
export {
    executeInstructionsOnCpuHeap,
    writeInputsToCpuHeap,
    registerCpuProcessHandler,
    readMwnBig,
    writeMwnBig
} from './engine/CpuGraphInterpreter.js';
export {
    FIB_I32,
    GoldenIntRNG,
    goldenSigmoidFraction,
    goldenSigmoidSample,
    GOLAY_CODE_LENGTH,
    GOLAY_MESSAGE_BITS,
    GOLAY_PARITY_ROWS,
    GOLAY_PARITY_COLS,
    popcount32,
    encodeGolay24Word,
    computeGolay24Syndrome,
    golayWordToBits,
    bitsToGolayWord,
    decodeGolay24ConstTime,
    createGolayClassCodebook,
    sha256Hex
} from './codec/GoldenGolay24.js';
export {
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
export * from './engine/GoldenCoreRns7.js';
export * from './engine/NumerakCpuSimd.js';
export * from './engine/GoldenSubductiveDiffusionAndPlanner.js';
export * from './crypto/GoldenRandom.js';
export * from './crypto/GoldenFHEMinimal.js';
export * from './crypto/GoldenFHEMinimalWebGPU.js';
export * from './crypto/GoldenRingLWEAndCommitments.js';
export * from './crypto/GoldenIntegerLadderKEM.js';
export * from './crypto/GoldenTransportChannel.js';
export * from './crypto/GoldenHomomorphicArithmetic.js';
export * from './crypto/GoldenSymbolicShiftHE.js';
export * from './crypto/GoldenHE128.js';
export * from './crypto/GoldenCryptoWorkerPool.js';
export * from './crypto/GoldenFHEPipeline.js';
export {
  FHE_NOISE_STATUS,
  FheExpr,
  FheProgramContext,
  defineFheProgram
} from './crypto/sdk/FheCompiler.js';
export { createFheClient } from './crypto/sdk/FheClient.js';
export { createFheHost } from './crypto/sdk/FheHost.js';
export {
  FheType,
  serializeEvalKeyBundle,
  deserializeEvalKeyBundle,
  serializeInputPackage,
  deserializeInputPackage,
  serializeResultPackage,
  deserializeResultPackage,
  serializeChunkFrame,
  deserializeChunkFrame,
  serializeProgramBundle,
  deserializeProgramBundle
} from './crypto/sdk/FheSchemaAndCodec.js';
export * from './crypto/sdk/FheThresholdPrimitives.js';
export * from './crypto/sdk/FheBlindTapePrimitives.js';
export * from './crypto/sdk/ZkLatticePrimitives.js';
export * from './crypto/sdk/ZkFriPrimitives.js';
export * from './math/GAdicHenselDixonSolver.js';
export * from './math/GoldenSmoothnessAndDiscreteLog.js';
export * from './math/GoldenGTowerCurveDLP.js';
export * from './math/GoldenFactorialTowerSmoothnessAnalyzer.js';
export * from './math/GoldenMetaScalingEngine.js';
export * from './math/GoldenAutoScalingECCCracker.js';
export * from './deep_learning/GoldenYosysVerilogFrontend.js';
export * from './deep_learning/GoldenKernelAxisExtractor.js';
export * from './deep_learning/GoldenMultiscaleGolayTileCache.js';
export * from './deep_learning/GoldenIntervalAndTileSweepWebGPU.js';
export * from './deep_learning/GoldenVerilogVcdAndCert.js';
export * from './deep_learning/GoldenTileDetanglerAndUpsert.js';
export * from './deep_learning/GoldenCompositionalTiledSMT.js';
export * from './deep_learning/GoldenSmtLocalDevTools.js';
export * from './deep_learning/GoldenSmtOptimizationUpgrades.js';
export * from './deep_learning/GoldenCircuitDiffusionEngine.js';
export * from './deep_learning/GoldenHardwareIntentDSL.js';
export * from './deep_learning/GoldenCryptoMetaScaledSmtFoldIn.js';
export * from './deep_learning/GoldenTiledEnergyManifoldStack.js';
export * from './deep_learning/GoldenEnergyBasedTiledTransformerWebGPU.js';
export * from './deep_learning/GoldenSyntaxNeuralIRAndDiffusedGrammarSMT.js';
export * from './deep_learning/GoldenGeneralSeq2SeqEnergyPipelineWebGPU.js';
