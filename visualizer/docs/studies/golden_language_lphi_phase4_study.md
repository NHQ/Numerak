# Stage-0 R&D Study 2 (Phase 4B — Continuation): $L_\varphi$, an AST-First Typed Golden Programming Language with Algebraic Product/Sum Types, `BandCDCL_Gloat252` Static Checking, and Zero-Leakage Anti-Unification Library Learning

**Companion Verification Harness:** `golden_lang_lphi_phase4b_probe.mjs` (`0.26 s`, exit `0`)  
**Audited Baseline Harness:** `self_evolving_language_phase4_probe.mjs` (executed & audited)  
**Numerak Substrate Consumed (Read-Only):** `GoldenBooleanLogic.js`, `GoldenProcessSpec.js`, `GoldenASTTokenizer.js`, `runtime_init.js` (live Dawn WebGPU)

---

## 1. Honest Audit of the Prior Phase 4 Probe & Clarifying "Product"

Before building the continuation, we executed and audited `self_evolving_language_phase4_probe.mjs`. Two distinct components were inside it:

1. **WebGPU Multi-Walker `PAWS_GLOAT252` Kernel (Valid & Clean):**
   - `N = 55, C = 21` (`32` walkers): **`32/32` solved** in `105.314 ms` (`1.69x` vs. projected sequential CPU `177.84 ms`), **`0` parity mismatches**, **`0` floats in WGSL**.
   - `N = 89, C = 21` (`64` walkers): **`61/64` solved** in `175.564 ms` (`2.63x` vs. projected sequential CPU `461.35 ms`), **`0` parity mismatches**, **`0` floats in WGSL**.
2. **The Earlier "`L_phi`" Section (NOT a real programming language, plus an answer-leakage bug!):**
   - **What it actually was:** A flat **4-slot untyped straight-line integer register machine** (`(opIdx, srcA, srcB)` over `r[0..7]`) — no AST trees, no algebraic types, no `let`-bindings, no functions, no branching, no recursion, and no parser/syntax.
   - **Trivial SAT check (`lines 215–218`):** Passed unit clauses `[1], [2], [3], [4]` to `solveBandCDCLGloat252` — always trivially `SAT`, verifying nothing about the synthesized program.
   - **Answer-leakage bug in `extractMdlMacros` (`lines 297–310`):** Macros were **hardcoded templates** (`MACRO_XOR_BPHI`, `MACRO_DIFF_SQ`). In our actual run, Epoch 1 **failed** `bphi_xor_consensus` (`INCONCLUSIVE`), only solving `bphi_nand_gate` in `9` tokens — yet `triggersOn: (rec) => rec.task.includes('xor') || rec.costTokens >= 9` fired on `costTokens >= 9` and injected the exact `MACRO_XOR_BPHI` oracle! Epoch 2 then trivially solved `bphi_xor_consensus` (3 tokens) and `bphi_xnor_agree` (6 tokens) using the leaked oracle.

### Disambiguating "Product"
Three completely different uses of "product" collided across Phases 2–4:
- **Scalar multiplication** (`a * b`, `MUL` in `BASE_OPS`) — *not* what a programming language product means.
- **Product types ($A \times B$) in an algebraic AST** — tuples, pairs `(x, y)` with `fst`/`snd`, and named records/structs, dual to **Sum / Coproduct types ($A + B$)** (`inl`, `inr`, tagged unions, `match`).
- **"By-product" / Deliverable** — a real programming language emerging *as a by-product* of Numerak's pure-integer $\mathcal{B}_\varphi$ + QCSP + `BandCDCL_Gloat252` stack (and note Phase 2's "product/multiplicative logic" refers to Goguen's t-norm $\otimes_G$, distinct from product types $A \times B$).

### AST-First vs. Self-Learned Language Design
**You should NEVER evolve raw concrete syntax strings.** The right architecture (the DreamCoder / Stitch / e-graph paradigm, aligned with Numerak's `GoldenASTTokenizer.js`) is **AST-First Core + Self-Evolving Typed Library Second**:
1. **Fix a tiny, total, statically typed core AST** (product types $A \times B$, sum types $A + B$, `let`, `ifK3`, bounded `foldFib`, pure-integer $\mathcal{B}_\varphi$/`Gloat252` primitives).
2. **Attach multiple interchangeable concrete syntaxes** (human-readable ML/Rust syntax + positive pushdown-automaton prefix token stream with `0%` syntax errors by construction).
3. **Evolve the *standard library / vocabulary* strictly over verified typed ASTs** via structural anti-unification (Plotkin LGG) gated by exact Minimum Description Length (**MDL**) and non-trivial `BandCDCL_Gloat252` static checking.

---

## 2. $L_\varphi$ Core v0.1 Architecture (Implemented & Verified)

Implemented in `golden_lang_lphi_phase4b_probe.mjs` (`0` scalar multiplication ops needed anywhere!):

- **Types:**
  $$\tau ::= \texttt{Int} \mid \texttt{BPhi}\;(\tilde{L}_7) \mid \texttt{K3} \mid \texttt{Unit} \mid \tau_1 \times \tau_2\;(\texttt{Prod}) \mid \tau_1 + \tau_2\;(\texttt{Sum})$$
- **Core AST Expressions:**
  - Variables & binders: `var(x)`, `let x = e1 in e2`, library `call(lib_k, args...)`
  - **Product types ($\tau_1 \times \tau_2$):** `(e1, e2)` (`pair`), `fst(p)`, `snd(p)`
  - **Sum types ($\tau_1 + \tau_2$):** `inl(e)`, `inr(e)`, `match s { inl(l) => e1, inr(r) => e2 }`
  - **Total control & bounded recursion:** `ifK3(c, eConf, eInc, eRef)` (3-way Kleene total branch), `foldFib(steps, init, |acc| step)` (guaranteed termination; verified demo: `foldFib(6, (0, 1), |st| (snd(st), iAdd(fst(st), snd(st)))) => [8, 13]`)
  - **Pure-integer golden logic & arithmetic:** `bNeg`, `bAnd`, `bOr`, `toK3_strict`, `toK3_split`, `iAdd`, `iSub`, `iMin`, `iMax`
- **Dual Syntax Verification:**
  - **`54/54`** bidirectional ML `printML` ↔ `parseML` AST round-trips (`0%` syntax errors).
  - **`54/54`** positive Pushdown Automaton (open-slot arity stack invariant) prefix-token validations (`0%` syntax errors).

---

## 3. Genuine Non-Trivial `BandCDCL_Gloat252` Static Verifier (`0` Float Ops)

Compiles discrete one-hot type inference (`8`-type finite universe including `Prod` and `Sum`), branch exhaustiveness (`Sum` left/right and `K3` all 3 verdicts), monotone positive capability inclusion, and Zeckendorf `'11'` resource/effect exclusions into **real CNF clauses** solved by `solveBandCDCLGloat252`:

| Check | Expected | Verdict | CNF Vars | Clauses | Props | Conflicts | Float Ops | Inferred Root Type |
|---|---|---|---:|---:|---:|---:|---:|---|
| `valid_product_demorgan` (`[1,0,1,0,0,1]`) | `CONFIRMED` | `CONFIRMED` | `72` | `313` | `72` | `0` | `0` | `(BPhi * BPhi)` |
| `valid_sum_match_exhaustive` | `CONFIRMED` | `CONFIRMED` | `68` | `331` | `68` | `0` | `0` | `BPhi` |
| `valid_foldFib_product_state` | `CONFIRMED` | `CONFIRMED` | `98` | `488` | `98` | `0` | `0` | `(Int * Int)` |
| **Unannotated inference** (`let q = (x, toK3_strict(y)) in snd(q)`) | `K3` | `CONFIRMED` | `74` | `353` | — | — | `0` | **`K3`** |
| `reject_type_mismatch_bAnd_Int_BPhi` | `REFUTED` | `REFUTED` | `42` | `185` | `3` | `1` | `0` | `null` |
| `reject_fst_on_scalar_Int` | `REFUTED` | `REFUTED` | `26` | `115` | `1` | `1` | `0` | `null` |
| `reject_non_exhaustive_sum_match` | `REFUTED` | `REFUTED` | `60` | `271` | `0` | `0` | `0` | `null` |
| `reject_non_exhaustive_ifK3` | `REFUTED` | `REFUTED` | `45` | `204` | `0` | `0` | `0` | `null` |
| `reject_zeckendorf_11_effect_conflict` (`[0,1,1,0,1]`) | `REFUTED` | `REFUTED` | `31` | `118` | `5` | `1` | `0` | `null` |

---

## 4. Zero-Leakage Plotkin Anti-Unification & Strict MDL Library Evolution

Using **ZERO hardcoded templates**, every pair of verified typed sub-ASTs undergoes **Plotkin Least General Generalization (`antiUnify`)** with consistent hole aliasing and strict hole-type matching. Candidates are accepted **only if** `uses >= 2` and **strict zero-discount MDL** is strictly positive:
$$\Delta\mathrm{MDL}(d) = \sum_{p \in \mathcal{C}} \big(|p| - |\mathrm{rewrite}(p, d)|\big) - (|d.\text{body}| + 1) > 0.$$

### Anti-Bloat Negative Control
On a tiny 3-program corpus containing `bOr($0, bNeg($1))` 3 times, `grossSaved = 3 < defCost = 5` ($\Delta\mathrm{MDL} = -2$), so promotion was **correctly rejected** (`promoted: false`).

### Autonomous Hierarchical Discovery (`MAX_AST_SIZE = 8`, 25 Typed Tasks)

| Epoch | Active / Solved | Corpus AST Nodes (Mean) | Auto-Discovered Library Abstractions (ZERO Templates) | Uses | Gross Saved / Def Cost / $\Delta\mathrm{MDL}$ |
|---:|---:|---:|---|---:|---|
| **0** | `15` / **`15`** | `86 -> 74` (`4.93`) | `lib_0 : (BPhi, BPhi) -> BPhi = bOr($0, bNeg($1))` *(Kleene-Dienes implication)*<br>`lib_1 : (BPhi, BPhi) -> BPhi = bNeg(bAnd($0, $1))` *(Kleene-$\varphi$ NAND)* | `6`<br>`6` | `6 / 5 / +1`<br>`6 / 5 / +1` |
| **1** | `21` / **`19`** | `104` (`5.47`) | *(none crossed strict $\Delta\mathrm{MDL} > 0$ yet; unlocked 4 new compositional tasks!)* | — | — |
| **2** | `25` / **`20`** | `112 -> 100` (`5.00`) | **`lib_2 : (BPhi, BPhi) -> BPhi = bAnd(lib_0($0, $1), lib_0($1, $0))`** *(2nd-order hierarchical bi-implication `↔` built on `lib_0`!)* | `3` | `12 / 8 /` **`+4`** |

### Before-vs.-After Ablation (Same `MAX_AST_SIZE = 8` Budget)
- **Without library learning:** **`16 / 25`** tasks solved (`9` unsolved: `bphi_both_imps_pair`, `bphi_xor_k3`, `pair_equiv_bphi`, `bphi_equiv_k3`, `bphi_xor_pair_with_and`, `bphi_xor_xnor_pair`, `pair_xor_k3`, `bphi_xnor_k3`, `interval_order_control`).
- **With genuine Plotkin anti-unification MDL:** **`20 / 25`** tasks solved (**`+4` unlocked**, including `bphi_both_imps_pair`, `bphi_xor_k3`, `bphi_equiv_k3`, `bphi_xnor_k3`, plus every rewritten program re-verified against both the functional oracle and `BandCDCL_Gloat252`!).
- **Honest out-of-domain control:** `interval_order_control` (`(Int * Int) -> (Int * Int)` requiring size `11` `(iMin(fst(p), snd(p)), iMax(fst(p), snd(p)))`) stayed **unsolved** because no recurring `Int`-interval abstraction existed in Epoch 0. Also note `lib_2` (promoted at the *end* of Epoch 2) immediately shrinks `pair_equiv_bphi` from size `11` to size `5` (`lib_2(fst(p), snd(p))`) for an Epoch 3 pass.

### Live Numerak WebGPU QCSP Dispatch over the Discovered Library
Using `GoldenProcessRunner.runGPU` (`Dawn WebGPU`, `verifyGpuParityInline: true`) with binary op vocabulary `['bAnd', 'bOr', 'lib_0', 'lib_1', 'lib_2']` on `bphi_both_imps_pair : (BPhi, BPhi) -> (BPhi * BPhi)`:
- **Verdict:** **`KLEENE3.CONFIRMED`**
- **Synthesized AST:** **`(lib_0(y, x), lib_0(x, y))`**
- **CPU/GPU Parity Mismatches:** **`0`**

---

## 5. Next Steps for Turning $L_\varphi$ into a Full Language

1. **Unify `L_phi` AST with `GoldenASTTokenizer.js`:** Add opcodes for `PAIR`, `FST`, `SND`, `INL`, `INR`, `MATCH`, `LET`, `IF_K3`, `FOLD_FIB`, and `CALL_LIB` inside the positive `[0..255]` PDA token space so causal transformers & QCSP share the exact same AST.
2. **Polymorphic / Named-Record Layer:** Desugar named records `{ val: BPhi, conf: BPhi }` to canonical `Prod` trees and extend the `BandCDCL_Gloat252` verifier to support parametric type variables (`forall a b. (a * b) -> (b * a)`).
3. **E-Graph + Anti-Unification Compression:** Note that during synthesis on $\tilde{L}_7$, the solver discovered the De Morgan equivalence `(x ∧ y) ∨ ¬(x ∨ y) == (¬x ∨ y) ∧ (x ∨ ¬y)` automatically; pairing `antiUnify` with a small pure-integer $\mathcal{B}_\varphi$ rewrite e-graph unlocks algebraic factorization before MDL mining.
4. **Target Lowering:** Compile verified total `L_phi` ASTs directly to pure-integer `GLOAT16_UNIFORM_252` JS/WGSL compute kernels (`0` floats, guaranteed termination via `foldFib`).
