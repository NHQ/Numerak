# Golden Hardware-Intent Language (`GHIL` v1.0) & Silicon Round-Trip Compiler Specification

**Target Branch / Worktree:** `feat/compositional-tiled-smt`  
**Status:** Language & Compiler Specification + Reference Implementation  
**File Extension:** `.ghil`  
**Anchored Numerak Modules:**
- `deep_learning/GoldenHardwareIntentDSL.js` (`parseGoldenHardwareIntent`, `compileGhilToYosysAndVerilog`, `emitSynthesizableVerilogFromYosysJson`)
- `deep_learning/GoldenCircuitDiffusionEngine.js` (8-Octave Golden-Gaussian Circuit Diffusion, Volume-VII Barycentric CFG, Dirty-Dorf DCA `GoldenCausalTransformerWebGPU`)
- `deep_learning/GoldenCompositionalTiledSMT.js` (`verifyVerilogOrYosysDesign`, 4-Tier Qualified-Stake `UNSAT` Validator)
- `deep_learning/GoldenYosysVerilogFrontend.js` (`validateYosysJsonSchema`, `emulateVerilogToYosysJson`, `simulateYosysModuleCycles`)
- `deep_learning/GoldenTileDetanglerAndUpsert.js` (Chiral Portal Dual-Sheet Detangler, Assume-Guarantee Seam CEGAR, $1 \to N$ Inductive Lifting)

---

## 1. Design Philosophy: Why Not Verilog (and Why Not C-to-RTL HLS)?

Traditional hardware description languages (Verilog-2005 / SystemVerilog) conflate **1980s discrete-event simulation quirks** (`wire` vs. `reg`, blocking `=` vs. non-blocking `<=`, manual sensitivity lists, implicit truncation bugs) with actual **word-level silicon dataflow and state**. Conversely, traditional C/C++ High-Level Synthesis (HLS) blindly lowers imperative statements into bloated syntax-tree hardware without discovering compact algebraic gate idioms or certifying corner-case exactness.

**`GHIL` (Golden Hardware-Intent Language)** is designed from first principles around Numerak's **Golden Gaussian Circuit Diffusion + Compositional Tiled SMT ("Qualified Stake")** engine:

1. **Software Ergonomics, Hardware Exactness:** Write typed pure functions (`let`, `if / else`, arithmetic/bitwise operators, `min`/`max`/`clamp`) and explicit cycle state (`state reg_name: u8 = 0;` updated via `next reg_name = expr;`), completely eliminating `wire`/`reg` confusion, sensitivity lists, and latch-inference traps.
2. **First-Class Generative Diffusion Holes (`diffuse(...)`):** Any expression or entire tile body can delegate synthesis to **`diffuse(inputs...)`** under an explicit hardware **`budget { max_cells: K, forbid: [...] }`** and **`ensure { ... }`** contract. Rather than naively lowering the spec syntax tree, the compiler:
   - Fingerprints the spec's **Fast Walsh-Hadamard (`fwhtInt32`) + Extended Binary Golay `(24, 12, d=8)`** spectrum (`Easy Bulk` vs. `Little Hard Parts`),
   - Runs **8-Octave Reverse Golden-Gaussian Diffusion** (`GoldenCausalTransformerWebGPU` + Volume-VII Barycentric CFG) to synthesize a compact word-level Yosys cell DAG meeting the cell budget, and
   - Refuses to accept any candidate until **4-Tier Compositional Tiled SMT** proves **`100.000%` `CONFIRMED` (`UNSAT` Qualified Stake)** across all $2^W$ inputs (catching even `1-in-16` or `1-in-1,048,576` pinhole corners via `.vcd` counterexample superduction!).
3. **Compositional Tile Pipelines (`pipeline`):** Multi-tile chip architectures compose `tile` blocks as typed dataflow graphs, automatically invoking **Chiral Portal Dual-Sheet Detangling** (`cw(\pi)` cutwidth minimization) and hierarchical Yosys module instantiation.
4. **Full Silicon Round-Trip (`GHIL -> Yosys write_json -> Synthesizable Verilog-2005 -> RTL Parity Proof`):**
   $$\texttt{.ghil} \xrightarrow{\text{Diffusion + SMT Stake}} \text{Pre-\texttt{techmap} Yosys \texttt{write\_json}} \xrightarrow{\text{Backend Emitter}} \text{Synthesizable Verilog (\texttt{.v})} \xrightarrow{\text{Re-Ingest Miter}} \texttt{CONFIRMED (UNSAT)}$$

---

## 2. Formal EBNF Grammar (`GHIL` v1.0)

```ebnf
Program        ::= ( TileDecl | PipelineDecl )*

TileDecl       ::= "tile" Ident "(" ParamList? ")" "->" "(" ParamList ")"
                   ClauseBlock*
                   "{" Stmt* "}"

PipelineDecl   ::= "pipeline" Ident "(" ParamList? ")" "->" "(" ParamList ")"
                   ClauseBlock*
                   "{" PipeStmt* "}"

ParamList      ::= Param ( "," Param )*
Param          ::= Ident ":" Type

Type           ::= ( "u" | "i" ) Digits       (* Exact width: u1, u4, u8, u16, u32, u64, i16, ... *)
                 | "bool"                     (* Alias for u1 *)

ClauseBlock    ::= BudgetClause | RequireClause | EnsureClause

BudgetClause   ::= "budget"  "{" BudgetEntry ( ","? BudgetEntry )* "}"
BudgetEntry    ::= "max_cells" ":" IntLit
                 | "octaves"   ":" IntLit
                 | "cfg_k"     ":" IntLit
                 | "forbid"    ":" "[" IdentList? "]"

RequireClause  ::= "require" "{" ( Expr ";" )+ "}"   (* Emits formal Yosys `$assume` *)
EnsureClause   ::= "ensure"  "{" ( Expr ";" )+ "}"   (* Emits formal Yosys `$assert` + Diffusion Oracle *)

Stmt           ::= StateDecl
                 | LetStmt
                 | NextStmt
                 | AssignOutStmt
                 | ReturnStmt

StateDecl      ::= "state" Ident ":" Type "=" Expr ";"     (* Lowers to clocked `$adff` / `$dff` register *)
LetStmt        ::= "let" Ident ( ":" Type )? "=" Expr ";"  (* Pure SSA combinational wire *)
NextStmt       ::= "next" Ident "=" Expr ";"               (* Synchronous next-cycle state transition *)
AssignOutStmt  ::= Ident "=" Expr ";"                      (* Output port assignment *)
ReturnStmt     ::= "return" Expr ";"                       (* Single-output shorthand *)

PipeStmt       ::= "let" IdentList "=" Ident "(" ArgList? ")" ";"   (* Sub-tile instantiation *)
                 | AssignOutStmt
                 | ReturnStmt

Expr           ::= IfExpr
                 | DiffuseExpr
                 | LogicalOrExpr

IfExpr         ::= "if" Expr "{" Expr "}" "else" ( IfExpr | "{" Expr "}" )
DiffuseExpr    ::= "diffuse" "(" ArgList? ")"              (* Generative Golden-Gaussian Synthesis Hole *)

LogicalOrExpr  ::= LogicalAndExpr ( "||" LogicalAndExpr )*
LogicalAndExpr ::= BitOrExpr      ( "&&" BitOrExpr )*
BitOrExpr      ::= BitXorExpr     ( "|"  BitXorExpr )*
BitXorExpr     ::= BitAndExpr     ( "^"  BitXorExpr )*
BitAndExpr     ::= EqExpr         ( "&"  BitAndExpr )*
EqExpr         ::= RelExpr        ( ( "==" | "!=" ) RelExpr )*
RelExpr        ::= ShiftExpr      ( ( "<" | "<=" | ">" | ">=" ) ShiftExpr )*
ShiftExpr      ::= AddExpr        ( ( "<<" | ">>" ) AddExpr )*
AddExpr        ::= MulExpr        ( ( "+" | "-" ) MulExpr )*
MulExpr        ::= UnaryExpr      ( "*" UnaryExpr )*
UnaryExpr      ::= ( "~" | "!" | "-" ) UnaryExpr | PrimaryExpr
PrimaryExpr    ::= IntLit | CallExpr | Ident | "(" Expr ")"
CallExpr       ::= ( "min" | "max" | "clamp" | "mux" ) "(" ArgList ")"
```

---

## 3. Type System & Exact Hardware Lowering Semantics

### 3.1 Arbitrary Finite-Width Bit-Vector Types (`u1..u256`, `i1..i256`, `bool`)
- Every port, `let` binding, and `state` register carries an exact static bit-width $W \ge 1$ and signedness $s \in \{\texttt{false}, \texttt{true}\}$.
- No implicit C-style integer promotion traps: binary operators on `(W_a, W_b)` widen operands to $W = \max(W_a, W_b)$ (zero-extending `uW`, sign-extending `iW`) and wrap modulo $2^W$ on output assignment.
- Relational and logical operators (`==`, `!=`, `<`, `<=`, `>`, `>=`, `&&`, `||`, `!`) evaluate to `u1` (`bool`), zero-extending automatically when combined in arithmetic/bitwise expressions (e.g. `min(a - b, 8) ^ (a == b)`).

### 3.2 Implicit Clock & Reset Discipline for `state` / `next` (Zero `always_ff` Boilerplate)
- A `tile` with **zero** `state` declarations is **purely combinational**: no `clk` or `rst` ports are synthesized.
- A `tile` with **one or more** `state r: uW = init_val;` declarations is **synchronous sequential**:
  - The compiler automatically injects `input wire clk` and `input wire rst` ports on the module boundary.
  - Each `state r: uW = K;` + `next r = d_expr;` pair lowers directly to a word-level Yosys **`$adff`** cell (`CLK_POLARITY = 1`, `ARST_POLARITY = 1`, `ARST_VALUE = K`, `CLK = clk`, `ARST = rst`, `D = d_expr`, `Q = r`)—and in emitted Verilog-2005 lowers to a clean `always @(posedge clk or posedge rst)` block using non-blocking `<=` updates.
  - Because `r` always refers to the current cycle's `$adff` output `Q` and `next r` drives `D`, **read-after-write ordering bugs and accidental combinational latches are structurally impossible in `GHIL`**.

### 3.3 Word-Level Operator $\to$ Pre-`techmap` Yosys Cell Mapping

| `GHIL` Construct | Yosys `write_json` Cell(s) | Synthesizable Verilog-2005 Emission |
| :--- | :--- | :--- |
| `a + b`, `a - b`, `a * b` | `$add`, `$sub`, `$mul` | `assign y = a + b;`, `a - b;`, `a * b;` |
| `a & b`, `a \| b`, `a ^ b`, `~a` | `$and`, `$or`, `$xor`, `$not` | `assign y = a & b;`, `a \| b;`, `a ^ b;`, `~a;` |
| `a << b`, `a >> b` (`uW` / `iW`) | `$shl`, `$shr` / `$sshr` | `assign y = a << b;`, `a >> b;` / `$signed(a) >>> b;` |
| `a == b`, `a != b`, `a < b`, `a <= b` | `$eq`, `$ne`, `$lt`, `$le` | `assign y = (a == b);`, `(a < b);`, ... |
| `if c { t } else { f }` | `$mux` (`S = c, B = t, A = f`) | `assign y = c ? t : f;` |
| `min(a, b)` / `max(a, b)` | `$lt(a, b)` + `$mux` | `assign lt = (a < b); assign y = lt ? a : b;` |
| `state r: uW = K; next r = d;` | `$adff` (`ARST_VALUE = K`) | `always @(posedge clk or posedge rst) if (rst) r <= K; else r <= d;` |
| `require { p; }` / `ensure { q; }` | `$assume` / `$assert` (`EN = 1'b1`) | `` `ifdef FORMAL assume(p); assert(q); `endif `` |
| `diffuse(a, b)` + `ensure { y == E; }` | **Diffused Minimal Yosys Cell DAG** | Clean word-level `wire` + `assign` netlist of the diffused Qualified-Stake DAG! |

---

## 4. Generative Diffusion Holes (`diffuse(...)`) & Qualified-Stake Compilation

When a `tile` body contains `diffuse(x_0, ..., x_{m-1})`:

1. **Specification Oracle Extraction:** The compiler extracts the target functional specification $F^*(x_0, \dots, x_{m-1})$ from the `ensure { out == Expr; }` contract (supporting arbitrary `if/else`, `min`/`max`/`clamp`, arithmetic, comparisons, and bitwise logic).
2. **Walsh-Hadamard + Golay-24 Spectral Profiling:** `profileCircuitSpecComplexity` computes the exact Walsh spectrum $\widehat{W}(F^*)$, measuring linear (`deg <= 1`), quadratic (`deg == 2`), and **hard nonlinear (`deg >= 3`) / rare pinhole corner** fractions, encoding the 12-bit spectral summary into a 24-bit Extended Binary Golay codeword $\Sigma \in \mathcal{G}_{24}$.
3. **Dawn WebGPU Golden-Gaussian Synthesis + Counterexample Superduction:**
   - Invokes `GoldenCircuitDiffusionEngine` (`GoldenCausalTransformerWebGPU` Dirty-Dorf DCA + Volume-VII Integer Barycentric CFG) under `budget.max_cells` and `budget.forbid`.
   - Every candidate DAG is lowered to Pre-`techmap` Yosys `write_json` alongside the formal `$assert` equivalence miter against the `ensure` specification and checked by **`verifyVerilogOrYosysDesign`**.
   - If pure neural denoising lands on a `98.4%` near-miss (missing a "little hard part" like a `1-in-16` diagonal `$eq` pinhole or MSB saturation cliff), the SMT counterexample witness drives superductive pinpoint refinement until **`verdict === CONFIRMED` (`UNSAT` = `100.000%` Qualified Stake)** + Lingo SHA-256 `ΨCryptoSeal`.
   - If the `budget` forbids an expensive cell (e.g. `forbid: [$mul]` or tight `max_cells`), the engine searches for an algebraically equivalent compact cell identity (for instance, synthesizing `(a + b)` or carry-save identities within the permitted palette!).

---

## 5. Concrete `GHIL` Examples

### Example A — Generative Diffusion Tile with Pinhole + Saturation Contract
```rust
tile GuardedPinholeAlu(a: u4, b: u4) -> (y: u4)
  budget { max_cells: 4, octaves: 8, cfg_k: 3, forbid: [$mul] }
  ensure {
    y == (min(a - b, 8) ^ (if a == b { 1 } else { 0 }));
  }
{
  return diffuse(a, b);
}
```

### Example B — Explicit Clocked Sequential Tile (Saturating Packet Token Bucket)
```rust
tile TokenBucketRegulator(inflow: u4, drain: u4) -> (level: u4, throttled: u1)
  require {
    inflow <= 4;
    drain <= 4;
  }
  ensure {
    level <= 12;
    throttled == (if level >= 10 { 1 } else { 0 });
  }
{
  state bucket: u4 = 0;
  let grown: u4 = min(bucket + inflow, 12);
  let next_lvl: u4 = if grown >= drain { grown - drain } else { 0 };
  next bucket = next_lvl;
  level = bucket;
  throttled = if bucket >= 10 { 1 } else { 0 };
}
```

### Example C — Hierarchical Multi-Tile Chip Pipeline
```rust
pipeline SmartSensorCore(raw_a: u4, raw_b: u4, drain: u4) -> (credit_level: u4, alert: u1)
{
  let delta = GuardedPinholeAlu(raw_a, raw_b);
  let clamped_inflow = min(delta, 4);
  let credit_level, alert = TokenBucketRegulator(clamped_inflow, drain);
}
```

---

## 6. Silicon Back-End Verification Invariant (Round-Trip Closure)

Every compiled `GHIL` program returns:
1. **`yosysJson`:** Schema-valid Pre-`techmap` Yosys `write_json` IR (`validateYosysJsonSchema(yosysJson).valid === true`), ready for `yosys -p "read_json design.json; synth; ..."`.
2. **`verilogSource`:** Clean, human-readable, standard **Synthesizable Verilog-2005 / SystemVerilog RTL** (`emitSynthesizableVerilogFromYosysJson(yosysJson)`), ready for any commercial or open-source ASIC/FPGA flow (OpenLane, Vivado, Quartus, Verilator, Yosys).
3. **`qualifiedStakeCertificate`:** Kleene-3 `CONFIRMED` (`UNSAT`) formal proof + Lingo SHA-256 `ΨCryptoSeal`, plus **Round-Trip RTL Equivalence Verification** re-ingesting the emitted `verilogSource` via `emulateVerilogToYosysJson` and proving `0` behavioral discrepancy between `GHIL`, `Yosys JSON`, and `Synthesizable Verilog`!
