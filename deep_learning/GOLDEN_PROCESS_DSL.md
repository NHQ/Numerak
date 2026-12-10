# GoldenProcessSpec & GoldenGame DSL Reference

Canonical specification for the `process` and `game` grammar implemented in [`GoldenProcessSpec.js`](./GoldenProcessSpec.js) (`numerak-golden-process-spec-v2` and `numerak-golden-game-spec-v1`).

## 1. Lexical Conventions
- Line-oriented declarations; trailing `;` is optional.
- Comments start with `//` or `#` and run to end of line.
- Identifiers match `[A-Za-z_][A-Za-z0-9_]*`.

## 2. Formal Grammar (EBNF)

```ebnf
Document        ::= ProcessDecl | GameDecl

ProcessDecl     ::= "process" Identifier "{" ProcessStmt* "}"
GameDecl        ::= "game" Identifier "{" GameStmt* "}"

ProcessStmt     ::= SolverDecl
                  | AxisDecl
                  | ConstraintDecl
                  | LetDecl
                  | ObjectiveDecl
                  | SecondaryDecl
                  | NicheDecl
                  | InvariantDecl
                  | CollarDecl
                  | VerifyDecl
                  | PhaseDecl

GameStmt        ::= SolverDecl
                  | StateDecl
                  | MaxTurnsDecl
                  | OpponentDecl
                  | AxisDecl
                  | ConstraintDecl
                  | LetDecl
                  | ObjectiveDecl
                  | InvariantDecl
                  | CollarDecl
                  | TransitionDecl
                  | TerminalDecl

SolverDecl      ::= "solver" ( "self_tune" | "static" )? ( "{" SolverKVList? "}" )?
SolverKVList    ::= SolverKV ( "," SolverKV )*
SolverKV        ::= Identifier ":" ( Number | Boolean | Identifier )

AxisDecl        ::= "axis" Identifier Topology DomainSpec AxisAttr*
Topology        ::= "linear" | "periodic"
DomainSpec      ::= "values"            "(" ValueList ")"
                  | "range"             "(" Expr "," Expr ( "," Int )? ")"
                  | "dynamic_range"     "(" Expr "," Expr ( "," Int ( "," Expr "," Expr )? )? ")"
                  | "int_dynamic_range" "(" Expr "," Expr ( "," Int ( "," Expr "," Expr )? )? ")"
                  | "angle"             "(" Expr "," Expr ( "," Int )? ")"
                  | "glog"              "(" Expr "," Expr ( "," Int )? ")"
AxisAttr        ::= "role=" Identifier | "band=" Identifier | "minSpan=" Number

StateDecl       ::= "state" Identifier "=" Int "domain" "(" Int "," Int ")"
MaxTurnsDecl    ::= "max_turns" Int
OpponentDecl    ::= "opponent" ( "optimal" | "greedy" | "random" )

ConstraintDecl  ::= "forbid_equal" Identifier Identifier
                  | "forbid_pair"  Identifier Int Identifier Int
                  | "unary_bias"   Identifier Int Int
                  | "pair_bias"    Identifier Int Identifier Int Int

LetDecl         ::= "let" Identifier "=" Expr
ObjectiveDecl   ::= ( "objective" | "term" ) Expr
SecondaryDecl   ::= "secondary" Expr
NicheDecl       ::= "niche" Expr

InvariantDecl   ::= "invariant" Identifier ":" Expr
CollarDecl      ::= "collar" Identifier ( "penalty=" Number )? ":" Expr

TransitionDecl  ::= "transition" Identifier "=" Expr
TerminalDecl    ::= ( "terminal_win" | "terminal_loss" ) ":" Expr

VerifyDecl      ::= "verify" Identifier ( "(" ArgList? ")" )?
PhaseDecl       ::= "phase" Identifier ( Identifier "=" Value )*
```

## 3. Expression Language (`Expr`)

### Constants
- `PHI` ($\frac{1+\sqrt{5}}{2}$), `LN_PHI` ($\ln \varphi$), `PI`, `TWO_PI`, `GOLDEN_ANGLE` ($2\pi/\varphi^2$), `true` (`1`), `false` (`0`).

### Operators (Highest to Lowest Precedence)
1. Grouping & Calls: `(e)`, `fn(e1, e2, ...)`
2. Unary: `-e`, `+e`, `not e`
3. Exponentiation: `e1 ^ e2` (right-associative)
4. Multiplicative: `*`, `/`, `%`
5. Additive: `+`, `-`
6. Relational: `<`, `<=`, `>`, `>=`
7. Equality: `==`, `<>`
8. Logical Conjunction: `and`
9. Logical Disjunction: `or`
10. Conditional: `cond ? ifTrue : ifFalse`

### Built-In Pure Functions
- Arithmetic & Trigonometric: `abs`, `min`, `max`, `floor`, `ceil`, `round`, `sqrt`, `cos`, `sin`, `tanh`, `exp`, `log`
- Golden Base ($\varphi$-logarithmic): `gexp(u)` ($\varphi^u$), `glog(x)` ($\log_\varphi x$), `psig(u)` ($\sinh(u\ln\varphi)/\sinh(\ln\varphi)$), `sigmag(a)` ($1/(1+\varphi^{-a})$)
- Periodic & Bitwise: `cyc_dist(a, b, period)`, `xor(a, b)`, `band(a, b)`, `bor(a, b)`, `ite(cond, t, f)`
- Channel Introspection: `ch('axisName')` (returns discrete channel index `0..C-1`)

## 4. Verification & Kleene-3 Semantics
- `forbid_equal`, `forbid_pair`: compiled directly into `-48` exclusions in `GoldenQCSPSolver` Tier-3 hash memory (`[-55, +55]` $F_{10}$ clamp) and enforced structurally when `verify csp_collision` is active.
- `invariant <name>: <expr>`: hard state predicate; evaluating to `false` (`0`) yields `REFUTED` (`collapsed: true`, taboo-marked).
- `collar <name> penalty=<p>: <expr>`: safety margin predicate; evaluating to `false` (`0`) yields `INCONCLUSIVE` (soft score penalty `p`, quarantined from `eliteBank` and `floraBank` promotion).
- `verify gpu_cpu_parity`: checks bit-exact candidate scoring agreement between `GoldenQCSPSolverWebGPU` and `GoldenQCSPSolverCPU` (`qcsp_general_eval`), AND bit-exact 64-bit Q43.20 + `GLOAT16_UNIFORM_252` bytecode & window-adaptation agreement between `GoldenDslBytecodeWebGPU` (`qcsp_dsl_bytecode_eval`, `qcsp_adapt_dynamic_range`) and its `BigInt` CPU mirror across the entire `B`-candidate pool.
- `verify non_crossing` (also `verify non crossing`, `verify non_crossing(maxCrossings=<n>, minCoherence=<c>, penalty=<p>, strict=<bool>)`): audits two-sheet overpass/underpass crossover isolation across the $\Theta(P)$ parastichy + explicit constraint shell (`evaluateProcessCrossoverCoherence` and inline inside `qcsp_dsl_bytecode_eval` on WebGPU), automatically enabling Viterbi double-cover portal DP, concave relief, and asymmetric butterfly unknotting on any axis count (`1..64`) and quarantining crossed states from `CONFIRMED` certification (or hard-refuting when `strict=true`).
- `verify attractor_stability(maxDrop=<d>, penalty=<p>)`: probes $\pm 1$ channel perturbations (with $S^1$ wrap on `periodic` axes) directly inside `qcsp_dsl_bytecode_eval` on WebGPU (and `evaluateVerificationOracle` on CPU) and quarantines razor-edge cliffs whose neighbor score drops by more than `maxDrop`.

## 5. Self-Hosted Meta-Optimization (`QcspSelfTuner` Default-On)
Self-hosted 12-axis meta-optimization is **enabled by default** across every `process`, `game`, and `GoldenQCSPHypervisor` (`selfTune: true`). Any tunable weights written explicitly in `solver { wShear: 18 }` act as locked pins while all remaining unpinned dynamics axes self-tune online; write `solver static { ... }` (or `selfTune: false`) only when freezing all weights statically:

- **Canonical Self-Hosted Meta-Process (`QCSP_SELF_TUNING_DSL`):** QCSP's own 12 integer scoring, TD($\lambda$) plasticity, and pairwise compute-budget parameters (`wMarginal`, `wRegime`, `wAction`, `wPair`, `wRecourse`, `wShear`, `wExplore`, `traceGammaNum`, `baseBlendNum`, `maxBlendNum`, `priorStrength`, `maxPairAxes`) are codified in `process QcspSelfTuner` (`compact32`, `solver { selfTune: false }` depth-1 termination):
  ```text
  process QcspSelfTuner {
      solver { selfTune: false, wShear: 0, wRecourse: 10, wPair: 12, wExplore: 12, maxPairAxes: 12, maxBatchCandidates: 128 }

      axis wMarginal     linear values(5, 8, 12, 16, 21, 34)
      axis wRegime       linear values(5, 8, 10, 13, 21)
      axis wAction       linear values(8, 13, 16, 21, 34)
      axis wPair         linear values(5, 8, 10, 16, 21, 34)
      axis wRecourse     linear values(5, 8, 10, 14, 21, 28)
      axis wShear        linear values(0, 3, 5, 8, 10, 13, 21)
      axis wExplore      linear values(4, 8, 12, 14, 16, 21, 28, 34)
      axis traceGammaNum linear values(8, 10, 12, 14)
      axis baseBlendNum  linear values(2, 3, 4, 6, 8)
      axis maxBlendNum   linear values(6, 8, 10, 12, 14)
      axis priorStrength linear values(2, 3, 4, 6, 8)
      axis maxPairAxes   linear values(6, 8, 10, 12, 16)

      invariant plasticity_order: baseBlendNum <= maxBlendNum
      invariant blend_below_shrink: maxBlendNum < 12 + priorStrength
      invariant memory_nonzero: wMarginal + wRegime + wPair >= 16

      collar explore_balance penalty=8: wExplore <= 2 * (wMarginal + wPair)
      collar plasticity_gap penalty=5: maxBlendNum - baseBlendNum >= 2
      collar recourse_bounded penalty=4: wRecourse <= wMarginal + wRegime + wPair

      let signal_core = wMarginal + wRegime + wPair
      let balance_prior = 40 - abs(signal_core - 34) - abs(wAction - 16) - abs(wRecourse - 12)
      let td_prior = 20 - abs(traceGammaNum - 12) - abs(baseBlendNum - 4) - abs(maxBlendNum - 10) - abs(priorStrength - 4)
      let compute_cost = (wShear * maxPairAxes + maxPairAxes * maxPairAxes) / 24
      let parsimony_prior = 10 - min(10, compute_cost)
      let regime_band = (wExplore >= 21) ? 3 : ((wShear >= 8) ? 2 : ((wPair >= 16) ? 1 : 0))
      let plast_band = (maxBlendNum >= 11) ? 1 : 0

      term balance_prior
      term td_prior
      term parsimony_prior
      secondary signal_core - wExplore
      niche regime_band * 10 + plast_band

      verify gpu_cpu_parity
      phase MetaTune steps=16 requireConfirmed=true
  }
  ```
- **AST-Derived Structural Priors & Partial Pinning:** `deriveStructuralMetaPriors(spec)` inspects the target AST (`periodic` axes, `forbid_equal` / `forbid_pair` / `pair_bias` density, `verify attractor_stability`, `collar` / `invariant` counts, and `game` state-pair conditioning) to seed initial `unary_bias` priors on `QcspSelfTuner`. Any tunable axis explicitly listed in `solver self_tune { wPair: 21 }` is locked to that integer value while the remaining axes self-tune online from sliding-window trial telemetry (`CONFIRMED` rate, best-score gain, TD-surprise calibration, and stagnation escape).

## 6. Dynamic Ranges & Linear-Time Geometric Primitives
- **Adaptive Dynamic Ranges (`dynamic_range` / `int_dynamic_range`):** `axis x linear dynamic_range(lo, hi, C[, minFloor, maxCeil]) minSpan=s` maintains fixed channel cardinality `C` (zero WebGPU pipeline recompilation) while adapting `[lo, hi]` online in place. When boundary probes dominate (`ch <= 1` or `ch >= C - 2`), the window slides outward and expands by $\varphi$; when an interior witness dominates both rims, the window focalizes inward at Theorem 1's exact scale-stationary contraction rate $\nu^*(C) = \frac{\ln \varphi}{\ln(C/(C-2))}$ (`((C - 2)/C)^{\nu^*} = \varphi^{-1}`).
- **Linear-Time $\Theta(P)$ Parastichy Chiral Separation & Unknotting:** `buildParastichyInteractionShell(spec)` constructs a bounded-degree ($\le 16$) $\Theta(P)$ interaction shell over `1..64` axes combining explicit constraints with Fibonacci parastichy hops $(p \pm F_k) \bmod P$, enabling zero-pass Golden-Weyl + broken-symmetry $O(3) \to SO(3)$ butterfly tangent-warped seeding (`synthesizeGoldenWarpedLatticeSeeds`), chiral overpass/underpass separation, and mirror-handedness unknotting (`measureCrossoverCoherence`).
- **Asymmetric Golden Butterfly & Signed Concave Negative-Space Relief:** `evalAsymmetricGoldenButterflyMetric` and `warpChoicesAsymmetricButterfly` / `runner.warpAsymmetricButterfly()` apply the conformal Golden Mobius wing split ($\tan(\theta_G/2) = \varphi^{\chi s}\tan(\theta/2)$, breaking $1:1$ equator symmetry into $\varphi : 1$ vs $1 : \varphi$ forward/antipodal lobes) coupled with the 3-harmonic Golden-Triangle orbital spiral wavepacket ($\varphi^{-1}, \varphi^{-2}, \varphi^{-3}$), while `snapChoicesConcaveNegativeSpaceRelief` / `runner.snapConcaveRelief()` models hard collisions and hot ridges as intersecting positive torus barriers across $\varphi^{-k}$ harmonic bands and snaps frustrated hubs into inside-out `-0.85` concave negative-space crescent pockets (`POS_NEG` / `NEG_POS`) with cool-pocket double-cover tunnel resonance.
- **Exact $\Theta(P)$ Cyclic Viterbi Portal-Sheet DP & Enantiomorph Consensus (Phase 22):** `optimizeChiralPortalSheetSequenceDP` / `runner.optimizePortalSheetsDP()` solves the exact global optimum across all $2^P$ double-cover sheet-hopping histories via cyclic $2 \times 2$ transfer-matrix Viterbi dynamic programming in $4P = \Theta(P)$ operations (guaranteeing topological even portal parity $2k$), while `measureEnantiomorphConsensus` / `runner.recombineEnantiomorphConsensus()` locks invariant backbone axes ($E_+ \cap E_-$) across dextro/laevo runs and splices frustrated bifurcation pockets.
- **$\Theta(P)$ Optimality Certificates & $\mathcal{O}(1)$ Incremental Perturbations:** `runner.certifyOptimalityFloor()` computes a linear-time sparse parastichy star-relaxation bound alongside Kleene-3 oracle verification and crossover coherence, while `runner.stepIncrementalPerturbation({ axis, newChannel, newValue })` updates and repairs only the bounded local parastichy star in $\mathcal{O}(1)$ operations independent of `P`.

## 7. Current Scope & Boundaries
- **Supported natively in DSL:** Finite product lattices up to `64` axes $\times$ `64` channels (`compact32` and `extended64`), adaptive `dynamic_range` / `int_dynamic_range` axes, continuous `glog` / `range` / `angle` manifolds via telescopic zoom (`runTelescopicProcessGPU`), self-hosted meta-optimization (`solver self_tune`), and multi-turn deterministic/adversarial games over scalar integer state tuples (`state <v> = <init> domain(lo, hi)`) with composite action count $\le 64$.
- **Not yet in DSL (implemented in dedicated engines):** 2D board/grid arrays, connected-component flood-fill / liberty counting, Zobrist Ko history, and $N \times N + 1$ (`82` or `362`) spatial action spaces used by Go (`deep_learning/GoEngineNxN.js`, `deep_learning/GoTiledQCSPWebGPU.js`, `deep_learning/GoEndgameQCSP.js`).
