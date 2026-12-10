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
  verify non_crossing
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

export const STACK_FAILURE_MODES = [
  {
    stack: 'Fortran / C++ / BLAS / LAPACK',
    layer: 'Dense numerical linear algebra',
    failureMode:
      'Catastrophic 53-bit IEEE-754 mantissa cancellation on ill-conditioned conservation and admittance matrices.',
    howUnified:
      'Arbitrary-precision, zero-drift rational and integer arithmetic executed natively across parallel GPU words.',
    achieved:
      'Exact conservation with 0 numerical drift past kappa > 1e25 (25 / 25 stiff nodal grids solved in 10 ms).',
  },
  {
    stack: 'Imperative Compiled Kernels',
    layer: 'C · Rust · Fortran subroutines',
    failureMode:
      'Forward-only execution locks inputs and outputs into one direction; pre-image search or calibration requires rewriting separate inverse code.',
    howUnified:
      'Symmetric port bindings compile a single forward routine so any subset of inputs and outputs can be pinned or solved at the call site.',
    achieved:
      'Forward simulation, full pre-image inversion (y -> x), and sideways parameter synthesis from one routine with zero source edits.',
  },
  {
    stack: 'CUDA & Custom GPU Shaders',
    layer: 'Low-level device compute',
    failureMode:
      'Floating-point warp reductions drift non-associatively across thread schedules, and changing variable bounds triggers pipeline recompilation.',
    howUnified:
      'Deterministic associative integer/rational reductions paired with in-place DynamicRange window updates at fixed channel arity.',
    achieved:
      'Bit-identical reproducible GPU verdicts and 0 shader recompilations across live multi-scale domain shifts.',
  },
  {
    stack: 'Auto-Diff & Gradient Frameworks',
    layer: 'PyTorch · JAX · L-BFGS',
    failureMode:
      'Zero or undefined gradients on discrete switches, abs/merge branches, bitmasks, and discontinuous non-convex cliffs.',
    howUnified:
      'Native co-evaluation of Booleans, bit-vectors, and integers alongside continuous DynamicRange axes without smooth-relaxation surrogates.',
    achieved:
      'Exact mixed discrete-continuous optima across switching boundaries, hard exclusions, and multimodal valleys.',
  },
  {
    stack: 'Monolithic CDCL SAT Solvers',
    layer: 'Sequential Boolean implication',
    failureMode:
      'Exponential learned-clause thrashing and timeouts on hierarchical cones, cryptographic parity XOR chains, and pigeonhole symmetries.',
    howUnified:
      'Hierarchical structural cone decomposition and parallel pure-integer GPU evaluation across solve and verify.',
    achieved:
      '8,445x+ speedup on 2,400-wire arbiter cones (3.4 ms vs 28.8s timeout) and 2,406x+ on 768-wire XOR parity circuits.',
  },
  {
    stack: 'Phase-Transition Random SAT',
    layer: 'Critical density (m/n ~ 4.267)',
    failureMode:
      'Single-basin backtracking heuristics stall and drop batch completion rates as variable width scales to 256+.',
    howUnified:
      'Massively parallel multi-basin GPU register evaluation with zero floating-point drift or restart starvation.',
    achieved:
      '100% batch solve rate (24 / 24 confirmed in 0.60s) across unplanted 256-variable, 1,092-clause critical instances.',
  },
  {
    stack: 'Combined-Theory SMT Provers',
    layer: 'Bit-Vector + Nonlinear Real',
    failureMode:
      'Severe symbolic blowup when bit-blasting wide datapath multipliers alongside nonlinear physical or conservation laws.',
    howUnified:
      'Single numerical representation spanning Bool, BitVector, Int, Rational, Range, and DynamicRange in one GPU kernel.',
    achieved:
      'Exhaustive 262,144-vector 18-bit DSP equivalence miter fault isolation plus 100% UNSAT proof on repair in 0.51s.',
  },
  {
    stack: 'MIP & Branch-and-Cut Solvers',
    layer: 'Relaxed math programming',
    failureMode:
      '1e-6 float feasibility tolerances permit silent conservation leaks, while piecewise-linear approximations bloat model size.',
    howUnified:
      'Direct nonlinear expression evaluation with exact hard invariants (REFUTED on any violation) and graded soft collar margins.',
    achieved:
      'Bit-exact invariant compliance with zero linearization bloat and zero 1e-6 tolerance slippage.',
  },
  {
    stack: 'Fixed-Grid Finite-Domain CSPs',
    layer: 'Static bounded intervals',
    failureMode:
      'Box-vs.-resolution trap: narrow bounds miss out-of-envelope root causes, while wide safety bounds make channel steps too coarse.',
    howUnified:
      'DynamicRange and int_dynamic_range axes automatically slide outward when rim probes dominate and zoom inward onto captured witnesses.',
    achieved:
      'Blind out-of-bounds pre-images at +-215 from [0, 8] isolated in 160 batch evals (8,750x fewer evals, 0.0201 L2 error).',
  },
  {
    stack: 'VLSI, Package & PCB Routers',
    layer: 'Sequential rip-up-and-reroute',
    failureMode:
      'Greedy net ordering traps later signals into planar crossovers, via cascades, crosstalk violations, and unroutable congestion.',
    howUnified:
      'Concurrent multi-net GPU optimization with verify non_crossing overpass/underpass isolation and negative-space pocket relief.',
    achieved:
      '100% non-crossing isolation on compact buses and 97.3% coherence on 64-wire twisted interconnects in 156 batch evals (7,692x fewer field evals).',
  },
  {
    stack: 'Quantum Circuit Transpilers',
    layer: 'Planar qubit SWAP routers',
    failureMode:
      'Local greedy token-swapping tangles logical qubit worldlines, inserting redundant SWAP gates that compound decoherence.',
    howUnified:
      'Linear-time Theta(M) non-crossing trajectory separation across coupled hardware coupling-map topologies.',
    achieved:
      'Untangled two-qubit gate schedules with minimal SWAP insertion depth and certified floor bounds.',
  },
  {
    stack: 'Simulated Annealing & k-Opt',
    layer: 'Stochastic tour & layout heuristics',
    failureMode:
      'Super-linear evaluation explosion on large instances, knotted local minima, and zero proof of proximity to the unknown global optimum.',
    howUnified:
      'Linear-time Theta(M) geometric optimization paired with a linear-time Theta(M) global optimality floor bound in certify.',
    achieved:
      '99.996%+ certified proximity to the global optimality floor in Theta(M) scaling without M-factorial enumeration.',
  },
  {
    stack: 'RTL Simulation & Fuzz Testing',
    layer: 'Sampled hardware verification',
    failureMode:
      'Rare 0.017% corner-case rounding faults, unknown-state hazards, and multi-cycle arbiter deadlocks slip past millions of random vectors.',
    howUnified:
      'Two-routine equivalence miters and backward fault pre-image solving across 100% of the input domain via verify.',
    achieved:
      'Exact corner-case counterexamples isolated (46 / 262,144 divergent vectors) plus full-domain proof after patch.',
  },
  {
    stack: 'Compiler Register Allocators',
    layer: 'Greedy graph-coloring & tabu search',
    failureMode:
      'Spill cascades and local-search stagnation on dense, frustrated interference graphs near the chromatic threshold.',
    howUnified:
      'Conflict-directed multi-valued exclusion solving (forbid_equal / forbid_pair) on parallel GPU memory with 0 float ops.',
    achieved:
      '10 / 10 frustrated 64-node x 5-register graphs solved in 0.23s (301x faster than 69.6s compiled local search at 0 / 10).',
  },
  {
    stack: 'Fleet, AGV & Robotics Planners',
    layer: 'Full-horizon batch re-solvers',
    failureMode:
      'Re-solving the entire fleet graph from scratch when a corridor blocks or rush order arrives stalls real-time control for tens of seconds.',
    howUnified:
      'Persistent warm GPU state supporting localized O(1) incremental perturbation splices via step.',
    achieved:
      '500 sequential live corridor-block route splices confirmed in 0.887s total (26.3x faster than incremental re-annealing).',
  },
  {
    stack: 'Prolog & CLP Logic Engines',
    layer: 'Heap-tree relational unification',
    failureMode:
      'Sequential pointer-chasing backtracking cannot saturate GPU lanes or scale across high-precision numerical conservation laws.',
    howUnified:
      'Flat register-packed GPU evaluation unifying bidirectional relational port bindings with arbitrary-precision arithmetic.',
    achieved:
      'Multi-directional relational queries executed at parallel cloud GPU throughput.',
  },
  {
    stack: 'Model Predictive Control (MPC)',
    layer: 'Hybrid plant horizon control',
    failureMode:
      'Static actuator/state windows clip during sudden disturbances, and solving backwards from target equilibria stalls MINLP loops.',
    howUnified:
      'Stateful step / game dynamics with auto-sliding DynamicRange axes and pinned target_state backward horizon planning.',
    achieved:
      'O(1) live surge adaptation (10..50 window sliding cleanly to 125) and exact multi-turn equilibrium trajectories.',
  },
  {
    stack: 'AC/DC OPF Power-Grid Solvers',
    layer: 'Newton-Raphson & linearized flow',
    failureMode:
      'Jacobian singularity under stiff admittance ratios and silent DC-approximation errors during N-1 breaker contingencies.',
    howUnified:
      'Discrete breaker switching unified with zero-drift rational conservation laws and DynamicRange load envelopes.',
    achieved:
      'Exact N-1 contingency overload pre-images and 0-drift nodal balance on arbitrarily stiff grids.',
  },
  {
    stack: 'Stochastic Game & MCTS Engines',
    layer: 'Rollout-based tree search',
    failureMode:
      'Random rollouts miss narrow forced-loss traps and horizon cliffs against adversarial optimal counter-play.',
    howUnified:
      'Exact multi-turn state evaluation modulated by optimal, greedy, or random opponent policies and terminal invariants.',
    achieved:
      'Deterministic winning strategies and exact counter-play verification across multi-turn horizons.',
  },
  {
    stack: 'Safety Certification Workflows',
    layer: 'Post-hoc audit & sign-off',
    failureMode:
      'Non-deterministic heuristic runs lack optimality bounds, cryptographic provenance, and cliff-edge stability checks.',
    howUnified:
      'Three-valued collar verdicts (CONFIRMED | INCONCLUSIVE | REFUTED), neighbor stability audits, Theta(M) floors, and SHA-256 digests.',
    achieved:
      'Reproducible machine-auditable certificates separating stable interior optima from brittle razor-edge states.',
  },
  {
    stack: 'Multi-Solver Glue Pipelines',
    layer: 'Python + Fortran + MIP + SAT',
    failureMode:
      'Cross-process serialization overhead, schema drift, and conflicting float tolerances across four disconnected runtimes.',
    howUnified:
      'Six overloaded methods (compile, solve, verify, optimize, step, certify) executing over one unified numerical model on warm cloud GPUs.',
    achieved:
      'Single-runtime execution across Python, Fortran 2018, Rust, C/C++, TypeScript, and the Process DSL with zero glue.',
  },
  {
    stack: 'Autonomous Coding & EDA Agents',
    layer: 'LLM token-prediction loops',
    failureMode:
      'Hallucinated arithmetic, unverified refactors, and inability to invert functions or prove global invariants in text.',
    howUnified:
      'Direct Model Context Protocol tools (numerak_compile through numerak_certify) backed by deterministic cloud GPU execution.',
    achieved:
      'Single-turn verified counterexamples, zero-drift witnesses, non-crossing routes, and SHA-256 proofs inside agent workflows.',
  },
]

export const COMPUTATIONAL_BOTTLENECKS = [
  {
    workload: 'Multi-Master Bus Arbiter Sign-Off',
    hostSplit: '95% SoC RTL regression runner · 5% arbiter mutex cone',
    bottleneck:
      'A 60-line hierarchical arbiter mutex cone stalls formal regression suites for 28+ seconds per cone while million-line build pipelines wait.',
    offload:
      'Extract only the arbiter cone into numerak.verify for hierarchical cone decomposition and parallel pure-integer GPU proof.',
    resolution:
      '28.81s timeout collapsed to 3.4 ms total across 8 / 8 cones up to 2,400 wires (8,445x+ faster).',
  },
  {
    workload: 'Cryptographic & ECC Parity Datapaths',
    hostSplit: '95% packet & DMA pipeline · 5% XOR parity tree',
    bottleneck:
      'Deep XOR parity trees (< 4% of gate count) consume 95%+ of sequential CDCL conflict budgets (2.05M+ conflicts) without terminating.',
    offload:
      'Offload only the parity miter block to numerak.verify across bit-packed parallel GPU registers.',
    resolution:
      '15.20s timeout collapsed to 6.31 ms total across 4 / 4 scales up to 768 wires (2,406x+ faster).',
  },
  {
    workload: 'Pipelined DSP & Fixed-Point Refactors',
    hostSplit: '95% audio/radar/baseband firmware · 5% clamp-MAC loop',
    bottleneck:
      'Fuzzing a rewritten 30-line clamp-MAC inner kernel across 262,144+ bit vectors burns hours of CI time and misses 0.017% rounding corner faults.',
    offload:
      'Pass reference and candidate subroutines directly to numerak.verify as a two-routine equivalence miter with zero source edits.',
    resolution:
      'Exact corner fault isolated (46 / 262,144 vectors) and patched routine proved 100% bit-identical in 0.51s.',
  },
  {
    workload: 'Compiler Backend Register Allocation',
    hostSplit: '95% lexer, AST & codegen · 5% SSA interference coloring',
    bottleneck:
      'Chromatic register allocation on hot inner loops dominates -O3 compile wall time and degrades runtime performance when heuristics spill.',
    offload:
      'Offload frustrated interference graphs (forbid_equal) to numerak.solve on parallel GPU memory (0 float ops).',
    resolution:
      '69.60s local search (0 / 10 solved across 52.8M steps) reduced to 0.23s (10 / 10 confirmed, 301x faster).',
  },
  {
    workload: 'Dense Multi-Layer Bus & Escape Routing',
    hostSplit: '95% EDA floorplan & DRC flow · 5% congested escape bus',
    bottleneck:
      'Rip-up-and-reroute coupled with 3D field-solver crosstalk checks on twisted 64-net buses burns 1.2M+ oracle evaluations per bus.',
    offload:
      'Offload only the congested bus block to numerak.optimize with verify non_crossing overpass/underpass layer isolation.',
    resolution:
      '1,200,000 SA+2-Opt evals/bus collapsed to 156 GPU batch evals/bus (7,692x fewer field-oracle calls, 97.3%-100% non-crossing).',
  },
  {
    workload: 'Quantum Circuit Topology Routing',
    hostSplit: '95% gate synthesis & pulse code · 5% qubit SWAP mapper',
    bottleneck:
      'Gate compilation finishes in milliseconds while planar coupling-map SWAP search spends minutes untangling two-qubit worldlines.',
    offload:
      'Offload only the coupling-map routing pass to numerak.optimize in linear Theta(M) scaling with verify non_crossing.',
    resolution:
      'Linear Theta(M) GPU pass untangles logical wire crossovers and eliminates redundant SWAP cascades.',
  },
  {
    workload: 'Live Fleet, AGV & Dispatch Re-Planning',
    hostSplit: '95% telemetry, UI & order API · 5% route re-optimizer',
    bottleneck:
      'Ingestion and UI run in < 2 ms, while re-annealing the fleet graph when a corridor blocks freezes live dispatch for 23+ seconds.',
    offload:
      'Keep the active session warm on cloud GPU and stream single-event deltas to numerak.step({ perturbation }) in O(1) local ops.',
    resolution:
      '23.28s incremental re-anneal collapsed to 0.887s across 500 live corridor splices (26.3x faster, 1.77 ms/splice).',
  },
  {
    workload: 'Blind Inverse Design & Calibration',
    hostSplit: '95% CAE physics & meshing · 5% outer parameter search',
    bottleneck:
      'Wrapping a fast forward kernel in outer random-walk or simplex loops burns millions of calls when true parameters sit outside initial bounds.',
    offload:
      'Decorate only the forward kernel (@numerak.kernel) and call numerak.solve with DynamicRange ports that auto-slide outward and zoom inward.',
    resolution:
      '1,400,000 random-walk evals/target collapsed to 160 GPU batch evals/target (8,750x fewer evaluations, 0.0201 L2 error).',
  },
  {
    workload: 'Ill-Conditioned Conservation Solves',
    hostSplit: '95% PDE assembly & I/O · 5% stiff inner Ax = b solve',
    bottleneck:
      'Stiff conservation matrices (kappa > 1e20) stall iterative Krylov preconditioners or collapse completely under 53-bit float64 LU.',
    offload:
      'Offload only the ill-conditioned linear solve to numerak.solve(..., { domain: "rational" }) across parallel GPU words.',
    resolution:
      '25 / 25 stiff nodal grids (kappa > 1e25) solved to exact 0 numerical drift in 10 ms total (0.4 ms/grid).',
  },
  {
    workload: 'Crash Forensics & Fault Pre-Images',
    hostSplit: '95% production service · 5% panicking numerical routine',
    bottleneck:
      'Reproducing a rare production assertion trip or silent overflow takes days of blind fuzzing against one isolated 40-line routine.',
    offload:
      'Compile only the suspect routine and call numerak.verify backwards from the failure condition using DynamicRange inputs.',
    resolution:
      'Concrete triggering input pre-image synthesized directly in milliseconds with zero blind fuzzing.',
  },
  {
    workload: 'Scale-Free Multi-Stop Tour Sequencing',
    hostSplit: '95% ERP, GIS & manifest pipeline · 5% tour solver',
    bottleneck:
      'Nightly logistics batches spend 95% of compute inside quadratic/exponential k-Opt tour loops and still ship with no optimality bound.',
    offload:
      'Offload stop sequencing to numerak.optimize and audit distance to the global optimum via numerak.certify ({ optimalityFloor: true }).',
    resolution:
      'Linear Theta(M) GPU tour synthesis paired with 99.996%+ certified global optimality floor in 0.24 ms.',
  },
  {
    workload: 'Critical-Density Cloud & Package Solvers',
    hostSplit: '95% CLI, registry & API · 5% version/placement SAT core',
    bottleneck:
      'Requests near the phase-transition clause ratio (m/n ~ 4.267) spike p99 tail latency from milliseconds to 10+ second timeouts.',
    offload:
      'Dispatch high-density constraint batches to numerak.solve across parallel GPU bit-lanes.',
    resolution:
      '9.1s p99 stalls (only 4 / 8 solved at N=256) reduced to 0.60s across 24 / 24 instances (100% solved).',
  },
  {
    workload: 'Symmetric Capacity & Quota Exclusion Proofs',
    hostSplit: '95% cluster policy engine · 5% infeasibility prover',
    bottleneck:
      'Proving an over-subscribed placement quota strictly unsatisfiable traps sequential provers in combinatorial pigeonhole symmetries.',
    offload:
      'Offload the quota exclusion kernel to numerak.verify pure-integer GPU proof execution.',
    resolution:
      '44.41s compiled prover baseline reduced to 26.71s across PHP(8,7..10,9), reaching 2.26x speedup on PHP(10,9).',
  },
  {
    workload: 'Hybrid Switching Plant & Converter MPC',
    hostSplit: '95% sensor bus & telemetry · 5% mixed-integer lookahead',
    bottleneck:
      'Co-optimizing discrete relay/transistor states with continuous actuator envelopes misses sub-5 ms real-time control deadlines in MINLP.',
    offload:
      'Compile plant dynamics once into warm GPU memory and execute each control tick via numerak.step with DynamicRange controls.',
    resolution:
      '6-turn discrete-continuous optimal control step resolved in 1.77 ms with zero shader recompilation.',
  },
  {
    workload: 'N-1 Power-Grid Contingency Screening',
    hostSplit: '95% SCADA state estimation · 5% contingency overload scan',
    bottleneck:
      'Simulating thousands of single-element breaker trips sequentially bottlenecks 5-minute real-time ISO security dispatch windows.',
    offload:
      'Solve the nodal flow kernel backwards from thermal line limits via numerak.verify + numerak.solve in one GPU pass.',
    resolution:
      'Pinpoints critical N-1 overload pre-images directly at zero conservation drift without exhaustive safe-state sweeps.',
  },
  {
    workload: '5-Axis CNC & Additive Toolpath Linking',
    hostSplit: '95% CAD slicing & G-code post · 5% rapid-link sequencer',
    bottleneck:
      'Mesh slicing finishes in seconds while unknotting non-intersecting rapid-retract toolpaths consumes 85%+ of CAM build time.',
    offload:
      'Offload toolpath linking to numerak.optimize with verify non_crossing trajectory separation and clearance collars.',
    resolution:
      'Topologically unknotted, collision-free toolpath sequences computed in linear Theta(M) time.',
  },
  {
    workload: 'Multilateral Clearing & Exact Settlement',
    hostSplit: '95% order gateway & ledger DB · 5% discrete-lot netting',
    bottleneck:
      'Batch settlement stalls on mixed discrete-lot constraints coupled with strict zero-penny-drift conservation across thousands of accounts.',
    offload:
      'Offload only the netting conservation kernel to numerak.solve (domain: "rational") and audit with numerak.certify.',
    resolution:
      'Exact 0-drift rational settlement witness plus deterministic SHA-256 audit digest in milliseconds.',
  },
  {
    workload: 'Tactical Game AI & Rule-Balance QA',
    hostSplit: '95% 120-FPS render/physics loop · 5% adversarial planner',
    bottleneck:
      'Deep minimax lookahead drops frame budgets, and Monte Carlo playtesting misses narrow deterministic infinite-loop or economy exploits.',
    offload:
      'Offload only the turn-transition rules (game DSL) to numerak.step and numerak.verify against optimal opponent policy.',
    resolution:
      'Exact multi-turn counter-strategies and exploit witnesses solved asynchronously on cloud GPUs.',
  },
  {
    workload: 'Multi-Niche Pareto Design Exploration',
    hostSplit: '95% CAD parametric pipeline · 5% multi-start optimizer',
    bottleneck:
      'Mapping distinct engineering trade-off basins requires thousands of sequential random restarts that repeatedly collapse into the same peak.',
    offload:
      'Call numerak.optimize(..., top_k=k) with niche and collar expressions to extract diverse verified basins in one GPU pass.',
    resolution:
      'Top-k structurally distinct, collar-verified design niches returned from a single warm GPU run.',
  },
  {
    workload: 'Tolerance & Cliff-Edge Robustness Sign-Off',
    hostSplit: '95% manufacturing workflow · 5% Monte Carlo sensitivity sweep',
    bottleneck:
      'Running tens of thousands of post-hoc perturbation trials around an optimum just to check if manufacturing jitter causes failure.',
    offload:
      'Embed collar safety margins and neighbor stability checks directly inside numerak.optimize and numerak.certify.',
    resolution:
      'Razor-edge optima automatically quarantined (INCONCLUSIVE) inline, eliminating separate Monte Carlo sweeps.',
  },
  {
    workload: 'Polyglot Solver Serialization & IPC Tax',
    hostSplit: '95% business logic · 5% LP/MPS/CNF file marshaling',
    bottleneck:
      'Serializing gigabytes of constraint text or tensors across Python, C++, and external solver daemons takes longer than solving.',
    offload:
      'Compile the host function once into persistent warm cloud GPU memory (numerak.compile) and modulate queries at the call site.',
    resolution:
      'Zero cross-tool file marshaling; one warm GPU kernel serves forward, inverse, verify, optimize, and step calls.',
  },
  {
    workload: 'Autonomous Agent Patch-and-Retry Loops',
    hostSplit: '95% code editing & repo search · 5% math/constraint check',
    bottleneck:
      'Agents draft code in 1 second, then burn 15+ minutes in trial-and-error test loops when a subtle invariant or routing constraint fails.',
    offload:
      'Agent calls numerak_verify, numerak_solve, or numerak_optimize via MCP on just the generated block.',
    resolution:
      'Collapses 15-minute agent retry spirals into a single sub-second deterministic cloud GPU tool turn.',
  },
]


