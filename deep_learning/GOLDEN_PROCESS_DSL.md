# GoldenProcessSpec & GoldenGame DSL Reference

Canonical specification for the `process` and `game` grammar implemented in [`deep_learning/GoldenProcessSpec.js`](file:///Users/masresha/Downloads/dodecajamma/Numerak/deep_learning/GoldenProcessSpec.js) (`numerak-golden-process-spec-v2` and `numerak-golden-game-spec-v1`).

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

SolverDecl      ::= "solver" "{" ( Identifier ":" ( Number | Boolean ) ( "," Identifier ":" ( Number | Boolean ) )* )? "}"

AxisDecl        ::= "axis" Identifier Topology DomainSpec AxisAttr*
Topology        ::= "linear" | "periodic"
DomainSpec      ::= "values" "(" ValueList ")"
                  | "range"  "(" Expr "," Expr ( "," Int )? ")"
                  | "angle"  "(" Expr "," Expr ( "," Int )? ")"
                  | "glog"   "(" Expr "," Expr ( "," Int )? ")"
AxisAttr        ::= "role=" Identifier | "band=" Identifier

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
- `forbid_equal`, `forbid_pair`: compiled directly into `-48` exclusions in `GoldenQCSPSolver` Tier-3 hash memory and enforced structurally when `verify csp_collision` is active.
- `invariant <name>: <expr>`: hard state predicate; evaluating to `false` (`0`) yields `REFUTED` (`collapsed: true`, taboo-marked).
- `collar <name> penalty=<p>: <expr>`: safety margin predicate; evaluating to `false` (`0`) yields `INCONCLUSIVE` (soft score penalty `p`, quarantined from `eliteBank` and `floraBank` promotion).
- `verify gpu_cpu_parity`: checks bit-exact candidate scoring agreement between `GoldenQCSPSolverWebGPU` and `GoldenQCSPSolverCPU`.
- `verify attractor_stability(maxDrop=<d>, penalty=<p>)`: probes $\pm 1$ channel perturbations (with $S^1$ wrap on `periodic` axes) and quarantines razor-edge cliffs whose neighbor score drops by more than `maxDrop`.

## 5. Current Scope & Boundaries
- **Supported natively in DSL:** Finite product lattices up to `64` axes $\times$ `64` channels (`compact32` and `extended64`), continuous `glog` / `range` / `angle` manifolds via telescopic zoom (`runTelescopicProcessGPU`), and multi-turn deterministic/adversarial games over scalar integer state tuples (`state <v> = <init> domain(lo, hi)`) with composite action count $\le 64$.
- **Not yet in DSL (implemented in dedicated engines):** 2D board/grid arrays, connected-component flood-fill / liberty counting, Zobrist Ko history, and $N \times N + 1$ (`82` or `362`) spatial action spaces used by Go (`deep_learning/GoEngineNxN.js`, `deep_learning/GoTiledQCSPWebGPU.js`, `deep_learning/GoEndgameQCSP.js`).
