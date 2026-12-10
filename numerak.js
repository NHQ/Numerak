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
    selectOptimalKSMultiplier,
    selectHarmonicSieveParams,
    buildHarmonicFactorBase,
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
export * from './math/GAdicHenselDixonSolver.js';
export * from './math/GoldenSmoothnessAndDiscreteLog.js';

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
// processRegistry.register('MWNFPSquareIdentitySProcess', MWNFPSquareIdentitySProcess);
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

export class NumerakGraph {
    constructor(options = { limbCount: 8, fpBits: 128 }) {
        this.nodes = [];
        this.nodeCounter = 0;
        this.constants = {};
        this.options = options;
        this.limbs_per_mwn = options.limbCount;
    }

    _generateNodeId(prefix) {
        return `${prefix}_${this.nodeCounter++}`;
    }

    addNode(process, inputs, params = {}) {
        const nodeId = this._generateNodeId(process);
        const resolvedInputs = inputs.map(i => this._resolveId(i));
        this.nodes.push({ id: nodeId, process, inputs: resolvedInputs, outputs: `${nodeId}_out`, params });
        return new TensorRef(`${nodeId}_out`);
    }

    _resolveId(tensor) {
        if (tensor instanceof TensorRef) return tensor.id;
        if (typeof tensor === 'string') return tensor;
        
        // Handle raw Numbers or BigInts as constants
        if (typeof tensor === 'number' || typeof tensor === 'bigint') {
            const id = `const_${this.nodeCounter++}`;
            this.constants[id] = BigInt(tensor);
            return id;
        }
        
        // Handle contiguous arrays of BigInts as a single constant tensor
        if (Array.isArray(tensor)) {
            const id = `const_tensor_${this.nodeCounter++}`;
            this.constants[id] = tensor.map(t => BigInt(t));
            return id;
        }
        throw new Error(`Invalid tensor input: ${typeof tensor}. Expected TensorRef, String, Number, or BigInt.`);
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
            if (this.constants[targetId]) {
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

        const optimizedGraph = new NumerakGraph(this.options);
        optimizedGraph.nodes = this.nodes.filter(n => requiredNodeIds.has(n.id));
        
        for (const [k, v] of Object.entries(this.constants)) {
            if (requiredConstants.has(k)) {
                optimizedGraph.constants[k] = v;
            }
        }
        
        optimizedGraph.nodeCounter = this.nodeCounter;
        return optimizedGraph;
    }

    add(tensorA, tensorB, size = 1) {
        const nodeId = this._generateNodeId('add');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this.nodes.push({ id: nodeId, process: 'MWNAddProcess', inputs: [idA, idB], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    subtract(tensorA, tensorB, size = 1) {
        const nodeId = this._generateNodeId('subtract');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this.nodes.push({ id: nodeId, process: 'MWNSubtractProcess', inputs: [idA, idB], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    mul(tensorA, tensorB, size = 1) {
        const nodeId = this._generateNodeId('mul');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this.nodes.push({ id: nodeId, process: 'MWNMultiplyProcess', inputs: [idA, idB], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    lucasMultiply(tensorA, tensorB, options = {}) {
        const nodeId = this._generateNodeId('lucasMultiply');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        const maxBins = options.maxBins || (this.options.limbCount * 32) || 1024;
        this.nodes.push({ 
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
        this.nodes.push({ id: nodeId, process: 'MWNDivideProcess', inputs: [idA, idB], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    lucasDivide(tensorA, tensorB, options = {}) {
        const nodeId = this._generateNodeId('lucasDivide');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        const maxBins = options.maxBins || (this.options.limbCount * 32) || 1024;
        this.nodes.push({ 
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

        this.nodes.push({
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

        this.nodes.push({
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

        this.nodes.push({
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
        if (!this.options.goldenContext) {
            const fpBits = this.options.fpBits || 128;
            const adapter = new AstrolargeFixedPointAdapter({ precision: fpBits });
            adapter.setGoldenContext();
            this.options.goldenContext = {
                phi: adapter.PHI_FIXED,
                log2Phi: adapter.LOG2_PHI_FIXED,
                invLog2Phi: adapter.INV_LOG2_PHI_FIXED,
                c: adapter.C_QBITS_OFFSET_FIXED,
                delta: adapter.DELTA_FIXED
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
        const fpBits = this.options.fpBits || 128;
        const fpLimbs = Math.floor(fpBits / 32);

        // USE GLOG! USE THE ENGINE!
        let idGLog;
        if (tensorGLog) {
            idGLog = this._resolveId(tensorGLog);
        } else {
            this._ensureGoldenGraphConstants();
            const gc = this.options.goldenContext;
            const shiftVal = 1n << BigInt(fpBits);
            const idShift = this._resolveId(this.tensor(shiftVal));
            const idInputFP = this.mul(idInput, idShift);

            const idC = this._resolveId(this.tensor(gc.c));
            const idDummy = this._resolveId(this.tensor(0n));

            const idLog2 = this.fpLog2(idInputFP, idDummy);
            const idLogPhi = gc.invLog2Phi
                ? this.fpMultiply(idLog2, this._resolveId(this.tensor(gc.invLog2Phi)))
                : this.fpDivide(idLog2, this._resolveId(this.tensor(gc.log2Phi)));
            idGLog = this.sub(idLogPhi, idC);
        }

        let deltaScaled = options.delta_scaled;
        if (deltaScaled === undefined) {
            this._ensureGoldenGraphConstants();
            const gc = this.options.goldenContext;
            const rawDelta = typeof gc.delta === 'bigint' ? gc.delta : deriveGoldenDiscriminant(fpBits);
            deltaScaled = Number((rawDelta >> BigInt(Math.max(0, fpBits - 32))) & 0xFFFFFFFFn);
        } else if (typeof deltaScaled === 'bigint') {
            deltaScaled = Number((deltaScaled >> BigInt(Math.max(0, fpBits - 32))) & 0xFFFFFFFFn);
        } else if (deltaScaled && deltaScaled.ref) {
            this._ensureGoldenGraphConstants();
            const gc = this.options.goldenContext;
            const rawDelta = typeof gc.delta === 'bigint' ? gc.delta : deriveGoldenDiscriminant(fpBits);
            deltaScaled = Number((rawDelta >> BigInt(Math.max(0, fpBits - 32))) & 0xFFFFFFFFn);
        }

        this.nodes.push({
            id: nodeId,
            process: 'golden_matrix_transform',
            inputs: [idInput, idGLog],
            outputs: `${nodeId}_out`,
            params: { ...options, maxBins, delta_scaled: deltaScaled, fp_limbs: fpLimbs }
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
        const fpBits = this.options.fpBits || 128;
        const fpLimbs = Math.floor(fpBits / 32);

        // USE GLOG! USE THE ENGINE!
        let idGLog;
        if (tensorGLog) {
            idGLog = this._resolveId(tensorGLog);
        } else {
            this._ensureGoldenGraphConstants();
            const gc = this.options.goldenContext;
            const shiftVal = 1n << BigInt(fpBits);
            const idShift = this._resolveId(this.tensor(shiftVal));
            const idInputFP = this.mul(idInput, idShift);

            const idC = this._resolveId(this.tensor(gc.c));
            const idDummy = this._resolveId(this.tensor(0n));

            const idLog2 = this.fpLog2(idInputFP, idDummy);
            const idLogPhi = gc.invLog2Phi
                ? this.fpMultiply(idLog2, this._resolveId(this.tensor(gc.invLog2Phi)))
                : this.fpDivide(idLog2, this._resolveId(this.tensor(gc.log2Phi)));
            idGLog = this.sub(idLogPhi, idC);
        }

        let deltaScaled = options.delta_scaled;
        if (deltaScaled === undefined) {
            this._ensureGoldenGraphConstants();
            const gc = this.options.goldenContext;
            const rawDelta = typeof gc.delta === 'bigint' ? gc.delta : deriveGoldenDiscriminant(fpBits);
            deltaScaled = Number((rawDelta >> BigInt(Math.max(0, fpBits - 32))) & 0xFFFFFFFFn);
        } else if (typeof deltaScaled === 'bigint') {
            deltaScaled = Number((deltaScaled >> BigInt(Math.max(0, fpBits - 32))) & 0xFFFFFFFFn);
        } else if (deltaScaled && deltaScaled.ref) {
            this._ensureGoldenGraphConstants();
            const gc = this.options.goldenContext;
            const rawDelta = typeof gc.delta === 'bigint' ? gc.delta : deriveGoldenDiscriminant(fpBits);
            deltaScaled = Number((rawDelta >> BigInt(Math.max(0, fpBits - 32))) & 0xFFFFFFFFn);
        }

        this.nodes.push({
            id: nodeId,
            process: 'lucas_matrix_transform',
            inputs: [idInput, idGLog],
            outputs: `${nodeId}_out`,
            params: { ...options, maxBins, delta_scaled: deltaScaled, fp_limbs: fpLimbs }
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

        this.nodes.push({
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

        this.nodes.push({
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

        this.nodes.push({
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
        this.nodes.push({ id: nodeId, process: 'MWNFPRoundProcess', inputs: [idA], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    fpFloor(tensorA) {
        const nodeId = this._generateNodeId('fpFloor');
        const idA = this._resolveId(tensorA);
        this.nodes.push({ id: nodeId, process: 'MWNFPFloorProcess', inputs: [idA], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    fpCeil(tensorA) {
        const nodeId = this._generateNodeId('fpCeil');
        const idA = this._resolveId(tensorA);
        this.nodes.push({ id: nodeId, process: 'MWNFPCeilProcess', inputs: [idA], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    fpLog2(tensorA, invLn2Node) {
        const nodeId = this._generateNodeId('fpLog2');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(invLn2Node);
        this.nodes.push({ id: nodeId, process: 'MWNFPLog2Process', inputs: [idA, idB], outputs: `${nodeId}_out` });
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
        this.nodes.push({ 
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
        this.nodes.push({ 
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
        this.nodes.push({ 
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
        this.nodes.push({ id: nodeId, process: 'MWNFPMultiplyProcess', inputs: [idA, idB], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    fpSquare(tensorA, size = 1) {
        const nodeId = this._generateNodeId('fpSquare');
        const idA = this._resolveId(tensorA);
        this.nodes.push({ id: nodeId, process: 'MWNFPSquareIdentitySProcess', inputs: [idA], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    fpDivide(tensorA, tensorB, size = 1, size_B = 1) {
        const nodeId = this._generateNodeId('fpDivide');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this.nodes.push({ id: nodeId, process: 'MWNFPDivideProcess', inputs: [idA, idB], outputs: `${nodeId}_out`, params: { size, size_B } });
        return new TensorRef(`${nodeId}_out`);
    }

    fpExp2(tensorA, ln2Fp) {
        const nodeId = this._generateNodeId('fpExp2');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(ln2Fp);
        this.nodes.push({ id: nodeId, process: 'MWNFPExp2Process', inputs: [idA, idB], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    sub(tensorA, tensorB, size = 1) {
        return this.subtract(tensorA, tensorB, size);
    }

    min(tensorA, tensorB, size = 1) {
        const nodeId = this._generateNodeId('min');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this.nodes.push({ id: nodeId, process: 'MWNMinProcess', inputs: [idA, idB], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    max(tensorA, tensorB, size = 1) {
        const nodeId = this._generateNodeId('max');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this.nodes.push({ id: nodeId, process: 'MWNMaxProcess', inputs: [idA, idB], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    msb(tensorA, size = 1) {
        const nodeId = this._generateNodeId('msb');
        const idA = this._resolveId(tensorA);
        this.nodes.push({ id: nodeId, process: 'MWNMsbProcess', inputs: [idA], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    lsb(tensorA, size = 1) {
        const nodeId = this._generateNodeId('lsb');
        const idA = this._resolveId(tensorA);
        this.nodes.push({ id: nodeId, process: 'MWNLsbProcess', inputs: [idA], outputs: `${nodeId}_out`, params: { size } });
        return new TensorRef(`${nodeId}_out`);
    }

    gModMultiply(tensorA, tensorB, tensorMod) {
        const nodeId = this._generateNodeId('modMultiply');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        const idC = this._resolveId(tensorMod);
        this.nodes.push({ id: nodeId, process: 'MWNModMultiplyProcess', inputs: [idA, idB, idC], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    modMultiply(tensorA, tensorB, modulus) {
        const nodeId = this._generateNodeId('modMultiply');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        const idC = this._resolveId(modulus);
        this.nodes.push({ id: nodeId, process: 'MWNModMultiplyProcess', inputs: [idA, idB, idC], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    modExp(base, exponent, modulus) {
        const nodeId = this._generateNodeId('modExp');
        const idA = this._resolveId(base);
        const idB = this._resolveId(exponent);
        const idC = this._resolveId(modulus);
        this.nodes.push({ id: nodeId, process: 'MWNModExpProcess', inputs: [idA, idB, idC], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    fpDynamicExpScale(nVal, ratio, offset, ln2Fp) {
        const nodeId = this._generateNodeId('fpDynamicExpScale');
        const idA = this._resolveId(nVal);
        const idB = this._resolveId(ratio);
        const idC = this._resolveId(offset);
        const idD = this._resolveId(ln2Fp);
        this.nodes.push({ id: nodeId, process: 'MWNFPDynamicExpScaleProcess', inputs: [idA, idB, idC, idD], outputs: `${nodeId}_out` });
        return new TensorRef(`${nodeId}_out`);
    }

    // --- PBA Deep Learning Macros ---

    pbaMatMul(tensorA, tensorB, rows, cols, inner) {
        const nodeId = this._generateNodeId('pbaMatMul');
        const idA = this._resolveId(tensorA);
        const idB = this._resolveId(tensorB);
        this.nodes.push({ 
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
        this.nodes.push({ id: nodeId, process: 'PbaReLUProcess', inputs: [idA], outputs: `${nodeId}_out`, params: { numElements } });
        return new TensorRef(`${nodeId}_out`);
    }

    pbaAlgebraicSoftmax(tensorScores, seqLength = 1) {
        const nodeId = this._generateNodeId('pbaAlgebraicSoftmax');
        const idA = this._resolveId(tensorScores);
        this.nodes.push({ id: nodeId, process: 'PbaAlgebraicSoftmaxProcess', inputs: [idA], outputs: `${nodeId}_out`, params: { seqLength } });
        return new TensorRef(`${nodeId}_out`);
    }

    pbaZeckendorfDiv(tensorNumerator, tensorDenominator, numElements = 1) {
        const nodeId = this._generateNodeId('pbaZeckendorfDiv');
        const idA = this._resolveId(tensorNumerator);
        const idB = this._resolveId(tensorDenominator);
        this.nodes.push({ id: nodeId, process: 'PbaZeckendorfDivProcess', inputs: [idA, idB], outputs: `${nodeId}_out`, params: { numElements } });
        return new TensorRef(`${nodeId}_out`);
    }

    fibonacciEntropyDecode(packedStream, bitOffsets, symbolCount = 8, maxBits = 256, streamWords = 8) {
        const nodeId = this._generateNodeId('fibEntropyDecode');
        const idStream = this._resolveId(packedStream);
        const idOffsets = this._resolveId(bitOffsets);
        this.nodes.push({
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
        this.nodes.push({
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
        this.nodes.push({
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
        this.nodes.push({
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
        // Requires AFP precision injected or defaults to 128-bit shift if not available via global
        const one_fp = 1n << 128n; // Assuming FP_BITS = 128
        let result = one_fp;
        let term = x;
        result = this.add(result, term);
        
        for (let i = 2; i <= terms; i++) {
            term = this.fpMultiply(term, x);
            const i_fp = BigInt(i) << 128n;
            term = this.fpDivide(term, i_fp);
            result = this.add(result, term);
        }
        return result;
    }

    fpTaylorExp2(x, terms = 15) {
        // 2^x = e^{x \ln(2)}
        const ln2_fp = 235865763225513294137944142764154484399n; // ln(2) * 2^128
        const x_ln2 = this.fpMultiply(x, ln2_fp);
        return this.fpTaylorExp(x_ln2, terms);
    }
    
    // Explicit macro to inject contiguous data structures
    tensor(array_of_bigints) {
        return new TensorRef(this._resolveId(array_of_bigints));
    }
    
    // Allows users to inject external data pointers (e.g. 'fuzz_a')
    input(external_id) {
        return new TensorRef(external_id);
    }
}

export class Numerak {
    static async compute(runtime, graph, dataInputs = {}, batchSize = 1, targetRef = null) {
        const p1 = performance.now();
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
                out.push({
                    [outRef]: single_result,
                    results: single_result
                });
            }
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
                        const limbCount = engine.compiler.options.limbCount;
                        const finalData = heap.slice(finalIndex * limbCount, (finalIndex + 1) * limbCount);
                        // Attach the full heap for debugging
                        finalData.fullHeap = heap;
                        finalData.heapMap = map;
                        finalData.instructions = result.instructions;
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
