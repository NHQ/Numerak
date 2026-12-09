export const UNIFICATION_ROWS = [
  {
    channel: 'Fortran / C++ / CUDA',
    role: 'Forward array execution',
    forward: { state: 'yes', text: 'Compiled loops' },
    invert: { state: 'no', text: 'Forward-only' },
    conserve: { state: 'partial', text: 'IEEE-754 float drift' },
    optimize: { state: 'partial', text: 'Local smooth gradients' },
    verify: { state: 'no', text: 'Sampled tests only' },
  },
  {
    channel: 'SMT & SAT Provers',
    role: 'Discrete formal logic',
    forward: { state: 'no', text: 'Symbolic overhead' },
    invert: { state: 'partial', text: 'Discrete gates' },
    conserve: { state: 'partial', text: 'Slow dense rationals' },
    optimize: { state: 'no', text: 'Stalls on multimodal' },
    verify: { state: 'yes', text: 'Exact counterexamples' },
  },
  {
    channel: 'MIP & Convex Solvers',
    role: 'Relaxed math programming',
    forward: { state: 'no', text: 'Declarative only' },
    invert: { state: 'partial', text: 'Linear / convex' },
    conserve: { state: 'partial', text: '1e-6 float tolerances' },
    optimize: { state: 'yes', text: 'Branch-and-cut LP' },
    verify: { state: 'no', text: 'No bit-exact proof' },
  },
  {
    channel: 'Prolog & CLP Engines',
    role: 'Relational unification',
    forward: { state: 'no', text: 'Heap-tree traversal' },
    invert: { state: 'yes', text: 'Relational bindings' },
    conserve: { state: 'partial', text: 'Small finite domains' },
    optimize: { state: 'partial', text: 'Sequential search' },
    verify: { state: 'partial', text: 'Bounded depth' },
  },
  {
    channel: 'Unified GPU Runtime',
    role: 'Pure native cloud GPU',
    isNumerak: true,
    forward: { state: 'numerak', text: 'Parallel GPU megakernels' },
    invert: { state: 'numerak', text: 'Symmetric ports · DynamicRange' },
    conserve: { state: 'numerak', text: 'Arbitrary precision · 0 drift' },
    optimize: { state: 'numerak', text: 'Linear Theta(M) · non-crossing' },
    verify: { state: 'numerak', text: 'Exact proof + floor bound' },
  },
]

export const WORKLOAD_DOMAINS = [
  {
    title: 'Chips, Silicon & RTL Verification',
    methods: 'verify · solve · certify',
    detail:
      'Prove datapath refactors bit-identical across 100% of input vectors, extract minimal multi-cycle arbiter failure traces, and detect unknown-state propagation hazards prior to tape-out.',
  },
  {
    title: 'VLSI, Multi-Layer PCB & Interconnects',
    methods: 'optimize · certify · step',
    detail:
      'Route dense chip, package, and multi-layer board nets in linear Theta(M) time — separating crossing signal lanes across overpass and underpass layers to cut wirelength, via count, and crosstalk.',
  },
  {
    title: 'Quantum Circuit & Qubit Routing',
    methods: 'optimize · verify · certify',
    detail:
      'Untangle logical wire crossovers across planar superconducting or neutral-atom qubit topologies, eliminating redundant SWAP-gate insertions and minimizing two-qubit decoherence depth.',
  },
  {
    title: 'Automated Debugging & Fault Pre-Images',
    methods: 'verify · solve',
    detail:
      'Execute existing functions backwards from crashes, assertion trips, or numerical discrepancies — using DynamicRange domains to locate triggering inputs even outside expected operating bounds.',
  },
  {
    title: 'Power Flow & Switching Electronics',
    methods: 'solve · verify · optimize',
    detail:
      'Unify discrete breaker or transistor switching with arbitrarily precise conservation laws and adaptive DynamicRange load envelopes on ill-conditioned grids to uncover N-1 contingency overloads.',
  },
  {
    title: 'Logistics, Fleet & Scale-Free Tour Routing',
    methods: 'optimize · step · certify',
    detail:
      'Solve massive multi-stop tour routing, time windows, and capacity exclusions in linear Theta(M) scaling across cloud GPUs, backed by certified global optimality floor bounds.',
  },
  {
    title: 'Collision-Free Robotics, AGVs & Toolpaths',
    methods: 'optimize · step · verify',
    detail:
      'Synthesize topologically unknotted, non-intersecting warehouse AGV, drone-swarm, and 5-axis CNC trajectories with O(1) live obstacle and rush-order re-planning.',
  },
  {
    title: 'Continuous Control & Dynamic Ranges',
    methods: 'compile · step · optimize',
    detail:
      'Steer mixed discrete-continuous plants across multi-step horizons with DynamicRange axes that automatically slide outward to capture unknown regimes and zoom inward onto equilibria.',
  },
  {
    title: 'Strategic Games & Adversarial Planning',
    methods: 'step · optimize · verify',
    detail:
      'Evaluate multi-turn state transitions, minimax contingencies, tactical board states, and counter-strategies against optimal, greedy, or stochastic opponents.',
  },
]

export const BENCHMARK_PROBLEM_SPACES = [
  {
    id: 'all',
    label: 'All Problem Spaces (10)',
    note: 'Complete 4.3-minute (257.8s) multi-domain torture gauntlet comparing compiled -O3 IEEE-754 real64 baselines against the unified pure-integer & cloud GPU runtime.',
  },
  {
    id: 'silicon',
    label: 'Silicon & RTL Verification',
    note: 'Hierarchical multi-master bus arbiter cones up to 2,400 wires, 768-wire parity XOR datapaths, and exhaustive 262,144-vector DSP equivalence miters.',
  },
  {
    id: 'routing',
    label: 'VLSI & Multi-Layer Routing',
    note: '64-wire x 32-track twisted interconnect routing under high-cost field-oracle budgets plus 500 live O(1) corridor-block route splices.',
  },
  {
    id: 'sat_csp',
    label: 'SAT & Register Allocation',
    note: 'Permuted Pigeonhole PHP(8,7..10,9) exact UNSAT proofs, 24 phase-transition 3-SAT instances (m/n = 4.267 up to 256 vars / 1,092 clauses), and dense 64x5 register-allocation graphs.',
  },
  {
    id: 'power_control',
    label: 'Power Grids & Dynamic Ranges',
    note: '25 severely ill-conditioned 10..18-bus Hilbert nodal conservation networks (kappa > 1e25) and 16 blind out-of-bounds inverse targets up to +-215 from an initial [0, 8] window.',
  },
]

export const BENCHMARK_LANGUAGE_SPACES = [
  {
    id: 'fortran2018',
    label: 'Fortran 2018 (-O3 -mcpu=native)',
    note: 'Direct head-to-head execution against compiled gfortran -O3 -mcpu=native -std=f2018 IEEE-754 real64 solvers (CDCL, ProbSAT, SA+2-Opt, Min-Conflicts, dgesv LU, and DSP subroutines).',
  },
  {
    id: 'cpp_solvers',
    label: 'C / C++ & Compiled Solvers',
    note: 'Workloads representative of native -O3 compiled float-activity CDCL, local-search CSP heuristics, and simulated-annealing optimizers on combinatorial and non-convex spaces.',
  },
  {
    id: 'verilog_eda',
    label: 'SystemVerilog & Hardware EDA',
    note: 'Pre-tapeout RTL equivalence miters, multi-master arbiter deadlock cones, parity datapaths, and multi-layer overpass/underpass wire routing.',
  },
  {
    id: 'python_control',
    label: 'Python & Numerical Control',
    note: 'Ill-conditioned linear conservation systems where float64 LAPACK/dgesv collapses, blind out-of-bounds parameter identification, and O(1) live state perturbations.',
  },
]

export const BENCHMARK_TRACKS = [
  {
    id: 'silicon-cones',
    workload: 'Hierarchical Multi-Master Arbiter Cones',
    scale: '8 instances · 1,200 to 2,400 wires · up to 10,126 clauses',
    method: 'verify',
    problemSpace: 'silicon',
    languages: ['fortran2018', 'cpp_solvers', 'verilog_eda'],
    baseline: '0 / 8 solved · 28.81s timeout (monolithic float64 CDCL)',
    runtime: '8 / 8 proved UNSAT · 3.4 ms total',
    advantage: '8,445x+ faster',
  },
  {
    id: 'parity-circuits',
    workload: '4-Regular Cryptographic Parity XOR Circuits',
    scale: '4 scales (128..384 nodes) · up to 768 wires & 3,072 clauses',
    method: 'verify',
    problemSpace: 'silicon',
    languages: ['fortran2018', 'cpp_solvers', 'verilog_eda'],
    baseline: '0 / 4 solved · 15.20s timeout (2.05M CDCL conflicts)',
    runtime: '4 / 4 proved UNSAT · 6.31 ms total (~1.6 ms at 768w)',
    advantage: '2,406x+ faster',
  },
  {
    id: 'dsp-miter',
    workload: '18-Bit Pipelined DSP Clamp-MAC Equivalence Miter',
    scale: '262,144 input vectors · 0.017% corner-case rounding fault',
    method: 'verify · certify',
    problemSpace: 'silicon',
    languages: ['fortran2018', 'verilog_eda'],
    baseline: 'Slips random test sampling (46 / 262,144 vectors diverge)',
    runtime: 'Exact fault isolated + 100% UNSAT proof on fix in 0.51s',
    advantage: 'Bit-exact full-domain proof',
  },
  {
    id: 'register-csp',
    workload: 'Frustrated Chromatic Register-Allocation CSP',
    scale: '10 dense graphs · 64 nodes x 5 registers · ~518 exclusions',
    method: 'solve · optimize',
    problemSpace: 'sat_csp',
    languages: ['fortran2018', 'cpp_solvers'],
    baseline: '0 / 10 solved · 69.60s across 52.8M local-search steps',
    runtime: '10 / 10 CONFIRMED · 0.23s total (0 float ops)',
    advantage: '301x faster · 10/10 vs 0/10',
  },
  {
    id: 'pigeonhole-unsat',
    workload: 'Permuted Pigeonhole Principle Exact UNSAT Ladder',
    scale: '8 instances · PHP(8,7), 4x PHP(9,8), 3x PHP(10,9) (171v / 244c)',
    method: 'verify · solve',
    problemSpace: 'sat_csp',
    languages: ['fortran2018', 'cpp_solvers'],
    baseline: '8 / 8 UNSAT in 44.41s (PHP(10,9): 13.94s, 8.97s, 18.96s)',
    runtime: '8 / 8 UNSAT in 26.71s (PHP(10,9): 6.16s, 4.18s, 14.14s)',
    advantage: '1.66x overall · up to 2.26x on PHP(10,9)',
  },
  {
    id: 'critical-3sat',
    workload: 'Unplanted Phase-Transition Random 3-SAT Marathon',
    scale: '24 instances at m/n = 4.267 · N = 160, 210, 256 (1,092 clauses)',
    method: 'solve',
    problemSpace: 'sat_csp',
    languages: ['fortran2018', 'cpp_solvers'],
    baseline: 'CDCL 20 / 24 (9.1s, 4/8 at N=256) · ProbSAT 23 / 24',
    runtime: '24 / 24 CONFIRMED (100% solved) · 0.60s parallel GPU',
    advantage: '100% solve rate at phase transition',
  },
  {
    id: 'live-route-splices',
    workload: 'Live Incremental Corridor-Block Route Splices',
    scale: '500 sequential mid-run track perturbations on 64-wire bus',
    method: 'step',
    problemSpace: 'routing',
    languages: ['fortran2018', 'verilog_eda', 'python_control'],
    baseline: '23.28s (incremental simulated-annealing re-solve)',
    runtime: '0.887s total · 500 / 500 CONFIRMED in O(1) local updates',
    advantage: '26.3x faster O(1) live splice',
  },
  {
    id: 'vlsi-routing-64',
    workload: '64-Wire Multi-Layer Interconnect & Qubit Routing',
    scale: '12 twisted bus topologies · 64 nets x 32 tracks',
    method: 'optimize · certify',
    problemSpace: 'routing',
    languages: ['fortran2018', 'cpp_solvers', 'verilog_eda'],
    baseline: '1,200,000 SA+2-Opt oracle evals/bus (14.4M total evals)',
    runtime: '156 batch evals/bus · 97.3% crossover-free + floor bound',
    advantage: '7,692x fewer field-oracle evals',
  },
  {
    id: 'dynamic-range-blind',
    workload: 'Blind Out-of-Bounds Multi-Scale Inverse Discovery',
    scale: '16 nonlinear + integer targets at +-215 from initial [0, 8] box',
    method: 'solve · optimize',
    problemSpace: 'power_control',
    languages: ['fortran2018', 'python_control'],
    baseline: '22.4M random-walk SA evaluations (1.4M evals/target)',
    runtime: '16 / 16 CONFIRMED in 160 batch evals/target · 0.0201 L2 err',
    advantage: '8,750x fewer evals · 0.0201 L2 err',
  },
  {
    id: 'hilbert-grids',
    workload: 'Ill-Conditioned Nodal Power-Grid Conservation',
    scale: '25 contingency vectors · 10, 12, 14, 16, 18 buses (kappa > 1e25)',
    method: 'solve · certify',
    problemSpace: 'power_control',
    languages: ['fortran2018', 'cpp_solvers', 'python_control'],
    baseline: 'float64 LU collapses at m >= 14 (max error 1.94e+2)',
    runtime: '25 / 25 exact rational solutions · 0 drift in 10 ms total',
    advantage: 'Zero numerical drift at kappa > 1e25',
  },
]

export const SIX_METHODS = [
  {
    id: 'compile',
    index: '01',
    name: 'compile',
    purpose:
      'Lifts an isolated host function, numerical subroutine, RTL module, or Process/Game DSL spec into a GPU-resident kernel with symmetric ports and adaptive DynamicRange axes (zero shader recompilation during live range adaptation).',
    modulation:
      'Linear vs. periodic topology · static vs. DynamicRange domains · symmetric port bindings',
  },
  {
    id: 'solve',
    index: '02',
    name: 'solve',
    purpose:
      'Resolves logical constraints and arbitrarily precise conservation equations — executing forward, backwards from pinned outputs (y -> x), or sideways with DynamicRange domains that automatically expand to capture out-of-window solutions.',
    modulation:
      'Pinned vs. free port sets · Bool / Int / BitVector / Rational / Range / DynamicRange domains · assumption literals',
  },
  {
    id: 'verify',
    index: '03',
    name: 'verify',
    purpose:
      'Proves safety and topological non-crossing invariants across the full domain, or solves backwards from failure states to concrete counterexamples and minimal multi-cycle traces.',
    modulation:
      'Single-routine assertion · two-program equivalence miter · multi-layer crossover audit · horizon depth + induction',
  },
  {
    id: 'optimize',
    index: '04',
    name: 'optimize',
    purpose:
      'Executes linear-time Theta(M) routing, placement, and non-convex inverse design across cloud GPUs — separating crossing trajectories across overpass/underpass layers, unknotting parity deadlocks, and zooming DynamicRange bounds.',
    modulation:
      'Maximize / minimize objective · non-crossing multi-layer isolation · DynamicRange zoom · niche frontier (top-k) · soft-collar margin',
  },
  {
    id: 'step',
    index: '05',
    name: 'step',
    purpose:
      'Advances stateful simulations, games, and control loops on warm GPU memory — supporting O(1) localized incremental perturbations for live route/obstacle splices and reverse planning from pinned future states.',
    modulation:
      'O(1) live perturbation splice · lookahead horizon H · pinned target_state · opponent policy (optimal, greedy, random)',
  },
  {
    id: 'certify',
    index: '06',
    name: 'certify',
    purpose:
      'Audits candidate solutions in zero-drift arithmetic, computes a linear-time Theta(M) global optimality floor bound proving exact proximity to the unknown global optimum without M-factorial search, and emits a SHA-256 provenance digest.',
    modulation:
      'Theta(M) global optimality floor · non-crossing audit · three-valued collar verdict (CONFIRMED | REFUTED | INCONCLUSIVE) · SHA-256 digest',
  },
]

export const HOST_LANGUAGES = [
  {
    id: 'python',
    label: 'Python',
    badge: 'AST Decorator',
    note: 'Decorate only the critical numerical, routing, or switching kernel. The surrounding Python service stays unchanged.',
    forwardTitle: 'dispatch_kernel.py',
    forwardCode: `import numerak

@numerak.kernel
def dispatch_flow(gen_a, gen_b, tie_on, gain):
    raw = gen_a * gain - gen_b
    flow = raw if tie_on else (gen_a - gen_b)
    loss = abs(gen_a - gen_b)
    return {"flow": flow, "loss": loss}`,
  },
  {
    id: 'fortran',
    label: 'Fortran 2018',
    badge: 'Zero Source Edits',
    note: 'Existing pure subroutines require zero edits. intent(in) and intent(out) act as symmetric bindable ports.',
    forwardTitle: 'dispatch_flow.f90',
    forwardCode: `pure subroutine dispatch_flow(gen_a, gen_b, tie_on, gain, flow, loss)
  use iso_fortran_env, only: int32
  integer(int32), intent(in)  :: gen_a, gen_b, gain
  logical,        intent(in)  :: tie_on
  integer(int32), intent(out) :: flow, loss
  integer(int32) :: raw

  raw  = gen_a * gain - gen_b
  flow = merge(raw, gen_a - gen_b, tie_on)
  loss = abs(gen_a - gen_b)
end subroutine dispatch_flow`,
  },
  {
    id: 'rust',
    label: 'Rust',
    badge: 'Proc-Macro AST',
    note: 'Captures the typed expression AST at compile time while keeping standard native Rust calls available.',
    forwardTitle: 'src/dispatch.rs',
    forwardCode: `use numerak::prelude::*;

#[numerak::kernel]
pub fn dispatch_flow(gen_a: i32, gen_b: i32, tie_on: bool, gain: i32) -> FlowOut {
    let raw = gen_a * gain - gen_b;
    let flow = if tie_on { raw } else { gen_a - gen_b };
    let loss = (gen_a - gen_b).abs();
    FlowOut { flow, loss }
}`,
  },
  {
    id: 'typescript',
    label: 'TypeScript',
    badge: 'Typed Cloud SDK',
    note: 'Dispatch isolated computational blocks from Node, Deno, or edge workers to parallel cloud GPUs.',
    forwardTitle: 'dispatchKernel.ts',
    forwardCode: `import { numerak } from "@numerak/sdk";

export const dispatchFlow = numerak.kernel(
  ({ genA, genB, tieOn, gain }) => {
    const raw = genA * gain - genB;
    const flow = tieOn ? raw : genA - genB;
    const loss = Math.abs(genA - genB);
    return { flow, loss };
  }
);`,
  },
  {
    id: 'dsl',
    label: 'Process DSL',
    badge: 'Native Grammar',
    note: 'Declarative process and game grammar with adaptive dynamic_range axes, invariants, soft collars, non-crossing constraints, and transitions.',
    forwardTitle: 'dispatch_flow.nmk',
    forwardCode: `process DispatchFlow {
  axis gen_a  linear dynamic_range(0, 16)
  axis gen_b  linear dynamic_range(0, 16)
  axis tie_on linear values(0, 1)

  let gain = 2
  let raw  = gen_a * gain - gen_b
  let flow = tie_on ? raw : (gen_a - gen_b)
  let loss = abs(gen_a - gen_b)

  invariant budget : gen_a + gen_b <= 64
  collar thermal   : abs(flow) <= 52
  objective 100 - loss
}`,
  },
]

export const METHOD_EXAMPLES = {
  compile: {
    heading: '01 · compile — GPU-Resident Kernels with Symmetric Ports & DynamicRange Axes',
    caption:
      'Compile once into warm GPU memory; DynamicRange axes slide, expand, and zoom online without shader recompilation.',
    calls: {
      python: `k = numerak.compile(dispatch_flow)
# Symmetric ports ready: gen_a, gen_b, tie_on, gain <-> flow, loss`,
      fortran: `k = numerak.compile_fortran(
    "dispatch_flow.f90",
    routine="dispatch_flow",
)`,
      rust: `let k = numerak::compile(dispatch_flow).build()?;`,
      typescript: `const k = await numerak.compile(dispatchFlow);`,
      dsl: `const k = await numerak.compileDSL(dispatchFlowDsl);`,
    },
    result: `{
  "sha256": "8f31c9a4e72d0b6195a0441c3c8e2b77d19f054a6c2e4109b8d721f0e3a4190c",
  "ports": ["gen_a", "gen_b", "tie_on", "gain", "flow", "loss"],
  "recompileOnRangeShift": false,
  "runtime": "CLOUD_GPU_WARM"
}`,
  },

  solve: {
    heading: '02 · solve — Full Inversion (y -> x), DynamicRange Discovery & Parameter Synthesis',
    caption:
      'Pin any subset of inputs and outputs; DynamicRange automatically slides outward when the true pre-image sits outside initial bounds, then zooms inward.',
    calls: {
      python: `# A. Invert (y -> x) with DynamicRange: initial [0, 8] auto-expands to gen_a=24
inv = numerak.solve(
    k,
    args={
        "gen_a": numerak.DynamicRange(0, 8),
        "gen_b": numerak.DynamicRange(0, 8),
        "tie_on": numerak.Bool(),
        "gain": 2,
    },
    returns={"flow": 36, "loss": 12},
)

# B. Sideways Calibration: pin inputs AND output, solve exact rational gain
cal = numerak.solve(
    k,
    args={"gen_a": 24, "gen_b": 12, "tie_on": True, "gain": numerak.Rational()},
    returns={"flow": 36},
)`,
      fortran: `// DynamicRange auto-slides outward from [0, 8] to capture gen_a=24, gen_b=12:
inv = numerak.solve(k, {
  given: { gain: 2, flow: 36, loss: 12 },
  find:  { gen_a: DynamicRange(0, 8), gen_b: DynamicRange(0, 8), tie_on: Bool() }
})

// Arbitrarily precise linear conservation (Ax = b, zero drift at kappa > 1e25):
nodal = numerak.solve(bus_matrix_A, injection_rhs_b, { domain: "rational" })`,
      rust: `let inv = numerak::solve(&k)
    .given(pins => pins.gain(2).flow(36).loss(12))
    .find(Unknowns {
        gen_a: Domain::dynamic_range(0.0, 8.0),
        gen_b: Domain::dynamic_range(0.0, 8.0),
        tie_on: Domain::bool(),
    })
    .run()?;`,
      typescript: `const inv = await numerak.solve(k, {
  args: {
    genA: numerak.dynamicRange(0, 8),
    genB: numerak.dynamicRange(0, 8),
    tieOn: numerak.bool(),
    gain: 2,
  },
  returns: { flow: 36, loss: 12 },
});`,
      dsl: `process InvertOutOfBounds {
  axis gen_a  linear int_dynamic_range(0, 8)
  axis gen_b  linear int_dynamic_range(0, 8)
  axis tie_on linear values(0, 1)

  let flow = tie_on ? (gen_a * 2 - gen_b) : (gen_a - gen_b)
  let loss = abs(gen_a - gen_b)

  invariant target_flow : flow == 36
  invariant target_loss : loss == 12
  objective 1
}`,
    },
    result: `{
  "verdict": "CONFIRMED",
  "status": "SAT",
  "witness": { "gen_a": 24, "gen_b": 12, "tie_on": true },
  "bounds": { "gen_a": [18, 26], "gen_b": [8, 16] },
  "calibration": { "gain": "2/1", "numericalDrift": 0 },
  "wallMs": 0.91
}`,
  },

  verify: {
    heading: '03 · verify — Fault Pre-Images, Equivalence Miters & Non-Crossing Audits',
    caption:
      'Modulate between single-kernel safety assertions, two-program equivalence miters, multi-layer wire-crossover audits, and inductive traces.',
    calls: {
      python: `# A. Fault Pre-Image: solve backwards from an overload violation (|flow| > 25)
bug = numerak.verify(
    k,
    args={"gen_a": numerak.Int(0, 15), "gen_b": numerak.Int(0, 15),
          "tie_on": numerak.Bool(), "gain": 2},
    invariant=lambda out: abs(out["flow"]) <= 25,
)

# B. Equivalence Miter: prove candidate kernel matches reference across 100% of inputs
diff = numerak.verify(
    dispatch_flow,
    rewritten_dispatch_flow,
    args={"gen_a": numerak.BV(6), "gen_b": numerak.BV(6),
          "tie_on": numerak.Bool(), "gain": 2},
)`,
      fortran: `diff = numerak.verify(
  "ref_dsp.f90::dsp_clamp_mac",
  "fast_dsp.f90::dsp_clamp_mac",
  { a: BV(6), b: BV(6), c: BV(6), mode: "equivalence" }
)`,
      rust: `let bug = numerak::verify(&k)
    .domain(DispatchArgs {
        gen_a: Domain::int(0, 15),
        gen_b: Domain::int(0, 15),
        tie_on: Domain::bool(),
        gain: Pin::val(2),
    })
    .invariant(|out| out.flow.abs() <= 25)
    .run()?;`,
      typescript: `const bug = await numerak.verify(k, {
  args: { genA: numerak.int(0, 15), genB: numerak.int(0, 15),
          tieOn: numerak.bool(), gain: 2 },
  invariant: (out) => Math.abs(out.flow) <= 25,
});`,
      dsl: `process OverloadPreImage {
  axis gen_a  linear range(0, 15)
  axis gen_b  linear range(0, 15)
  axis tie_on linear values(0, 1)

  let flow = tie_on ? (gen_a * 2 - gen_b) : (gen_a - gen_b)
  invariant overload_witness : abs(flow) > 25
  objective abs(flow)
}`,
    },
    result: `{
  "verdict": "REFUTED",
  "equivalentOrSafe": false,
  "counterexample": {
    "gen_a": 13,
    "gen_b": 0,
    "tie_on": true,
    "flow": 26
  },
  "exactProof": true,
  "wallMs": 1.12
}`,
  },

  optimize: {
    heading: '04 · optimize — Linear-Time Theta(M) Routing, Non-Crossing Isolation & Dynamic Zoom',
    caption:
      'Solve high-dimensional routing, VLSI/qubit layout, and inverse design in Theta(M) scaling with overpass/underpass crossover isolation and DynamicRange zoom.',
    calls: {
      python: `route = numerak.optimize(
    interconnect_bus,
    args={f"net_{i}": numerak.Int(0, 31) for i in range(64)},
    bias={"trim_v": numerak.DynamicRange(0.5, 2.5)},
    minimize=lambda nets, out: out["wirelength"] + out["vias"],
    non_crossing=True,
    collar=lambda _, out: out["crosstalk_db"] <= -42,
    top_k=3,
)`,
      fortran: `route = numerak.optimize(interconnect_f90, {
  find:        { nets: IntArray(64, 0, 31), trim_v: DynamicRange(0.5, 2.5) },
  nonCrossing: true,
  collar:      "crosstalk_db <= -42",
  minimize:    "wirelength + vias",
  topK:        3
})`,
      rust: `let route = numerak::optimize(&interconnect_bus)
    .nets(64, Domain::int(0, 31))
    .param("trim_v", Domain::dynamic_range(0.5, 2.5))
    .non_crossing(true)
    .collar(|_, out| out.crosstalk_db <= -42)
    .minimize(|_, out| out.wirelength + out.vias)
    .top_k(3)
    .run()?;`,
      typescript: `const route = await numerak.optimize(interconnectBus, {
  nets: numerak.intArray(64, 0, 31),
  trimV: numerak.dynamicRange(0.5, 2.5),
  nonCrossing: true,
  collar: (_inp, out) => out.crosstalkDb <= -42,
  minimize: (_inp, out) => out.wirelength + out.vias,
  topK: 3,
});`,
      dsl: `process MultiLayerInterconnect {
  axis net_0  linear range(0, 31)
  axis net_1  linear range(0, 31)
  axis trim_v linear dynamic_range(0.5, 2.5)

  forbid_equal net_0 net_1
  collar crosstalk : abs(net_0 - net_1) >= 2
  objective 200 - abs(net_0 - 11) - abs(net_1 - 10) - abs(trim_v - 3.45)
}`,
    },
    result: `{
  "verdict": "CONFIRMED",
  "complexity": "Theta(M)",
  "crossingsRemaining": 0,
  "bounds": { "trim_v": [3.31, 3.58] },
  "frontierCount": 3
}`,
  },

  step: {
    heading: '05 · step — O(1) Live Incremental Perturbations, Control Loops & Game Turns',
    caption:
      'Splice live rush orders, blocked corridors, or disturbance spikes in O(1) local operations on warm GPU memory, or plan multi-turn adversarial horizons.',
    calls: {
      python: `# A. O(1) Incremental Perturbation: splice a live corridor block in place
live = numerak.step(
    active_session,
    perturbation={"axis": "net_23", "value": 11},
)

# B. Multi-Turn Adversarial / Control Horizon from pinned target_state
plan = numerak.step(
    plant,
    state={"angle": 14, "vel": -3},
    controls={"u": numerak.DynamicRange(-4.0, 4.0)},
    horizon=6,
    opponent="optimal",
    target_state={"angle": 0, "vel": 0},
)`,
      fortran: `// O(1) localized perturbation update on warm GPU state (no global re-solve):
live = numerak.step(active_session, {
  perturbation: { axis: "net_23", value: 11 }
})

// Multi-step horizon control toward pinned equilibrium:
plan = numerak.step(plant_f90_kernel, {
  state: { angle: 14, vel: -3 }, controls: { u: DynamicRange(-4, 4) },
  horizon: 6, opponent: "optimal", targetState: { angle: 0, vel: 0 }
})`,
      rust: `let live = numerak::step(&active_session)
    .perturbation("net_23", 11)
    .run()?;`,
      typescript: `const live = await numerak.step(activeSession, {
  perturbation: { axis: "net_23", value: 11 },
});`,
      dsl: `game PlantDynamics {
  state angle = 14 domain(-16, 16)
  state vel   = -3 domain(-8, 8)
  max_turns 6
  opponent optimal

  axis u linear dynamic_range(-4, 4)
  transition vel   = vel + round(u)
  transition angle = angle + vel

  invariant envelope : abs(angle) <= 16
  terminal_win       : angle == 0 and vel == 0
  objective 32 - abs(angle) - abs(vel)
}`,
    },
    result: `{
  "verdict": "CONFIRMED",
  "updateComplexity": "O(1)",
  "nextAction": { "u": -2.0 },
  "nextState": { "angle": 9, "vel": -5 },
  "wallMs": 1.77
}`,
  },

  certify: {
    heading: '06 · certify — Theta(M) Global Optimality Floor Bound & SHA-256 Provenance Digest',
    caption:
      'Prove exact distance to the unknown global optimum in linear Theta(M) time without M-factorial enumeration, audit non-crossing isolation, and emit a SHA-256 digest.',
    calls: {
      python: `cert = numerak.certify(
    interconnect_bus,
    candidate=route.best_witness,
    optimality_floor=True,
    seal=True,
    export="verilog",
)`,
      fortran: `cert = numerak.certify(interconnect_f90, {
  candidate:       route.bestWitness,
  optimalityFloor: true,
  seal:            true
})`,
      rust: `let cert = numerak::certify(&interconnect_bus)
    .candidate(&route.best_witness)
    .optimality_floor(true)
    .seal(true)
    .run()?;`,
      typescript: `const cert = await numerak.certify(interconnectBus, {
  candidate: route.bestWitness,
  optimalityFloor: true,
  seal: true,
});`,
      dsl: `const cert = await numerak.certify(multiLayerKernel, {
  witness:         route.bestWitness,
  optimalityFloor: true,
  seal:            true,
});`,
    },
    result: `{
  "verdict": "CONFIRMED",
  "witnessCost": 10004.2,
  "globalOptimalityFloor": 10000.0,
  "certifiedOptimalityPct": 99.996,
  "hardViolations": 0,
  "floorComplexity": "Theta(M)",
  "sha256": "5e5532e8d6199c8b4a10f3c27e82d901a4b6c71209f8e3d512c470ab981e6f04",
  "wallMs": 0.24
}`,
  },
}

export const MCP_CONFIG_SNIPPET = `{
  "mcpServers": {
    "numerak": {
      "url": "https://gpu.numerak.compute/mcp",
      "headers": { "Authorization": "Bearer <NUMERAK_API_KEY>" }
    }
  }
}`

export const MCP_TOOLS_SUMMARY = `// Exposed MCP Tools for Autonomous Coding, EDA, Routing & Planning Agents:
//   numerak_compile  · numerak_solve  · numerak_verify
//   numerak_optimize · numerak_step   · numerak_certify

{
  "tool": "numerak_optimize",
  "arguments": {
    "target": "process MultiLayerInterconnect { ... }",
    "nonCrossing": true,
    "optimalityFloor": true
  }
}`
