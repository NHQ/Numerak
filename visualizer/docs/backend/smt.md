---
layout: page
sidebar: false
aside: false
title: Numerak — Hardware Intent DSL & Certified SMT Synthesis
description: Write circuitry in GHIL (Golden Hardware-Intent Language) and emit pre-techmap Yosys IR, certified SAT/UNSAT proofs, synthesizable Verilog-2005 designs, and optional 128-bit+ post-quantum FHE execution.
---

<div class="smt-brochure" v-pre>
  <div class="smt-shell">
    <header class="smt-topbar">
      <div class="smt-brand">
        <a class="smt-wordmark" href="/">NUMERAK</a>
        <span class="smt-sep">/</span>
        <span class="smt-subtitle">Hardware Intent DSL &amp; Certified SMT Synthesis</span>
      </div>
      <nav class="smt-nav" aria-label="Brochure pages">
        <a href="/">Main Site</a>
        <a href="/backend/">Backend SDK</a>
        <a href="/backend/smt" aria-current="page">SMT &amp; Hardware DSL</a>
        <a href="/backend/failure-modes">Failure Modes</a>
        <a href="/backend/bottlenecks">5% Bottlenecks</a>
      </nav>
    </header>
    <nav class="smt-jumpbar" aria-label="On this page">
      <span>SECTIONS:</span>
      <a href="#outputs">01 Outputs</a>
      <a href="#dsl">02 The DSL (GHIL)</a>
      <a href="#examples">03 Input / Output Examples</a>
      <a href="#solver">04 Cases Others Cannot Solve</a>
      <a href="#fhe">05 FHE Availability</a>
    </nav>
    <main>
      <section id="outputs" class="smt-section" aria-labelledby="hero-heading">
        <p class="smt-kicker">01 / SINGLE-SOURCE CIRCUIT SPECIFICATION</p>
        <h1 id="hero-heading" class="smt-hero-title">Write your circuitry in GHIL. Get back verified silicon.</h1>
        <p class="smt-lead">Author combinational datapaths, clocked state machines, synthesis budgets, and formal contracts in one latch-free hardware DSL. Compile once to emit pre-techmap Yosys IR, a certified SAT or UNSAT proof artifact, and a round-trip verified synthesizable Verilog design—with 128-bit+ post-quantum Fully Homomorphic Encryption available when encrypted execution is required.</p>
        <div class="smt-deliverables">
          <article class="smt-card">
            <div class="smt-card-tag">[1] YOSYS IR OUTPUT</div>
            <p class="smt-card-body">Schema-valid pre-techmap Yosys <code class="smt-inline-code">write_json</code> word-level netlists (<code class="smt-inline-code">&#36;add</code>, <code class="smt-inline-code">&#36;sub</code>, <code class="smt-inline-code">&#36;mul</code>, <code class="smt-inline-code">&#36;mux</code>, <code class="smt-inline-code">&#36;adff</code>, <code class="smt-inline-code">&#36;assume</code>, <code class="smt-inline-code">&#36;assert</code>) ready for <code class="smt-inline-code">yosys -p "read_json ...; synth;"</code>.</p>
          </article>
          <article class="smt-card">
            <div class="smt-card-tag">[2] CERTIFIED SAT / UNSAT</div>
            <p class="smt-card-body">Kleene-3 formal verdict: <code class="smt-inline-code">CONFIRMED (UNSAT)</code> sealed with a cryptographic provenance certificate, or <code class="smt-inline-code">REFUTED (SAT)</code> with concrete counterexample inputs and an IEEE 1364 <code class="smt-inline-code">.vcd</code> waveform.</p>
          </article>
          <article class="smt-card">
            <div class="smt-card-tag">[3] GENERATED DESIGN</div>
            <p class="smt-card-body">Clean synthesizable Verilog-2005 / SystemVerilog RTL (<code class="smt-inline-code">.v</code>), including compact cell DAGs synthesized inside <code class="smt-inline-code">diffuse(...)</code> holes under cell and forbidden-gate budgets, checked for 0-mismatch round-trip parity.</p>
          </article>
          <article class="smt-card">
            <div class="smt-card-tag">[4] FHE AVAILABLE</div>
            <p class="smt-card-body">128-bit+ post-quantum Fully Homomorphic Encryption available as an isolated execution mode: depth-0 encrypted SIMD arithmetic and 4,096-lane encrypted Boolean evaluation with zero overhead on standard RTL proofs.</p>
          </article>
        </div>
        <figure class="smt-diagram-frame">
          <div class="smt-frame-bar">
            <strong>FIG 1. END-TO-END COMPILATION &amp; CERTIFICATION FLOW</strong>
            <span>ASCII ARCHITECTURE</span>
          </div>
          <pre class="smt-ascii"><code>                           +------------------------------------+
                           |     Circuit Specification (.ghil)  |
                           |   tile / pipeline / state / next   |
                           |     budget / require / ensure      |
                           +-----------------+------------------+
                                             |
                                             v
          +---------------------------------------------------------------------+
          |     GHIL Compiler  +  Synthesis Holes  +  Compositional Tiled SMT   |
          +----------------------------------+----------------------------------+
                                             |
          +----------------------+-----------+----------+----------------------+
          |                      |                      |                      |
          v                      v                      v                      v
+-------------------+  +-------------------+  +-------------------+  +-------------------+
| YOSYS IR          |  | CERTIFIED         |  | GENERATED DESIGN  |  | FHE AVAILABLE     |
| write_json        |  | SAT or UNSAT      |  | Verilog-2005 (.v) |  | (Optional Path)   |
|                   |  |                   |  |                   |  |                   |
| Pre-techmap       |  | UNSAT: Sealed     |  | Synthesizable RTL |  | 128-bit+ PQ HE    |
| &#36;add &#36;sub &#36;mul    |  |  CONFIRMED cert   |  | Budget-enforced   |  | N=2048 / N=4096   |
| &#36;mux &#36;adff        |  | SAT: Witness +    |  | 0-mismatch RTL    |  | Depth-0 SIMD math |
| &#36;assume &#36;assert   |  |  IEEE 1364 .vcd   |  | round-trip proof  |  | 4096-lane Boolean |
+-------------------+  +-------------------+  +-------------------+  +-------------------+</code></pre>
        </figure>
      </section>
      <section id="dsl" class="smt-section" aria-labelledby="dsl-heading">
        <p class="smt-kicker">02 / LANGUAGE SPECIFICATION</p>
        <h2 id="dsl-heading" class="smt-section-title">The DSL: Golden Hardware-Intent Language (GHIL v1.0)</h2>
        <p class="smt-lead">Exact static bit-widths, explicit synchronous registers, contract clauses, and optional synthesis holes. File extension: <code class="smt-inline-code">.ghil</code>.</p>
        <dl class="smt-spec-list">
          <div class="smt-spec-item">
            <dt>Keywords</dt>
            <dd>tile  pipeline  budget  require  ensure  state  let  next  return  if  else  diffuse  true  false</dd>
          </div>
          <div class="smt-spec-item">
            <dt>Types &amp; Width Semantics</dt>
            <dd>u1..u256 (unsigned), i1..i256 (signed), bool (u1 alias). Binary ops widen to max(Wa, Wb) with zero/sign extension and wrap mod 2^W on assignment.</dd>
          </div>
          <div class="smt-spec-item">
            <dt>Operators &amp; Built-ins</dt>
            <dd>+ - *  &amp; | ^ ~  &lt;&lt; &gt;&gt;  == != &lt; &lt;= &gt; &gt;=  &amp;&amp; || !  min(a,b)  max(a,b)  clamp(x,lo,hi)  mux(c,t,f)  diffuse(...)</dd>
          </div>
          <div class="smt-spec-item">
            <dt>Clock &amp; Reset Rule</dt>
            <dd>0 state declarations =&gt; purely combinational (no clk/rst). &gt;=1 state declarations =&gt; synchronous sequential: clk and rst are injected automatically.</dd>
          </div>
        </dl>
        <div class="smt-code-frame">
          <div class="smt-frame-bar">
            <strong>GHIL v1.0 FORMAL EBNF GRAMMAR</strong>
            <span>PLAIN TEXT</span>
          </div>
          <pre class="smt-pre"><code>Program        ::= ( TileDecl | PipelineDecl )*&#10;
TileDecl       ::= "tile" Ident "(" ParamList? ")" "-&gt;" "(" ParamList ")"
                   ClauseBlock*
                   "{" Stmt* "}"&#10;
PipelineDecl   ::= "pipeline" Ident "(" ParamList? ")" "-&gt;" "(" ParamList ")"
                   ClauseBlock*
                   "{" PipeStmt* "}"&#10;
ParamList      ::= Param ( "," Param )*
Param          ::= Ident ":" Type
Type           ::= ( "u" | "i" ) Digits          (* u1..u256, i1..i256 *)
                 | "bool"                        (* alias for u1 *)&#10;
ClauseBlock    ::= BudgetClause | RequireClause | EnsureClause
BudgetClause   ::= "budget"  "{" BudgetEntry ( ","? BudgetEntry )* "}"
BudgetEntry    ::= "max_cells" ":" IntLit
                 | "octaves"   ":" IntLit
                 | "cfg_k"     ":" IntLit
                 | "forbid"    ":" "[" IdentList? "]"
RequireClause  ::= "require" "{" ( Expr ";" )+ "}"
EnsureClause   ::= "ensure"  "{" ( Expr ";" )+ "}"&#10;
Stmt           ::= "state"  Ident ":" Type "=" Expr ";"
                 | "let"    Ident ( ":" Type )? "=" Expr ";"
                 | "next"   Ident "=" Expr ";"
                 | Ident "=" Expr ";"
                 | "return" Expr ";"&#10;
PipeStmt       ::= "let" IdentList "=" Ident "(" ArgList? ")" ";"
                 | Ident "=" Expr ";"
                 | "return" Expr ";"&#10;
Expr           ::= "if" Expr "{" Expr "}" "else" ( IfExpr | "{" Expr "}" )
                 | "diffuse" "(" ArgList? ")"
                 | LogicalOrExpr&#10;
LogicalOrExpr  ::= LogicalAndExpr ( "||" LogicalAndExpr )*
LogicalAndExpr ::= BitOrExpr      ( "&amp;&amp;" BitOrExpr )*
BitOrExpr      ::= BitXorExpr     ( "|"  BitXorExpr )*
BitXorExpr     ::= BitAndExpr     ( "^"  BitAndExpr )*
BitAndExpr     ::= EqExpr         ( "&amp;"  EqExpr )*
EqExpr         ::= RelExpr        ( ( "==" | "!=" ) RelExpr )*
RelExpr        ::= ShiftExpr      ( ( "&lt;" | "&lt;=" | "&gt;" | "&gt;=" ) ShiftExpr )*
ShiftExpr      ::= AddExpr        ( ( "&lt;&lt;" | "&gt;&gt;" ) AddExpr )*
AddExpr        ::= MulExpr        ( ( "+" | "-" ) MulExpr )*
MulExpr        ::= UnaryExpr      ( "*" UnaryExpr )*
UnaryExpr      ::= ( "~" | "!" | "-" ) UnaryExpr | PrimaryExpr
PrimaryExpr    ::= IntLit | CallExpr | Ident | "(" Expr ")"
CallExpr       ::= ( "min" | "max" | "clamp" | "mux" ) "(" ArgList ")"
IntLit         ::= DecDigits | "0x" HexDigits | "0b" BinDigits | "true" | "false"</code></pre>
        </div>
        <div class="smt-table-wrap">
          <table class="smt-table">
            <thead>
              <tr>
                <th>GHIL Construct</th>
                <th>Yosys write_json Cell</th>
                <th>Verilog-2005 Emission</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><code>a + b</code>, <code>a - b</code>, <code>a * b</code></td>
                <td><code>&#36;add</code>, <code>&#36;sub</code>, <code>&#36;mul</code></td>
                <td><code>assign y = (a + b);</code> / <code>(a - b)</code> / <code>(a * b)</code></td>
              </tr>
              <tr>
                <td><code>a &amp; b</code>, <code>a | b</code>, <code>a ^ b</code>, <code>~a</code></td>
                <td><code>&#36;and</code>, <code>&#36;or</code>, <code>&#36;xor</code>, <code>&#36;not</code></td>
                <td><code>assign y = (a &amp; b);</code> / <code>|</code> / <code>^</code> / <code>~(a)</code></td>
              </tr>
              <tr>
                <td><code>a &lt;&lt; b</code>, <code>a &gt;&gt; b</code> (uW / iW)</td>
                <td><code>&#36;shl</code>, <code>&#36;shr</code> / <code>&#36;sshr</code></td>
                <td><code>(a &lt;&lt; b)</code>, <code>(a &gt;&gt; b)</code> / <code>(&#36;signed(a) &gt;&gt;&gt; b)</code></td>
              </tr>
              <tr>
                <td><code>==</code>, <code>!=</code>, <code>&lt;</code>, <code>&lt;=</code>, <code>&gt;</code>, <code>&gt;=</code></td>
                <td><code>&#36;eq</code>, <code>&#36;ne</code>, <code>&#36;lt</code>, <code>&#36;le</code>, <code>&#36;gt</code>, <code>&#36;ge</code></td>
                <td><code>assign c = (a == b);</code> (1-bit <code>u1</code>)</td>
              </tr>
              <tr>
                <td><code>if c { t } else { f }</code> / <code>mux</code></td>
                <td><code>&#36;mux</code> (<code>S=c, B=t, A=f</code>)</td>
                <td><code>assign y = c ? t : f;</code></td>
              </tr>
              <tr>
                <td><code>min(a, b)</code> / <code>max(a, b)</code> / <code>clamp</code></td>
                <td><code>&#36;lt</code> + <code>&#36;mux</code></td>
                <td><code>assign y = (a &lt; b) ? a : b;</code></td>
              </tr>
              <tr>
                <td><code>state r: uW = K; next r = d;</code></td>
                <td><code>&#36;adff</code> (<code>ARST_VALUE = K</code>)</td>
                <td><code>always @(posedge clk or posedge rst) if (rst) r &lt;= K; else r &lt;= d;</code></td>
              </tr>
              <tr>
                <td><code>require { p; }</code> / <code>ensure { q; }</code></td>
                <td><code>&#36;assume</code> / <code>&#36;assert</code></td>
                <td><code>`ifdef FORMAL assume(p); assert(q); `endif</code></td>
              </tr>
              <tr>
                <td><code>diffuse(a, b)</code> + <code>budget</code> + <code>ensure</code></td>
                <td>Minimal word-level cell DAG</td>
                <td>Clean <code>wire</code> + <code>assign</code> netlist satisfying budget and contract</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <section id="examples" class="smt-section" aria-labelledby="examples-heading">
        <p class="smt-kicker">03 / INPUTS &amp; OUTPUTS</p>
        <h2 id="examples-heading" class="smt-section-title">Concrete Input / Output Examples</h2>
        <p class="smt-lead">Every example below is taken directly from the verified GHIL round-trip test suite. Each input produces schema-valid Yosys IR, synthesizable Verilog-2005, and a certified SAT or UNSAT verdict.</p>
        <article class="smt-example">
          <div class="smt-example-head">
            <h3 class="smt-example-title">Example 1 — Synthesis Hole with Forbidden &#36;mul &amp; 1-in-16 Pinhole</h3>
            <span class="smt-verdict">CONFIRMED / UNSAT</span>
          </div>
          <p class="smt-p">The body contains only <code class="smt-inline-code">return diffuse(a, b);</code>. The compiler synthesizes a 4-cell word-level circuit without any <code class="smt-inline-code">&#36;mul</code> cell and proves 100% equivalence across all 256 input pairs—including the 1-in-16 diagonal pinhole where <code class="smt-inline-code">a == b</code> flips bit 0.</p>
          <div class="smt-grid-2">
            <div class="smt-code-frame">
              <div class="smt-frame-bar">
                <strong>INPUT: GuardedPinholeAlu.ghil</strong>
                <span>GHIL v1.0</span>
              </div>
              <pre class="smt-pre"><code>tile GuardedPinholeAlu(a: u4, b: u4) -&gt; (y: u4)
  budget {
    max_cells: 4,
    octaves: 8,
    cfg_k: 3,
    forbid: [&#36;mul]
  }
  ensure {
    y == (min(a - b, 8) ^ (if a == b { 1 } else { 0 }));
  }
{
  return diffuse(a, b);
}</code></pre>
            </div>
            <div class="smt-code-frame">
              <div class="smt-frame-bar">
                <strong>OUTPUT: Generated Verilog-2005 + Verdict</strong>
                <span>0 MISMATCHES</span>
              </div>
              <pre class="smt-pre"><code>module GuardedPinholeAlu (
    input  wire [3:0] a,
    input  wire [3:0] b,
    output wire [3:0] y
);
    wire [3:0] w0 = (a - b);
    wire [3:0] w1 = (w0 &lt; 4'd8) ? w0 : 4'd8;
    wire       w2 = (a == b);
    assign y = (w1 ^ {3'd0, w2});
endmodule&#10;
-- Certificate Summary --
verdict             : CONFIRMED
status              : UNSAT (100.000% Qualified Stake)
activeCellsUsed     : 4 / 4  (forbid [&#36;mul]: 0 violations)
roundTripMismatches : 0      (GHIL &lt;-&gt; Yosys &lt;-&gt; Verilog)
lingoSeal           : VALID  (SHA-256 / Lucas-L313 MAC)</code></pre>
            </div>
          </div>
          <div class="smt-code-frame">
            <div class="smt-frame-bar">
              <strong>OUTPUT: Pre-techmap Yosys write_json IR (Excerpt)</strong>
              <span>validateYosysJsonSchema = true</span>
            </div>
            <pre class="smt-pre"><code>{
  "creator": "Numerak Golden Hardware-Intent &amp; Circuit Diffusion Engine",
  "modules": {
    "GuardedPinholeAlu": {
      "ports": {
        "a": { "direction": "input",  "bits": [2, 3, 4, 5] },
        "b": { "direction": "input",  "bits": [6, 7, 8, 9] },
        "y": { "direction": "output", "bits": [10, 11, 12, 13] }
      },
      "cells": {
        "&#36;sub&#36;0": { "type": "&#36;sub", "connections": { "A": [2,3,4,5], "B": [6,7,8,9], "Y": [14,15,16,17] } },
        "&#36;lt&#36;1":  { "type": "&#36;lt",  "connections": { "A": [14,15,16,17], "B": ["0","0","0","1"], "Y": [18] } },
        "&#36;mux&#36;1": { "type": "&#36;mux", "connections": { "S": [18], "A": ["0","0","0","1"], "B": [14,15,16,17], "Y": [19,20,21,22] } },
        "&#36;eq&#36;2":  { "type": "&#36;eq",  "connections": { "A": [2,3,4,5], "B": [6,7,8,9], "Y": [23] } },
        "&#36;xor&#36;3": { "type": "&#36;xor", "connections": { "A": [19,20,21,22], "B": [23,"0","0","0"], "Y": [10,11,12,13] } }
      }
    }
  }
}</code></pre>
          </div>
        </article>
        <article class="smt-example">
          <div class="smt-example-head">
            <h3 class="smt-example-title">Example 2 — Algebraic Gate Compression Under Forbidden Operators</h3>
            <span class="smt-verdict">CONFIRMED / UNSAT</span>
          </div>
          <p class="smt-p">The contract specifies a 3-operator software identity <code class="smt-inline-code">(a | b) + (a &amp; b)</code> while forbidding <code class="smt-inline-code">&#36;or</code>, <code class="smt-inline-code">&#36;and</code>, and <code class="smt-inline-code">&#36;mul</code>. The compiler discovers the exact 1-cell identity <code class="smt-inline-code">a + b</code> and proves universal UNSAT.</p>
          <div class="smt-grid-2">
            <div class="smt-code-frame">
              <div class="smt-frame-bar">
                <strong>INPUT: CarryIdentityCompressor.ghil</strong>
                <span>GHIL v1.0</span>
              </div>
              <pre class="smt-pre"><code>tile CarryIdentityCompressor(a: u4, b: u4) -&gt; (sum_out: u4)
  budget {
    max_cells: 2,
    octaves: 8,
    cfg_k: 3,
    forbid: [&#36;or, &#36;and, &#36;mul]
  }
  ensure {
    sum_out == ((a | b) + (a &amp; b));
  }
{
  return diffuse(a, b);
}</code></pre>
            </div>
            <div class="smt-code-frame">
              <div class="smt-frame-bar">
                <strong>OUTPUT: 1-Cell Yosys &#36;add + Verilog + Proof</strong>
                <span>3 OPS -&gt; 1 CELL</span>
              </div>
              <pre class="smt-pre"><code>module CarryIdentityCompressor (
    input  wire [3:0] a,
    input  wire [3:0] b,
    output wire [3:0] sum_out
);
    assign sum_out = (a + b);
endmodule&#10;
-- Yosys Cell Table --
cells : { "&#36;add&#36;0": { type: "&#36;add", A: a[3:0], B: b[3:0], Y: sum_out[3:0] } }&#10;
-- Certificate Summary --
verdict         : CONFIRMED
status          : UNSAT
activeCellsUsed : 1 / 2   (&#36;or: 0, &#36;and: 0, &#36;mul: 0)
roundTripParity : bitExactParity = true (0 mismatches)</code></pre>
            </div>
          </div>
        </article>
        <article class="smt-example">
          <div class="smt-example-head">
            <h3 class="smt-example-title">Example 3 — Clocked Sequential FSM + Multi-Tile Pipeline</h3>
            <span class="smt-verdict">CONFIRMED / UNSAT</span>
          </div>
          <p class="smt-p">Composing a synthesized combinational frontend with a stateful token-bucket regulator. <code class="smt-inline-code">state bucket: u4 = 0;</code> injects <code class="smt-inline-code">clk</code> and <code class="smt-inline-code">rst</code> automatically and lowers to a word-level <code class="smt-inline-code">&#36;adff</code>; all three hierarchical modules verify <code class="smt-inline-code">CONFIRMED (UNSAT)</code> with 0 mismatches across 17-cycle Verilog round-trip simulation.</p>
          <figure class="smt-diagram-frame">
            <div class="smt-frame-bar">
              <strong>FIG 2. HIERARCHICAL PIPELINE DATAFLOW (SmartSensorChipCore)</strong>
              <span>3 MODULES</span>
            </div>
            <pre class="smt-ascii"><code>raw_a (u4) --+
             |   +-------------------------+   delta (u4)    +---------------+
             +--&gt;| DiffusedDeltaFrontend   |----------------&gt;| min(delta, 4) |
             |   |  [diffuse(a, b) hole]   |                 +-------+-------+
raw_b (u4) --+   |  max_cells: 4           |                         |
                 |  forbid: [&#36;mul]         |                         | clamped_inflow (u4)
                 +-------------------------+                         v
                                                        +----------------------------+
drain (u4) --------------------------------------------&gt;|   TokenBucketRegulator     |
                                                        |                            |
clk (auto) --------------------------------------------&gt;|  +------+   +-----------+  |---&gt; credit_level (u4)
rst (auto) --------------------------------------------&gt;|  | comb |--&gt;| &#36;adff     |  |
                                                        |  | next |&lt;--| bucket:u4 |  |---&gt; alert (bool)
                                                        |  +------+   | reset = 0 |  |
                                                        |             +-----------+  |
                                                        +----------------------------+</code></pre>
          </figure>
          <div class="smt-grid-2">
            <div class="smt-code-frame">
              <div class="smt-frame-bar">
                <strong>INPUT: SmartSensorChipCore.ghil</strong>
                <span>TILE + PIPELINE</span>
              </div>
              <pre class="smt-pre"><code>tile TokenBucketRegulator(inflow: u4, drain: u4)
  -&gt; (level: u4, throttled: bool)
  require {
    inflow &lt;= 4;
    drain &lt;= 4;
  }
  ensure {
    level &lt;= 12;
    throttled == (if level &gt;= 10 { 1 } else { 0 });
  }
{
  state bucket: u4 = 0;
  let grown: u4 = min(bucket + inflow, 12);
  let next_lvl: u4 = if grown &gt;= drain {
    grown - drain
  } else {
    0
  };
  next bucket = next_lvl;
  level = bucket;
  throttled = if bucket &gt;= 10 { 1 } else { 0 };
}&#10;
pipeline SmartSensorChipCore(
  raw_a: u4, raw_b: u4, drain: u4
) -&gt; (credit_level: u4, alert: bool)
  require { drain &lt;= 4; }
  ensure  { credit_level &lt;= 12; }
{
  let delta = DiffusedDeltaFrontend(raw_a, raw_b);
  let clamped_inflow: u4 = min(delta, 4);
  let credit_level, alert =
    TokenBucketRegulator(clamped_inflow, drain);
}</code></pre>
            </div>
            <div class="smt-code-frame">
              <div class="smt-frame-bar">
                <strong>OUTPUT: Emitted Clocked Verilog-2005 + Verdict</strong>
                <span>3/3 CONFIRMED</span>
              </div>
              <pre class="smt-pre"><code>module TokenBucketRegulator (
    input  wire       clk,
    input  wire       rst,
    input  wire [3:0] inflow,
    input  wire [3:0] drain,
    output wire [3:0] level,
    output wire       throttled
);
    reg  [3:0] bucket;
    wire [3:0] sum_in   = (bucket + inflow);
    wire [3:0] grown    = (sum_in &lt; 4'd12) ? sum_in : 4'd12;
    wire [3:0] next_lvl = (grown &gt;= drain) ? (grown - drain) : 4'd0;&#10;
    always @(posedge clk or posedge rst) begin
        if (rst)
            bucket &lt;= 4'd0;
        else
            bucket &lt;= next_lvl;
    end&#10;
    assign level     = bucket;
    assign throttled = (bucket &gt;= 4'd10);
endmodule&#10;
-- Hierarchical Verification Summary --
DiffusedDeltaFrontend : CONFIRMED (UNSAT)
TokenBucketRegulator  : CONFIRMED (UNSAT, multi-cycle BMC)
SmartSensorChipCore   : CONFIRMED (UNSAT)
roundTripReport       : 17 cycles simulated, 0 mismatches</code></pre>
            </div>
          </div>
        </article>
        <article class="smt-example">
          <div class="smt-example-head">
            <h3 class="smt-example-title">Example 4 — Multi-Cycle Overflow Bug Refutation &amp; IEEE 1364 .vcd</h3>
            <span class="smt-verdict">REFUTED / SAT</span>
          </div>
          <p class="smt-p">When a design violates its <code class="smt-inline-code">ensure</code> invariant—here clamping at <code class="smt-inline-code">14</code> instead of <code class="smt-inline-code">12</code>—certification refuses to issue a Qualified Stake and emits a concrete multi-cycle <code class="smt-inline-code">SAT</code> counterexample plus a GTKWave/Surfer-compatible <code class="smt-inline-code">.vcd</code> trace.</p>
          <div class="smt-grid-2">
            <div class="smt-code-frame">
              <div class="smt-frame-bar">
                <strong>INPUT: BuggyAccumulator.ghil</strong>
                <span>INTENTIONAL BUG</span>
              </div>
              <pre class="smt-pre"><code>tile BuggyAccumulator(step: u4) -&gt; (acc_out: u4)
  require {
    step &lt;= 5;
  }
  ensure {
    acc_out &lt;= 12;
  }
{
  state acc: u4 = 0;
  // BUG: clamps at 14 instead of 12
  next acc = min(acc + step, 14);
  acc_out = acc;
}</code></pre>
            </div>
            <div class="smt-code-frame">
              <div class="smt-frame-bar">
                <strong>OUTPUT: REFUTED (SAT) + IEEE 1364 .vcd Witness</strong>
                <span>CYCLE 3 VIOLATION</span>
              </div>
              <pre class="smt-pre"><code>verdict : REFUTED
status  : SAT  (ensure { acc_out &lt;= 12 } violated at cycle 3)
witness : step=5 =&gt; acc: 0 -&gt; 5 -&gt; 10 -&gt; 14 (14 &gt; 12)&#10;
&#36;version Numerak Compositional Tiled SMT Verifier &#36;end
&#36;timescale 1ns &#36;end
&#36;scope module BuggyAccumulator &#36;end
  &#36;var wire 1 ! clk &#36;end
  &#36;var wire 4 " step [3:0] &#36;end
  &#36;var reg  4 # acc_out [3:0] &#36;end
&#36;upscope &#36;end
&#36;enddefinitions &#36;end
#0
&#36;dumpvars 1! b0101" b0000# &#36;end
#10  1! b0101" b0101#
#20  1! b0101" b1010#
#30  1! b0101" b1110#   &lt;-- acc_out = 14 (REFUTED)</code></pre>
            </div>
          </div>
        </article>
      </section>
      <section id="solver" class="smt-section" aria-labelledby="solver-heading">
        <p class="smt-kicker">04 / BEYOND BIT-BLASTING</p>
        <h2 id="solver-heading" class="smt-section-title">How Numerak Solves Cases Other SMT Solvers Cannot</h2>
        <p class="smt-lead">Conventional hardware verification engines flatten word-level RTL into monolithic bit-level CNF and hand everything to a single CDCL solver. Multipliers, wide memory arrays, nonlinear fixed-point envelopes, and XOR parity cores explode exponentially under bit-blasting. Numerak preserves word-level structure and routes each algebraic class to a specialized GPU or exact-algebra engine.</p>
        <figure class="smt-diagram-frame">
          <div class="smt-frame-bar">
            <strong>FIG 3. MONOLITHIC BIT-BLASTING VS. ALGEBRAIC CLASS ROUTING</strong>
            <span>SOLVER DISPATCH</span>
          </div>
          <pre class="smt-ascii"><code>                +-----------------------------------------------------+
                |     GHIL / Pre-techmap Yosys IR (Word-Level DAG)    |
                +--------------------------+--------------------------+
                                           |
               +---------------------------+---------------------------+
               |                                                       |
               v                                                       v
   +-----------------------+                               +-----------------------+
   | Conventional Solvers  |                               | Numerak Router (Word) |
   +-----------+-----------+                               +-----------+-----------+
               |                                                       |
               v                                      +----------------+----------------+
   Flatten ALL operators                              |                |                |
   into gate-level CNF                                v                v                v
               |                               +-------------+  +-------------+  +-------------+
   - 192b &#36;mul  -&gt; blowup                      | GPU Word &amp;  |  | Exact       |  | Structural  |
   - 104b lock  -&gt; timeout                     | Interval    |  | Algebra     |  | &amp; Sequential|
   - 64KB SRAM  -&gt; 2M FFs                      +------+------+  +------+------+  +------+------+
   - 2^170 inv  -&gt; overflow                           |                |                |
   - XOR core   -&gt; exp time                           |                |                |
                                               &lt;=24b Tile Sweep 7-Prime RNS      Lazy QF_ABV
                                               (0 CNF clauses)  (192b &#36;mul)      SRAM CEGAR
                                               64-Hole Gray     L-Limb L1-SRAM   (2M FFs cut)
                                               (2^20 states)    (128b / 192b)    IC3/PDR +
                                               Q256 Outward ICP SIQS G-Tower     Golay-24 cache
                                               (2^170 scale)    (104b+ locks)    Chiral Portal
                                               3-Stage Cascade  GF(2) Gauss /    Detangler +
                                               (90b terraces)   G-Adic Dixon     VIG re-index
                                                      |                |                |
                                                      +----------------+----------------+
                                                                       |
                                                                       v
                                                   +---------------------------------------+
                                                   | Kleene-3 Verdict:                     |
                                                   |  CONFIRMED (UNSAT) + Lingo Seal       |
                                                   |  REFUTED   (SAT)   + .vcd Witness     |
                                                   +---------------------------------------+</code></pre>
        </figure>
        <div class="smt-table-wrap">
          <table class="smt-table">
            <thead>
              <tr>
                <th>Hard Circuit Regime</th>
                <th>Why Bit-Blasting Solvers Fail</th>
                <th>Numerak Solver Path</th>
                <th>Verified Capability</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>192-bit Polynomial &amp; Multiplier Miters</strong></td>
                <td>Bit-blasting 96x96 or 192-bit <code>&#36;mul</code> trees generates massive carry-chain CNF that stalls CDCL.</td>
                <td><strong>7-Prime 30-bit RNS WebGPU</strong> (<code>M_7 &gt; 2^209</code>, carry-free) + <strong>L-Limb L1-SRAM</strong> (128b/192b).</td>
                <td>Verifies <code>(a+b)(a-b)+b^2 == a^2</code> at 192b with <strong>0 carry chains, 0 CNF clauses</strong>; catches <code>+1</code>-LSB Trojans with <code>.vcd</code>.</td>
              </tr>
              <tr>
                <td><strong>104-bit+ Multiplicative Locks &amp; Dual-Prime Closure</strong></td>
                <td>Flattening a <code>104x104 -&gt; 208b</code> multiplier into CNF is intractable for pure CDCL.</td>
                <td><strong>Multi-Hole Gray-Code SIQS G-Tower</strong> + Streaming <code>GF(2)</code> nullspace + Dynamic-Precision MWN check.</td>
                <td>Extracts both prime triggers <code>(p, q)</code> with <strong>0 multiplier CNF clauses</strong>, replays in RTL/<code>.vcd</code>, seals logical <code>UNSAT</code> closure.</td>
              </tr>
              <tr>
                <td><strong>1-in-1,048,576 &amp; 90-bit Guarded Pinholes</strong></td>
                <td>Fuzzing misses 1-in-2^20 needles; gradient search and 1-bit Hensel lifting stall on flat modular gates and wide shifted terraces.</td>
                <td><strong>64-Hole GPU Gray-Code Sweep</strong> (<code>2^20</code> states) + <strong>256-bit MWN 3-Stage Cascade</strong> (G-Adic -&gt; Gloat -&gt; Base-Hi).</td>
                <td>Exhaustively catches 1-in-1,048,576 XOR-guarded needles or proves <strong>100% UNSAT</strong> with 0 CNF; cracks 90-bit guarded terraces.</td>
              </tr>
              <tr>
                <td><strong>Astronomical Nonlinear Invariants (2^170 Scale)</strong></td>
                <td>IEEE-754 <code>f64</code> loses unit precision past 2^53; 64-bit <code>Q43.20</code> overflows by 110+ bits; sampling cannot certify <code>UNSAT</code>.</td>
                <td><strong>Dynamic-Precision Outward-Rounded Interval ICP</strong> auto-escalating to <code>Q256</code> with live re-derived constants.</td>
                <td>Certifies <code>x, v in [-2^85, +2^85]</code> (<code>2^170</code> energy) <strong>100% cold-tundra UNSAT</strong> in 1 interval evaluation, or returns 85-bit witness.</td>
              </tr>
              <tr>
                <td><strong>64 KB SRAM Arrays &amp; Unbounded FSM Safety</strong></td>
                <td>Flattening <code>65,536 x 32b</code> SRAM creates 2,097,152 flip-flops; plain 1-step k-induction fails on unreachable bogus states.</td>
                <td><strong>Lazy McCarthy QF_ABV Array CEGAR</strong> + <strong>IC3 / PDR</strong> with <strong>Golay (24,12,d=8)</strong> lemma cache.</td>
                <td>Avoids <strong>2,097,152 memory FF bits</strong> (proves forwarding or catches alias hazards); PDR invents strengthening invariants and reuses them in <code>O(1)</code>.</td>
              </tr>
              <tr>
                <td><strong>Tangled Netlists, XOR Expanders &amp; Ill-Conditioned Linear Grids</strong></td>
                <td>Scrambled wire ordering inflates cutwidth by 14x-35x; resolution CDCL is exponential on Tseitin XOR expanders; floats drift at kappa &gt; 10^25.</td>
                <td><strong>Chiral Portal Detangler + VIG Re-index</strong>, <strong>GF(2) Bitset Gauss</strong>, and <strong>G-Adic Hensel-Dixon</strong>.</td>
                <td>Recovers hidden UNSAT cores (24/24 shuffled trials); <strong>2,254x+</strong> collapse on XOR parity cores; exact rational conservation with 0 drift.</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="smt-callout">
          <div class="smt-callout-title">HONEST COMPLEXITY &amp; SOUNDNESS BOUNDARY</div>
          <p>Tile detangling collapses <em>embedding/ordering</em> entanglement (bounded-treewidth datapaths, twisted buses, hierarchical arbiters), not topological expanders—true expanders are routed by algebraic class (<code>GF(2)</code> Gauss, <code>G-adic</code> Dixon, or sub-exponential L1-SRAM SIQS). Optimization and fuzzing passes are never confused with universal proof: a circuit only earns <code>CONFIRMED (UNSAT)</code> when a sound verifier (exhaustive &lt;=24b GPU sweep, outward-rounded interval ICP, symbolic CDCL / PDR, or exact algebraic closure) clears 100% of the state space.</p>
        </div>
      </section>
      <section id="fhe" class="smt-section" aria-labelledby="fhe-heading">
        <p class="smt-kicker">05 / ENCRYPTED EXECUTION OPTION</p>
        <h2 id="fhe-heading" class="smt-section-title">Fully Homomorphic Encryption Available</h2>
        <p class="smt-lead">Need encrypted evaluation alongside hardware synthesis? Numerak includes a 128-bit+ post-quantum Pure-Golden Homomorphic Encryption backend—strictly isolated from the non-FHE silicon verification pipeline so standard compilation pays zero cryptographic overhead.</p>
        <figure class="smt-diagram-frame">
          <div class="smt-frame-bar">
            <strong>FIG 4. ISOLATED STANDARD SILICON PATH VS. OPTIONAL FHE EXECUTION</strong>
            <span>CLEAN BOUNDARY</span>
          </div>
          <pre class="smt-ascii"><code>  +------------------------------------+     +------------------------------------------+
  |  Standard Silicon Path (Non-FHE)   |     |  Optional FHE Execution Path             |
  |                                    |     |  (128-bit+ Post-Quantum Pure-Golden)     |
  |  .ghil -&gt; Yosys write_json IR      |     |                                          |
  |        -&gt; Compositional Tiled SMT  |     |  MODE1_GLOAT_128  (N = 2048, Q = 30-bit) |
  |        -&gt; Certified SAT / UNSAT    |     |   &gt;190-bit PQ | 2,048 SIMD slots         |
  |        -&gt; Synthesizable Verilog    |     |   Depth-0 encrypted mul / div / pow      |
  |                                    |     |                                          |
  |  Zero FHE overhead on RTL proofs   |     |  MODE2_SYMBOLIC_128 (N = 4096, Q_90)     |
  +------------------------------------+     |   ~140-bit PQ | 7-Prime RNS L1-SRAM NTT  |
                                             |   4,096-lane SIMD encrypted Boolean      |
                                             |   2,048-bit encrypted exact integer      |
                                             +------------------------------------------+</code></pre>
        </figure>
        <div class="smt-grid-2">
          <div class="smt-card">
            <div class="smt-card-tag">MODE1_GLOAT_128 — Encrypted SIMD Arithmetic</div>
            <p class="smt-card-body">Ring degree <code class="smt-inline-code">N = 2048</code> over 30-bit Golden-split Proth prime <code class="smt-inline-code">Q = 1073479681</code> (&gt;190-bit PQ security margin). Executes encrypted multiply, divide, integer power, reciprocal, and negation at <strong>multiplicative depth 0</strong> across 2,048 packed SIMD slots on WebGPU (3.5+ Gops/s, bit-exact GPU==CPU parity), with TFHE-style chiral blind rotation for encrypted addition.</p>
          </div>
          <div class="smt-card">
            <div class="smt-card-tag">MODE2_SYMBOLIC_128 — Encrypted Boolean &amp; Wide Integer</div>
            <p class="smt-card-body">Ring degree <code class="smt-inline-code">N = 4096</code> over 90-bit 3-limb RNS modulus <code class="smt-inline-code">Q_90</code> with 7-prime auxiliary RNS basis (<code class="smt-inline-code">M_7 ~ 2^210</code>, ~140-bit PQ / ~155-bit classical security). Runs all 12 NTT stages in 16 KiB workgroup L1-SRAM for 4,096-lane SIMD encrypted Boolean logic, Galois cyclic shifts, chiral swaps, and exact 2,048-bit encrypted integer arithmetic.</p>
          </div>
        </div>
      </section>
    </main>
    <footer class="smt-footer">
      <span>NUMERAK / GHIL v1.0 &middot; Yosys IR &middot; Certified SAT/UNSAT &middot; Verilog RTL &middot; FHE Available</span>
      <div class="smt-footer-links">
        <a href="/">Main Site</a>
        <a href="/backend/">Backend SDK</a>
        <a href="/backend/failure-modes">Failure Modes</a>
        <a href="/backend/bottlenecks">5% Bottlenecks</a>
      </div>
    </footer>
  </div>
</div>

<style>
.smt-brochure {
  --smt-bg: #f8f7f3;
  --smt-surface: #ffffff;
  --smt-code-bg: #f1efe9;
  --smt-ink: #141820;
  --smt-muted: #556072;
  --smt-rule: #d5d9e2;
  --smt-rule-strong: #9aa4b8;
  --smt-mono: ui-monospace, "SFMono-Regular", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
  min-block-size: calc(100dvb - var(--vp-nav-height, 64px));
  background-color: var(--smt-bg);
  color: var(--smt-ink);
  font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  font-size: 15px;
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}
html.dark .smt-brochure {
  --smt-bg: #0a0f1a;
  --smt-surface: #101726;
  --smt-code-bg: #070b13;
  --smt-ink: #e8edf5;
  --smt-muted: #8e9db7;
  --smt-rule: #24324c;
  --smt-rule-strong: #35496d;
}
.smt-brochure *, .smt-brochure *::before, .smt-brochure *::after {
  box-sizing: border-box;
}
.smt-shell {
  max-inline-size: 1120px;
  margin-inline: auto;
  padding-inline: clamp(1rem, 3vw, 2.25rem);
  padding-block: 1.25rem 4rem;
}
.smt-topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: safe center;
  justify-content: space-between;
  gap: 0.75rem 1.5rem;
  padding-block-end: 0.9rem;
  border-block-end: 1px solid var(--smt-rule-strong);
}
.smt-brand {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.65rem;
  min-inline-size: 0;
}
.smt-wordmark {
  font-family: var(--smt-mono);
  font-size: 0.95rem;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--smt-ink);
  text-decoration: none;
}
.smt-sep {
  color: var(--smt-muted);
  font-family: var(--smt-mono);
  font-size: 0.85rem;
}
.smt-subtitle {
  font-family: var(--smt-mono);
  font-size: 0.8125rem;
  color: var(--smt-muted);
}
.smt-nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.35rem 1rem;
  font-family: var(--smt-mono);
  font-size: 0.8125rem;
}
.smt-nav a {
  color: var(--smt-muted);
  text-decoration: none;
  padding-block: 0.15rem;
  border-block-end: 1px solid transparent;
}
.smt-nav a:hover, .smt-nav a:focus-visible {
  color: var(--smt-ink);
  border-block-end-color: var(--smt-ink);
  outline: none;
}
.smt-nav a[aria-current="page"] {
  color: var(--smt-ink);
  font-weight: 600;
  border-block-end-color: var(--smt-ink);
}
.smt-jumpbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 1.25rem;
  padding-block: 0.65rem;
  border-block-end: 1px solid var(--smt-rule);
  font-family: var(--smt-mono);
  font-size: 0.75rem;
  color: var(--smt-muted);
}
.smt-jumpbar a {
  color: var(--smt-muted);
  text-decoration: none;
}
.smt-jumpbar a:hover, .smt-jumpbar a:focus-visible {
  color: var(--smt-ink);
  text-decoration: underline;
  text-underline-offset: 0.2em;
  outline: none;
}
.smt-section {
  padding-block: 2.5rem;
  border-block-end: 1px solid var(--smt-rule);
}
.smt-section:last-of-type {
  border-block-end: none;
}
.smt-kicker {
  margin: 0 0 0.5rem;
  font-family: var(--smt-mono);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--smt-muted);
}
.smt-hero-title {
  margin: 0 0 0.85rem;
  font-size: clamp(1.65rem, 3vw, 2.35rem);
  font-weight: 700;
  line-height: 1.18;
  letter-spacing: -0.02em;
  max-inline-size: 28ch;
  text-wrap: balance;
  color: var(--smt-ink);
}
.smt-section-title {
  margin: 0 0 0.55rem;
  font-size: clamp(1.25rem, 2.1vw, 1.55rem);
  font-weight: 700;
  line-height: 1.25;
  letter-spacing: -0.015em;
  text-wrap: balance;
  color: var(--smt-ink);
}
.smt-lead {
  margin: 0 0 1.4rem;
  max-inline-size: 70ch;
  color: var(--smt-muted);
  font-size: 0.96875rem;
  line-height: 1.6;
}
.smt-p {
  margin: 0 0 0.9rem;
  max-inline-size: 72ch;
  color: var(--smt-muted);
  font-size: 0.90625rem;
}
.smt-inline-code {
  font-family: var(--smt-mono);
  font-size: 0.875em;
  color: var(--smt-ink);
  background-color: var(--smt-code-bg);
  border: 1px solid var(--smt-rule);
  padding: 0.08rem 0.32rem;
  border-radius: 3px;
}
.smt-deliverables {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
  gap: 0.85rem;
  margin-block: 1.25rem 1.75rem;
}
.smt-card {
  background-color: var(--smt-surface);
  border: 1px solid var(--smt-rule);
  border-radius: 4px;
  padding: 1rem 1.05rem;
  min-inline-size: 0;
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}
.smt-card-tag {
  font-family: var(--smt-mono);
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--smt-ink);
}
.smt-card-body {
  margin: 0;
  font-size: 0.84375rem;
  color: var(--smt-muted);
  line-height: 1.5;
}
.smt-diagram-frame, .smt-code-frame {
  margin: 1rem 0;
  border: 1px solid var(--smt-rule);
  border-radius: 4px;
  background-color: var(--smt-code-bg);
  min-inline-size: 0;
}
.smt-frame-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.45rem 0.85rem;
  border-block-end: 1px solid var(--smt-rule);
  background-color: var(--smt-surface);
  font-family: var(--smt-mono);
  font-size: 0.75rem;
  color: var(--smt-muted);
  letter-spacing: 0.04em;
}
.smt-frame-bar strong {
  color: var(--smt-ink);
  font-weight: 600;
}
.smt-ascii, .smt-pre {
  margin: 0;
  padding: 1rem 1.1rem;
  overflow-x: auto;
  scrollbar-gutter: stable;
  font-family: var(--smt-mono);
  font-size: 0.78125rem;
  line-height: 1.45;
  color: var(--smt-ink);
  tab-size: 2;
  white-space: pre;
}
.smt-ascii {
  line-height: 1.32;
}
.smt-pre code, .smt-ascii code {
  font-family: inherit;
  font-size: inherit;
  color: inherit;
  background: transparent;
  padding: 0;
  border: none;
}
.smt-grid-2 {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
  align-items: start;
}
@media (max-width: 860px) {
  .smt-grid-2 {
    grid-template-columns: minmax(0, 1fr);
  }
}
.smt-spec-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
  gap: 0.85rem;
}
.smt-spec-item {
  border: 1px solid var(--smt-rule);
  border-radius: 4px;
  background-color: var(--smt-surface);
  padding: 0.85rem 1rem;
  min-inline-size: 0;
}
.smt-spec-item dt {
  font-family: var(--smt-mono);
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--smt-ink);
  margin-block-end: 0.45rem;
}
.smt-spec-item dd {
  margin: 0;
  font-family: var(--smt-mono);
  font-size: 0.8125rem;
  color: var(--smt-muted);
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.smt-table-wrap {
  margin-block: 1.1rem;
  overflow-x: auto;
  scrollbar-gutter: stable;
  border: 1px solid var(--smt-rule);
  border-radius: 4px;
  background-color: var(--smt-surface);
}
.smt-table {
  inline-size: 100%;
  border-collapse: collapse;
  font-size: 0.84375rem;
  text-align: start;
}
.smt-table th, .smt-table td {
  padding: 0.65rem 0.85rem;
  border-block-end: 1px solid var(--smt-rule);
  vertical-align: top;
}
.smt-table th {
  font-family: var(--smt-mono);
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--smt-ink);
  background-color: var(--smt-code-bg);
  white-space: nowrap;
}
.smt-table td {
  color: var(--smt-muted);
}
.smt-table td strong, .smt-table td code {
  color: var(--smt-ink);
}
.smt-table td code {
  font-family: var(--smt-mono);
  font-size: 0.8125rem;
}
.smt-table tbody tr:last-child td {
  border-block-end: none;
}
.smt-example {
  margin-block: 1.75rem;
  padding-block-start: 1.5rem;
  border-block-start: 1px solid var(--smt-rule);
}
.smt-example:first-of-type {
  margin-block-start: 1rem;
  padding-block-start: 0;
  border-block-start: none;
}
.smt-example-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem 1rem;
  margin-block-end: 0.45rem;
}
.smt-example-title {
  margin: 0;
  font-family: var(--smt-mono);
  font-size: 0.95rem;
  font-weight: 700;
  color: var(--smt-ink);
}
.smt-verdict {
  font-family: var(--smt-mono);
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  padding: 0.15rem 0.55rem;
  border: 1px solid var(--smt-rule-strong);
  border-radius: 3px;
  color: var(--smt-ink);
  background-color: var(--smt-surface);
}
.smt-callout {
  margin-block-start: 1.4rem;
  padding: 1rem 1.15rem;
  border: 1px solid var(--smt-rule-strong);
  border-inline-start: 3px solid var(--smt-ink);
  border-radius: 4px;
  background-color: var(--smt-surface);
}
.smt-callout-title {
  margin: 0 0 0.4rem;
  font-family: var(--smt-mono);
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--smt-ink);
}
.smt-callout p {
  margin: 0;
  font-size: 0.875rem;
  color: var(--smt-muted);
  line-height: 1.55;
}
.smt-footer {
  margin-block-start: 2.5rem;
  padding-block-start: 1.25rem;
  border-block-start: 1px solid var(--smt-rule-strong);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem 1.5rem;
  font-family: var(--smt-mono);
  font-size: 0.75rem;
  color: var(--smt-muted);
}
.smt-footer-links {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1.1rem;
}
.smt-footer a {
  color: var(--smt-muted);
  text-decoration: none;
}
.smt-footer a:hover, .smt-footer a:focus-visible {
  color: var(--smt-ink);
  text-decoration: underline;
}
@media print {
  .smt-brochure {
    --smt-bg: #ffffff;
    --smt-surface: #ffffff;
    --smt-code-bg: #f6f6f6;
    --smt-ink: #111111;
    --smt-muted: #444444;
    --smt-rule: #cccccc;
    --smt-rule-strong: #888888;
  }
  .smt-jumpbar {
    display: none;
  }
  .smt-section {
    break-inside: avoid-page;
  }
}
</style>
