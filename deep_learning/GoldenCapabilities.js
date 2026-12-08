/**
 * GoldenCapabilities: Zero-dependency shared definitions for Numerak's monotone
 * positive capability join-semilattice (`POSITIVE_CAPABILITIES`) and strict
 * Kleene-3 verification verdict lattice (`KLEENE3`).
 *
 * Extracted so domain-agnostic solver/IR modules (`GoldenSolverIR.js`,
 * `GoldenProcessSpec.js`, `GoldenNeuralQCSPBridge.js`) share identical canonical
 * symbols (`===`) without pulling in heavy compiler or domain modules.
 */

export const POSITIVE_CAPABILITIES = Object.freeze({
    CORE_K3: 'core_k3',
    GLOAT_UNIFORM_252: 'gloat_uniform_252',
    GLOAT_UNIFORM_256_COMPAT: 'gloat_uniform_256_compat',
    GLOAT_SUPER: 'gloat_super',
    MWN_GLOG: 'mwn_glog',
    CASSINI_ROTOR: 'cassini_rotor',
    FIB_SUBDUCT: 'fib_subduct',
    FIXPOINT_FUEL: 'fixpoint_fuel',
    SYM_BITMASK: 'sym_bitmask',
    HISTORY_EXACT: 'history_exact',
    WGSL_LOWER: 'wgsl_lower',
    B_PHI_LOGIC: 'b_phi_logic',
    PAWS_GLOAT252: 'paws_gloat252',
    BAND_CDCL_GLOAT252: 'band_cdcl_gloat252',
    CONFLICT_DIRECTED_QCSP: 'conflict_directed_qcsp',
    SELF_TUNING_META_QCSP: 'self_tuning_meta_qcsp'
});

export const KLEENE3 = Object.freeze({
    CONFIRMED: 'CONFIRMED',
    INCONCLUSIVE: 'INCONCLUSIVE',
    REFUTED: 'REFUTED'
});
