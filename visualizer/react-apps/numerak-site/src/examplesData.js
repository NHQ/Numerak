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
    channel: 'Numerak Runtime',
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
      'Steer mixed discrete-continuous plants across multi-step horizons with DynamicRange axes that automatically slide outward to capture unknown regimes and focalize inward onto equilibria.',
  },
  {
    title: 'Strategic Games & Adversarial Planning',
    methods: 'step · optimize · verify',
    detail:
      'Evaluate multi-turn state transitions, minimax contingencies, tactical board states, and counter-strategies against optimal, greedy, or stochastic opponents.',
  },
]

export const SIX_METHODS = [
  {
    id: 'compile',
    index: '01',
    name: 'compile',
    purpose:
      'Lifts an isolated host function, numerical subroutine, RTL module, or Process/Game DSL spec into a GPU-resident kernel with symmetric ports and fixed-cardinality DynamicRange axes (zero kernel recompilation during live range adaptation).',
    modulation:
      'Precision width · linear vs. periodic topology · static vs. DynamicRange domains · cloud GPU batch concurrency',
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
      'Executes linear-time Theta(M) routing, placement, and non-convex inverse design across cloud GPUs — separating crossing trajectories across overpass/underpass layers, unknotting parity traps, and zooming DynamicRange bounds.',
    modulation:
      'Theta(M) sparse shell · non-crossing layer isolation · DynamicRange focal zoom · niche frontier (top-k) · soft-collar quarantine',
  },
  {
    id: 'step',
    index: '05',
    name: 'step',
    purpose:
      'Advances stateful simulations, games, and control loops on warm GPU memory — supporting O(1) localized incremental perturbations for live route/obstacle splices and reverse planning from pinned future states.',
    modulation:
      'O(1) local perturbation splice · lookahead horizon H · pinned target_state · opponent policy (optimal, greedy, random)',
  },
  {
    id: 'certify',
    index: '06',
    name: 'certify',
    purpose:
      'Audits candidate solutions in zero-drift arithmetic, computes a linear-time Theta(M) global optimality floor bound proving exact proximity to the unknown global optimum without M-factorial search, and emits a SHA-256 provenance digest.',
    modulation:
      'Theta(M) global optimality floor · crossover coherence score · three-valued collar audit (CONFIRMED | REFUTED | INCONCLUSIVE) · SHA-256 digest',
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
  axis gen_a  linear dynamic_range(0, 16, 17)
  axis gen_b  linear dynamic_range(0, 16, 17)
  axis tie_on linear values(0, 1)

  let gain = 2
  let raw  = gen_a * gain - gen_b
  let flow = tie_on ? raw : (gen_a - gen_b)
  let loss = abs(gen_a - gen_b)

  invariant budget : gen_a + gen_b <= 64
  collar thermal penalty=8 : abs(flow) <= 52
  objective 100 - loss
}`,
  },
]

export const METHOD_EXAMPLES = {
  compile: {
    heading: '01 · compile — GPU-Resident Kernels with Symmetric Ports & DynamicRange Axes',
    caption:
      'Compile once into warm GPU memory; fixed-cardinality DynamicRange axes slide, expand, and focalize online without shader recompilation.',
    calls: {
      python: `k = numerak.compile(
    dispatch_flow,
    precision_bits=256,
    dynamic_ranges=True,
    gpu_workers=1024,
)
# Symmetric ports ready: gen_a, gen_b, tie_on, gain <-> flow, loss`,
      fortran: `k = numerak.compile_fortran(
    "dispatch_flow.f90",
    routine="dispatch_flow",
    precision_bits=256,
    dynamic_ranges=True,
)`,
      rust: `let k = numerak::compile(dispatch_flow)
    .precision_bits(256)
    .dynamic_ranges(true)
    .gpu_workers(1024)
    .build()?;`,
      typescript: `const k = await numerak.compile(dispatchFlow, {
  precisionBits: 256,
  dynamicRanges: true,
  gpuWorkers: 1024,
});`,
      dsl: `const k = await numerak.compileDSL(dispatchFlowDsl, {
  precisionBits: 256,
  gpuWorkers: 1024,
});`,
    },
    result: `{
  "kernelId": "nmk_8f31c9a4",
  "sha256": "8f31c9a4e72d0b6195a0441c3c8e2b77d19f054a6c2e4109b8d721f0e3a4190c",
  "ports": ["gen_a", "gen_b", "tie_on", "gain", "flow", "loss"],
  "dynamicRangeRecompileCost": 0,
  "runtime": "CLOUD_GPU_WARM"
}`,
  },

  solve: {
    heading: '02 · solve — Full Inversion (y -> x), DynamicRange Discovery & Parameter Synthesis',
    caption:
      'Pin any subset of inputs and outputs; DynamicRange automatically slides outward when the true pre-image sits outside initial bounds, then zooms inward.',
    calls: {
      python: `# A. Invert (y -> x) with DynamicRange: initial window [0, 8] auto-expands to gen_a=24
inv = numerak.solve(
    k,
    args={
        "gen_a": numerak.DynamicRange(0, 8, steps=17),
        "gen_b": numerak.DynamicRange(0, 8, steps=17),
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
  find:  { gen_a: DynamicRange(0, 8, 17), gen_b: DynamicRange(0, 8, 17), tie_on: Bool() }
})

// Arbitrarily precise linear conservation (Ax = b, zero drift at kappa > 1e14):
nodal = numerak.solve(bus_matrix_A, injection_rhs_b, { domain: "rational" })`,
      rust: `let inv = numerak::solve(&k)
    .given(pins => pins.gain(2).flow(36).loss(12))
    .find(Unknowns {
        gen_a: Domain::dynamic_range(0.0, 8.0, 17),
        gen_b: Domain::dynamic_range(0.0, 8.0, 17),
        tie_on: Domain::bool(),
    })
    .run()?;`,
      typescript: `const inv = await numerak.solve(k, {
  args: {
    genA: numerak.dynamicRange(0, 8, 17),
    genB: numerak.dynamicRange(0, 8, 17),
    tieOn: numerak.bool(),
    gain: 2,
  },
  returns: { flow: 36, loss: 12 },
});`,
      dsl: `process InvertOutOfBounds {
  axis gen_a  linear int_dynamic_range(0, 8, 9)
  axis gen_b  linear int_dynamic_range(0, 8, 9)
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
  "adaptedBounds": { "gen_a": [18, 26], "gen_b": [8, 16] },
  "calibration": { "gain": "2/1", "numericalDrift": 0 },
  "telemetry": { "gpuWallMs": 0.91 }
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
  "ref_alu.f90::saturating_add",
  "fast_alu.f90::saturating_add",
  { a: BV(6), b: BV(6), mode: "miter_equivalence" }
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
  axis gen_a  linear range(0, 15, 16)
  axis gen_b  linear range(0, 15, 16)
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
  "telemetry": { "gpuWallMs": 1.12, "exactProof": true }
}`,
  },

  optimize: {
    heading: '04 · optimize — Linear-Time Theta(M) Routing, Non-Crossing Isolation & Dynamic Zoom',
    caption:
      'Solve high-dimensional routing, VLSI/qubit layout, and inverse design in Theta(M) scaling with overpass/underpass crossover isolation and DynamicRange zoom.',
    calls: {
      python: `route = numerak.optimize(
    interconnect_bus,
    args={f"net_{i}": numerak.Int(0, 23) for i in range(48)},
    bias={"trim_v": numerak.DynamicRange(0.5, 2.5, steps=17)},
    minimize=lambda nets, out: out["wirelength"] + out["vias"],
    non_crossing=True,       # Overpass/underpass layer isolation + mirror unknotting
    scaling="linear_shell",  # Theta(M) sparse interaction graph
    collar=lambda _, out: out["crosstalk_db"] <= -42,
    top_k=3,
)`,
      fortran: `route = numerak.optimize(interconnect_f90, {
  find:        { nets: IntArray(48, 0, 23), trim_v: DynamicRange(0.5, 2.5, 17) },
  nonCrossing: true,
  scaling:     "linear_shell",
  collar:      "crosstalk_db <= -42",
  minimize:    "wirelength + vias",
  topK:        3
})`,
      rust: `let route = numerak::optimize(&interconnect_bus)
    .nets(48, Domain::int(0, 23))
    .param("trim_v", Domain::dynamic_range(0.5, 2.5, 17))
    .non_crossing(true)
    .linear_shell(true)
    .collar(|_, out| out.crosstalk_db <= -42)
    .minimize(|_, out| out.wirelength + out.vias)
    .top_k(3)
    .run()?;`,
      typescript: `const route = await numerak.optimize(interconnectBus, {
  nets: numerak.intArray(48, 0, 23),
  trimV: numerak.dynamicRange(0.5, 2.5, 17),
  nonCrossing: true,
  scaling: "linear_shell",
  collar: (_inp, out) => out.crosstalkDb <= -42,
  minimize: (_inp, out) => out.wirelength + out.vias,
  topK: 3,
});`,
      dsl: `process MultiLayerInterconnect {
  axis net_0  linear range(0, 23, 24)
  axis net_1  linear range(0, 23, 24)
  axis trim_v linear dynamic_range(0.5, 2.5, 17) minSpan=0.05

  forbid_equal net_0 net_1
  invariant non_crossing_sheet : ((ch(net_0) + ch(net_1)) % 2 == 1) or (net_0 < net_1)
  collar crosstalk penalty=8   : abs(net_0 - net_1) >= 2

  objective 200 - abs(net_0 - 11) - abs(net_1 - 10) - abs(trim_v - 3.45)
  verify attractor_stability(maxDrop=10, penalty=6)
}`,
    },
    result: `{
  "verdict": "CONFIRMED",
  "complexity": "Theta(M)",
  "crossoverCoherence": 1.0,
  "planarCrossingsRemaining": 0,
  "adaptedBounds": { "trim_v": [3.31, 3.58] },
  "frontierCount": 3,
  "collarQuarantined": 0
}`,
  },

  step: {
    heading: '05 · step — O(1) Live Incremental Perturbations, Control Loops & Game Turns',
    caption:
      'Splice live rush orders, blocked corridors, or disturbance spikes in O(1) local operations on warm GPU memory, or plan multi-turn adversarial horizons.',
    calls: {
      python: `# A. O(1) Incremental Perturbation: splice a live corridor block / load spike in place
live = numerak.step(
    active_session,
    perturbation={"axis": "net_23", "new_channel": 11},
    repair_neighbors=True,   # Repairs only the bounded local neighborhood in O(1)
)

# B. Multi-Turn Adversarial / Control Horizon from pinned target_state
plan = numerak.step(
    plant,
    state={"angle": 14, "vel": -3},
    controls={"u": numerak.DynamicRange(-4.0, 4.0, steps=17)},
    horizon=6,
    opponent="optimal",
    target_state={"angle": 0, "vel": 0},
)`,
      fortran: `// O(1) localized perturbation update on warm GPU state (no global re-solve):
live = numerak.step(active_session, {
  perturbation:    { axis: "net_23", newChannel: 11 },
  repairNeighbors: true
})

// Multi-step horizon control toward pinned equilibrium:
plan = numerak.step(plant_f90_kernel, {
  state: { angle: 14, vel: -3 }, controls: { u: DynamicRange(-4, 4, 17) },
  horizon: 6, opponent: "optimal", targetState: { angle: 0, vel: 0 }
})`,
      rust: `let live = numerak::step(&active_session)
    .perturbation("net_23", Perturb::Channel(11))
    .repair_neighbors(true)
    .run()?;`,
      typescript: `const live = await numerak.step(activeSession, {
  perturbation: { axis: "net_23", newChannel: 11 },
  repairNeighbors: true,
});`,
      dsl: `game PlantDynamics {
  state angle = 14 domain(-16, 16)
  state vel   = -3 domain(-8, 8)
  max_turns 6
  opponent optimal

  axis u linear dynamic_range(-4, 4, 17)
  transition vel   = vel + round(u)
  transition angle = angle + vel

  invariant envelope : abs(angle) <= 16
  terminal_win       : angle == 0 and vel == 0
  objective 32 - abs(angle) - abs(vel)
}`,
    },
    result: `{
  "verdict": "CONFIRMED",
  "incrementalComplexity": "O(1)",
  "touchedAxes": [23],
  "incrementalOps": 16,
  "localStarCoherence": 1.0,
  "nextAction": { "u": -2.0 },
  "gpuSession": "RESIDENT_WARM"
}`,
  },

  certify: {
    heading: '06 · certify — Theta(M) Global Optimality Floor Bound & SHA-256 Provenance Digest',
    caption:
      'Prove exact distance to the unknown global optimum in linear Theta(M) time without M-factorial enumeration, audit crossovers, and emit a SHA-256 digest.',
    calls: {
      python: `cert = numerak.certify(
    interconnect_bus,
    candidate=route.best_witness,
    optimality_floor=True,   # Theta(M) sparse dual floor bound on global optimum
    audit_crossovers=True,
    seal=True,
    export="verilog",
)`,
      fortran: `cert = numerak.certify(interconnect_f90, {
  candidate:       route.bestWitness,
  optimalityFloor: true,
  auditCrossovers: true,
  seal:            true
})`,
      rust: `let cert = numerak::certify(&interconnect_bus)
    .candidate(&route.best_witness)
    .optimality_floor(true)
    .audit_crossovers(true)
    .seal(true)
    .run()?;`,
      typescript: `const cert = await numerak.certify(interconnectBus, {
  candidate: route.bestWitness,
  optimalityFloor: true,
  auditCrossovers: true,
  seal: true,
});`,
      dsl: `const cert = await numerak.certify(multiLayerKernel, {
  witness:         route.bestWitness,
  optimalityFloor: true,
  auditCrossovers: true,
  seal:            true,
});`,
    },
    result: `{
  "verdict": "CONFIRMED",
  "witnessCost": 10004.2,
  "globalOptimalityFloor": 10000.0,
  "certifiedOptimalityPct": 99.996,
  "crossoverCoherence": 1.0,
  "hardViolations": 0,
  "floorComplexity": "Theta(M)",
  "sha256": "5e5532e8d6199c8b4a10f3c27e82d901a4b6c71209f8e3d512c470ab981e6f04",
  "auditWallMs": 0.24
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
    "scaling": "linear_shell",
    "certifyFloor": true
  }
}`
