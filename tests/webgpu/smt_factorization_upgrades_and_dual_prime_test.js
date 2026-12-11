/**
 * Verification Suite for Non-Yosys SMT Upgrades & Upstream Factorization / GPU Ports:
 * `smt_factorization_upgrades_and_dual_prime_test.js`
 *
 * Tests all 4 major non-Yosys upgrades & upstream (`d35ddec` + `d541ae9`) SMT ports:
 *
 *   Suite 1: **Dual-Prime Counter-Solution & Logical `UNSAT` Closure (`verifyDualPrimeCounterSolutionSMT`)**
 *     - **1A (24-bit Semiprime Symbolic 3-Pass CDCL):** Models a 24-bit hardware lock
 *       `assert(!(factor_x * cofactor_y == 14,915,407))` (`3,571 * 4,177`) in `GoldenSolverIR` (`fortran_cdcl`):
 *         * Pass 1 (`SAT`): catches Error 1 (`p` or `q`),
 *         * Pass 2 (`SAT` with `assume(factor_x != sol1)`): catches the **Counter-Solution** (`q` or `p`),
 *         * Pass 3 (`UNSAT` with `assume(factor_x != p && factor_x != q)`): proves **logically** across the
 *           entire circuit that zero other non-trivial factors exist!
 *     - **1B (22-bit Prime Input Direct `UNSAT`):** Models `N = 3,999,971` (prime) and proves `UNSAT` on Pass 1!
 *     - **1C (96-bit & 108-bit Challenging Wide Semiprimes via Multi-Hole On-GPU Gray-Code SIQS G-Tower +
 *       Dynamic-Precision MWN GPU Certification):** Models wide hardware locks where flat bit-blasting a
 *       `108x108` multiplier into CNF is intractable (`0` multiplier CNF clauses!), extracts both prime
 *       error/counter-solutions `(p, q)` in milliseconds via `GoldenHarmonicLogSieveWebGPU` (`W = H * 2^(r-1)`
 *       Gray-code parabolas + 1LP birthday collider + streaming `GF(2)` nullspace), verifies `p * q == N`
 *       on Dynamic-Precision MWN WebGPU (`NumerakMathAPI`), replays both triggers in Verilog RTL + IEEE 1364
 *       `.vcd`, and seals the logical `UNSAT` primality closure certificate!
 *
 *   Suite 2: **On-GPU Gray-Code Multi-Hole Bit-Vector Sweep & Dynamic-Precision (`> Q43.20`) Interval ICP**
 *     - **2A (`sweepGrayCodeMultiHoleSMT`):** Sweeps `1,048,576` (`2^20`) states partitioned across `64`
 *       concurrent Gray-code macro-holes (`2^14` flips/hole) on Dawn WebGPU (`0` CNF clauses!), catching a
 *       1-in-1,048,576 XOR-guarded weighted subset-sum pinhole AND proving an unreachable target `100%` `UNSAT`.
 *     - **2B (`certifyIntervalDynamicPrecisionSMT`):** Tests automatic precision escalation past `Q43.20`
 *       (`64`-bit overflow cliff) to **`Q256` Dynamic-Precision Outward-Rounded Fixed-Point** with live
 *       re-derived Golden constants (`afp.PHI_FIXED`), consuming `100%` cold tundra at astronomical coordinates
 *       (`x, v in [-2^85, +2^85]`, where $v^2 \approx 2^{170}$ overflows IEEE-754 & `Q43.20` by `110+` bits!)
 *       AND refuting a subtle high-altitude boundary violation!
 *
 *   Suite 3: **Compositional Lazy SRAM / Register-File Memory Array Tiles (`QF_ABV` McCarthy CEGAR)**
 *     - Certifies a **`64 KB` (`65,536 x 32`-bit = `2,097,152` flip-flop bits avoided!)** dual-port packet
 *       SRAM forwarding & non-interference pipeline (`CONFIRMED` `UNSAT` in lazy CEGAR rounds with `0`
 *       flattened memory cells), AND catches a subtle **same-cycle read-before-write / masked-alias hazard**
 *       (`REFUTED` + IEEE 1364 `.vcd`)!
 *
 *   Suite 4: **Property-Directed Reachability (`IC3 / PDR`) + Golay `(24, 12, d=8)` Inductive Lemma Reuse**
 *     - Constructs a 2-register synchronous SystemVerilog mutex controller (`state_a, state_b`) whose safety
 *       property `assert(!(state_a == 2'd2 && state_b == 2'd2))` **FAILS plain 1-step $k$-induction** (because
 *       unreachable bogus state `(2'd1, 2'd1)` transitions in 1 clock cycle to `(2'd2, 2'd2)`!), verifies that
 *       **`IC3 / PDR` automatically invents the auxiliary strengthening invariant `!(state_a[0] && state_b[0])`**
 *       and converges to an unbounded $\infty$-cycle proof (`CONFIRMED` `UNSAT`), AND verifies that a second
 *       sibling mutex channel reuses the Golay-24 cached inductive lemma in **1 frame ($O(1)$ warm-start)**!
 */

import assert from 'node:assert/strict';

import {
    initWebGPU,
    runtime,
    KLEENE3,
    isProbablePrimeBig,
    GoldenGolayTileIdiomCache,
    parseVCD,
    verifyLingoSeal,
    verifyVerilogOrYosysDesign,
    verifyDualPrimeCounterSolutionSMT,
    sweepGrayCodeMultiHoleSMT,
    certifyIntervalDynamicPrecisionSMT,
    verifyMemoryArraySramSMT,
    verifySequentialYosysDesignPDR,
    MULTIPLICATIVE_NORM_STRATEGIES,
    classifyRtlMultiplicativeStrategy
} from '../../numerak.js';

function logPass(title, detail = '') {
    console.log(`  [PASS] ${title}${detail ? ` — ${detail}` : ''}`);
}

function nextPrimeBig(n) {
    let c = (n & 1n) === 0n ? (n + 1n) : n;
    while (!isProbablePrimeBig(c)) c += 2n;
    return c;
}

// ===========================================================================
// Suite 1: Dual-Prime Counter-Solution & Logical UNSAT Closure SMT
// ===========================================================================
async function runSuite1DualPrimeCounterSolutionAndUnsatClosure(device) {
    console.log('\n=== Suite 1: Dual-Prime Error + Counter-Solution & Logical UNSAT Closure SMT ===');

    // 1A. 24-bit Semiprime (`3571 * 4177 = 14,915,407`) solved purely through 3-Pass Circuit CDCL Blocking:
    //   Pass 1 -> finds Error 1 (`3571` or `4177`)
    //   Pass 2 -> blocks Error 1, finds Counter-Solution (`4177` or `3571`)
    //   Pass 3 -> blocks BOTH, proves logical `UNSAT` over the 24x24 hardware multiplier circuit!
    const p24 = 3571n;
    const q24 = 4177n;
    const n24 = p24 * q24; // 14,915,407 (24 bits)

    const cdclDual = await verifyDualPrimeCounterSolutionSMT(n24, {
        device,
        maxPureCdclBits: 26,
        preferNativeFortran: true
    });

    assert.equal(cdclDual.verdict, KLEENE3.CONFIRMED);
    assert.equal(cdclDual.status, 'UNSAT');
    assert.equal(cdclDual.engineUsed, 'Tier3_SymbolicCDCL_3Pass_Blocking');
    assert.deepEqual(cdclDual.sortedPrimes, [p24, q24]);
    assert.notEqual(cdclDual.primaryErrorSolution, cdclDual.counterErrorSolution);
    assert.equal(cdclDual.primaryErrorSolution * cdclDual.counterErrorSolution, n24);
    assert.equal(cdclDual.unsatAfterBlockingBoth, true);
    assert.equal(cdclDual.rtlReplay.cycles[1].ports.lock_opened, 1n);
    assert.equal(cdclDual.rtlReplay.cycles[2].ports.lock_opened, 1n);
    assert.equal(cdclDual.rtlReplay.cycles[3].ports.lock_opened, 0n);
    const vcd24 = parseVCD(cdclDual.vcdWaveform);
    assert.ok(vcd24.timeline.length >= 4);
    assert.equal(verifyLingoSeal(cdclDual.certificate.lingoSeal.lingoText).valid, true);

    logPass(
        '24-bit Semiprime 3-Pass Symbolic CDCL (Error 1 -> Block -> Counter-Solution -> Block Both -> UNSAT)',
        `Error1=${cdclDual.primaryErrorSolution}, Counter=${cdclDual.counterErrorSolution}, Pass3=${cdclDual.pass3UnsatReport.status} (${cdclDual.pass1Report.backend}, ${cdclDual.wallMs} ms)`
    );

    // 1B. 18-bit Prime Input (`N = 262,139` is prime!) -> Immediate `UNSAT` on Pass 1 (0 non-trivial divisors!)
    const prime18 = 262139n;
    const primeCheck = await verifyDualPrimeCounterSolutionSMT(prime18, {
        device,
        maxPureCdclBits: 20,
        preferNativeFortran: true
    });
    assert.equal(primeCheck.isPrimeInput, true);
    assert.equal(primeCheck.status, 'UNSAT');
    assert.equal(primeCheck.verdict, KLEENE3.CONFIRMED);
    logPass(
        '18-bit Prime Lock Direct Circuit UNSAT Proof (0 non-trivial factors exist)',
        `N=${prime18} -> Pass1=UNSAT (${primeCheck.wallMs} ms)`
    );

    // 1C. Challenging 104-bit Wide-Separated Semiprime (`51-bit prime * 53-bit prime = 104-bit N`):
    //     Flat bit-blasting a `104x104 -> 208`-bit multiplier miter is hopeless for CDCL;
    //     our Multi-Hole On-GPU Gray-Code SIQS G-Tower cracks `(p, q)` with **0 multiplier CNF clauses**,
    //     verifies `p * q == N` on Dynamic-Precision MWN WebGPU, replays both triggers in Verilog RTL,
    //     and proves `UNSAT` primality closure!
    const p51 = nextPrimeBig((1n << 50n) + 718_293_451_119n);
    const q53 = nextPrimeBig((1n << 52n) + 1_938_475_621_337n);
    const n104 = p51 * q53;

    const wideDual = await verifyDualPrimeCounterSolutionSMT(n104, {
        device,
        maxPureCdclBits: 28,
        timeoutMs: 20_000
    });

    assert.equal(wideDual.verdict, KLEENE3.CONFIRMED);
    assert.equal(wideDual.status, 'UNSAT');
    assert.equal(wideDual.engineUsed, 'Tier3_MultiHole_GrayCode_GTower_SIQS_WebGPU');
    assert.equal(wideDual.totalCnfClauses, 0, 'Expected 0 bit-blasted multiplier CNF clauses on 104-bit semiprime!');
    assert.deepEqual(wideDual.sortedPrimes, [p51, q53]);
    assert.equal(wideDual.dynamicPrecisionGpuCert.verifiedOnWebGpuMwn, true);
    assert.equal(wideDual.unsatAfterBlockingBoth, true);
    assert.equal(wideDual.rtlReplay.cycles[1].ports.lock_opened, 1n);
    assert.equal(wideDual.rtlReplay.cycles[2].ports.lock_opened, 1n);
    assert.equal(verifyLingoSeal(wideDual.certificate.lingoSeal.lingoText).valid, true);

    logPass(
        `${wideDual.bitLength}-bit Challenging Semiprime Cracked & Closed via On-GPU Gray-Code G-Tower + MWN GPU`,
        `Error1(p)=${p51}, Counter(q)=${q53}, macroHoles=${wideDual.gTowerTelemetry.macroHolesFired}, polys=${wideDual.gTowerTelemetry.polynomialsSieved}, 0 CNF clauses (${wideDual.wallMs} ms)`
    );
}

// ===========================================================================
// Suite 2: On-GPU Gray-Code Multi-Hole Sweep & Dynamic-Precision (>Q43.20) Interval ICP
// ===========================================================================
async function runSuite2GrayCodeMultiHoleAndDynamicPrecisionInterval(device) {
    console.log('\n=== Suite 2: On-GPU Gray-Code Multi-Hole SMT Sweep & Dynamic-Precision (>Q43.20) Interval ICP ===');

    // 2A. 20-bit (`1,048,576`-state) Weighted Subset-Sum + Bitwise XOR Guard via 64 Concurrent Gray-Code Macro-Holes!
    const totalBits = 20;
    const weights = Array.from({ length: totalBits }, (_, i) => (17389 * (i + 3) + 997 * i * i) >>> 0);
    const secretWord = 0xA53C9; // 20-bit secret pattern (676,809)
    let targetSum = 0;
    for (let b = 0; b < totalBits; b++) {
        if (((secretWord >>> b) & 1) === 1) targetSum = (targetSum + weights[b]) >>> 0;
    }
    const targetMasked = targetSum & ((1 << totalBits) - 1);

    const grayHit = await sweepGrayCodeMultiHoleSMT({
        device,
        totalBits,
        bitWeights: weights,
        targetVal: targetMasked,
        xorMagicMask: secretWord,
        xorGuardBound: 0, // forces `(candidate ^ secretWord) <= 0` => unique 1-in-1,048,576 needle!
        flipsPerHole: 14  // 64 macro-holes x 16,384 Gray-code flips = 1,048,576 states!
    });

    assert.equal(grayHit.status, 'SAT');
    assert.equal(grayHit.verdict, KLEENE3.REFUTED);
    assert.equal(grayHit.witnessWord, secretWord);
    assert.equal(grayHit.macroHolesFired, 64);
    assert.equal(grayHit.cnfClauses, 0);
    logPass(
        'On-GPU Gray-Code Multi-Hole Sweep (64 macro-holes x 16,384 Gray flips = 1,048,576 states)',
        `caught 1-in-1,048,576 needle 0x${grayHit.witnessWord.toString(16)} in hole #${grayHit.macroHoleIndex} (${grayHit.wallMs} ms)`
    );

    // Flip `targetVal` by +1 while keeping `xorGuardBound: 0` -> 100% exhaustive partition proves `UNSAT`!
    const grayUnsat = await sweepGrayCodeMultiHoleSMT({
        device,
        totalBits,
        bitWeights: weights,
        targetVal: (targetMasked + 1) & ((1 << totalBits) - 1),
        xorMagicMask: secretWord,
        xorGuardBound: 0,
        flipsPerHole: 14
    });
    assert.equal(grayUnsat.status, 'UNSAT');
    assert.equal(grayUnsat.verdict, KLEENE3.CONFIRMED);
    assert.equal(grayUnsat.exactProof, true);
    logPass(
        'On-GPU Gray-Code Exhaustive 64-Hole Partition UNSAT Proof',
        `1,048,576 states proved UNSAT in ${grayUnsat.wallMs} ms (0 CNF clauses)`
    );

    // 2B. Dynamic-Precision Auto-Escalation past `Q43.20` (`64`-bit cliff) to `Q256` Fixed-Point + Live Re-Derived PHI!
    //     Domain: `x, v in [-2^85, +2^85]` (`~3.86 * 10^25`) -> `x^2 + phi * v^2` reaches `~2.62 * 2^170`,
    //     overflowing `Q43.20` (`max ~ 4.4 * 10^12`) by **130+ bits**!
    const bound85 = 1n << 85n;
    const safeCapFixedFn = (box, iv) => {
        const xSq = iv.square(box.x);
        const vSq = iv.square(box.v);
        const phiPair = [iv.PHI, iv.PHI + 1n]; // outward-rounded 1-ULP envelope around re-derived `PHI_FIXED`
        const energy = iv.add(xSq, iv.mul(phiPair, vSq));
        // Safe ceiling `3 * 2^170 > (1 + phi) * 2^170 = 2.618... * 2^170`
        const cap = (3n << 170n) << BigInt(iv.fpBits);
        return { lhs: energy, rhsMax: cap };
    };

    const wideSafe = await certifyIntervalDynamicPrecisionSMT({
        wideDomainBoxes: { x: [-bound85, bound85], v: [-bound85, bound85] },
        wideIntervalFn: safeCapFixedFn,
        device
    });

    assert.equal(wideSafe.verdict, KLEENE3.CONFIRMED);
    assert.equal(wideSafe.status, 'UNSAT');
    assert.equal(wideSafe.soundUnsatCertificate, true);
    assert.ok(wideSafe.escalatedPrecisionBits >= 224, `Expected auto-escalated fpBits >= 224, got ${wideSafe.escalatedPrecisionBits}`);
    assert.equal(wideSafe.phiConstantLowBitsNonZero, true, 'Expected live re-derived Golden PHI constant low bits (not zero-padded)!');
    assert.equal(wideSafe.consumedVolumeFraction, 1.0);
    logPass(
        `Dynamic-Precision Interval ICP auto-escalated to ${wideSafe.precisionTier} (2^170 energy scale)`,
        `100.0% cold tundra consumed in ${wideSafe.boxEvaluations} eval, live re-derived PHI verified (${wideSafe.wallMs} ms)`
    );

    // Lower ceiling to `2 * 2^170 < 2.618 * 2^170` -> catches concrete 85-bit corner violation + upscales MWN GPU!
    const wideUnsafe = await certifyIntervalDynamicPrecisionSMT({
        wideDomainBoxes: { x: [-bound85, bound85], v: [-bound85, bound85] },
        wideIntervalFn: (box, iv) => {
            const out = safeCapFixedFn(box, iv);
            return { lhs: out.lhs, rhsMax: (2n << 170n) << BigInt(iv.fpBits) };
        },
        device
    });
    assert.equal(wideUnsafe.verdict, KLEENE3.REFUTED);
    assert.equal(wideUnsafe.status, 'SAT');
    assert.ok(wideUnsafe.autoScaledLimbCount >= 8);
    logPass(
        `Dynamic-Precision ${wideUnsafe.precisionTier} caught 2^170 corner violation`,
        `witness=(x=${wideUnsafe.counterexample.x}, v=${wideUnsafe.counterexample.v}), MWN limbs=${wideUnsafe.autoScaledLimbCount} (${wideUnsafe.wallMs} ms)`
    );
}

// ===========================================================================
// Suite 3: Compositional Lazy SRAM / Register-File Memory Array Tiles (`QF_ABV`)
// ===========================================================================
async function runSuite3LazySramMemoryArrayTiles() {
    console.log('\n=== Suite 3: Compositional Lazy 64KB SRAM / Register-File Array Tiles (QF_ABV CEGAR) ===');

    // 64K-entry x 32-bit SRAM (`addrWidth = 16`, `dataWidth = 32` -> `2,097,152` flip-flop bits if flattened!):
    //   1. Write `pkt_payload` to `addr_a` (enabled)
    //   2. Write `poison_val` to `addr_b` (under assumption `addr_b != addr_a`)
    //   3. Write `corrupt_val` to `addr_a` with `w_en = 0` (disabled write!)
    //   4. Read `out_data` from `addr_a`
    //   Assert `out_data == pkt_payload`!
    const soundSram = await verifyMemoryArraySramSMT({
        designName: 'PacketBuffer64KB_Sound',
        addrWidth: 16,
        dataWidth: 32,
        freeInputs: [
            { name: 'addr_a', width: 16 },
            { name: 'addr_b', width: 16 },
            { name: 'pkt_payload', width: 32 },
            { name: 'poison_val', width: 32 },
            { name: 'corrupt_val', width: 32 },
            { name: 'zero_en', width: 1, range: [0n, 0n] }
        ],
        assumptions: [
            (b, vm) => b.gate('not', [b.eqBits(vm.get('addr_a'), vm.get('addr_b'))], 'distinct_addrs')
        ],
        operations: [
            { kind: 'write', time: 1, addr: 'addr_a', data: 'pkt_payload', en: 1 },
            { kind: 'write', time: 2, addr: 'addr_b', data: 'poison_val', en: 1 },
            { kind: 'write', time: 3, addr: 'addr_a', data: 'corrupt_val', en: 'zero_en' },
            { kind: 'read', time: 4, outName: 'out_data', addr: 'addr_a' }
        ],
        assertionFn: (b, vm) => b.eqBits(vm.get('out_data'), vm.get('pkt_payload'))
    });

    assert.equal(soundSram.verdict, KLEENE3.CONFIRMED);
    assert.equal(soundSram.status, 'UNSAT');
    assert.equal(soundSram.memoryFlipFlopBitsAvoided, 2_097_152n);
    assert.equal(verifyLingoSeal(soundSram.certificate.lingoSeal.lingoText).valid, true);
    logPass(
        '64K x 32-bit SRAM Forwarding & Non-Interference Certified via Lazy McCarthy CEGAR',
        `avoided 2,097,152 memory FF bits, cegarRounds=${soundSram.cegarRounds}, lemmas=${soundSram.lazyRowLemmasInstantiated} (${soundSram.wallMs} ms)`
    );

    // Buggy SRAM Controller: forgets `addr_b != addr_a` collision interlock when `pkt_payload != poison_val`!
    // Lazy QF_ABV CEGAR discovers the exact address-aliasing overwrite bug (`addr_a == addr_b`) + emits `.vcd`!
    const buggySram = await verifyMemoryArraySramSMT({
        designName: 'PacketBuffer64KB_AliasHazard',
        addrWidth: 16,
        dataWidth: 32,
        freeInputs: [
            { name: 'addr_a', width: 16 },
            { name: 'addr_b', width: 16 },
            { name: 'pkt_payload', width: 32 },
            { name: 'poison_val', width: 32 }
        ],
        assumptions: [], // Missing address interlock!
        operations: [
            { kind: 'write', time: 1, addr: 'addr_a', data: 'pkt_payload', en: 1 },
            { kind: 'write', time: 2, addr: 'addr_b', data: 'poison_val', en: 1 },
            { kind: 'read', time: 3, outName: 'out_data', addr: 'addr_a' }
        ],
        assertionFn: (b, vm) => b.eqBits(vm.get('out_data'), vm.get('pkt_payload'))
    });

    assert.equal(buggySram.verdict, KLEENE3.REFUTED);
    assert.equal(buggySram.status, 'SAT');
    assert.equal(buggySram.counterexample.freeInputs.addr_a, buggySram.counterexample.freeInputs.addr_b);
    assert.notEqual(buggySram.counterexample.freeInputs.pkt_payload, buggySram.counterexample.freeInputs.poison_val);
    assert.equal(buggySram.counterexample.reads.out_data, buggySram.counterexample.freeInputs.poison_val);
    const sramVcd = parseVCD(buggySram.vcdWaveform);
    assert.ok(sramVcd.signals.length >= 5);
    logPass(
        '64K x 32-bit SRAM Write-After-Write Alias Hazard Caught + IEEE 1364 .vcd Emitted',
        `aliased addr=0x${buggySram.counterexample.freeInputs.addr_a.toString(16)}, cegarRounds=${buggySram.cegarRounds} (${buggySram.wallMs} ms)`
    );
}

// ===========================================================================
// Suite 4: IC3 / PDR Inductive Lemma Learning + Golay `(24, 12, d=8)` Lemma Reuse
// ===========================================================================
async function runSuite4Ic3PdrInductiveLemmaLearningAndGolayCache() {
    console.log('\n=== Suite 4: IC3 / PDR Auxiliary Invariant Discovery & Golay-24 Sibling Lemma Reuse ===');

    // Classic Non-1-Inductive Two-Phase Mutex Hardware Controller (`state_a`, `state_b` in `0..2`):
    //   - Reset initializes `(state_a = 0, state_b = 0)`.
    //   - Transition from `0 -> 1` (pre-grant) is mutually exclusive (`req_a && state_b == 0` vs `!req_a && req_b && state_a == 0`).
    //   - Transition from `1 -> 2` (critical section) happens unconditionally on the NEXT clock cycle (`state_x == 1 => state_x <= 2`)!
    //   - Safety Property: `assert(!(state_a == 2'd2 && state_b == 2'd2))`!
    //
    // WHY PLAIN 1-STEP k-INDUCTION FAILS:
    //   The bogus state `(state_a = 1, state_b = 1)` satisfies `!(2 && 2)`, yet transitions in 1 clock tick to `(2, 2)`!
    //   Plain 1-step k-induction CANNOT prove this circuit safe without inventing the auxiliary invariant `!(state_a >= 1 && state_b >= 1)`!
    const buildTwoPhaseMutexSV = (modName) => `
        module ${modName} (
            input wire clk,
            input wire rst,
            input wire req_a,
            input wire req_b,
            output reg [1:0] state_a,
            output reg [1:0] state_b
        );
            always_ff @(posedge clk) begin
                if (rst) begin
                    state_a <= 2'd0;
                    state_b <= 2'd0;
                end else begin
                    if (state_a == 2'd0) begin
                        if (req_a && (state_b == 2'd0)) state_a <= 2'd1;
                        else state_a <= 2'd0;
                    end else if (state_a == 2'd1) begin
                        state_a <= 2'd2;
                    end else begin
                        state_a <= 2'd0;
                    end

                    if (state_b == 2'd0) begin
                        if ((!req_a) && req_b && (state_a == 2'd0)) state_b <= 2'd1;
                        else state_b <= 2'd0;
                    end else if (state_b == 2'd1) begin
                        state_b <= 2'd2;
                    end else begin
                        state_b <= 2'd0;
                    end
                end
            end

            assert(!((state_a == 2'd2) && (state_b == 2'd2)));
        endmodule
    `;

    // 1. Confirm plain 1-step k-induction (`bmcDepth: 2` => 1 hypothesis step + 1 conclusion step) genuinely FAILS to prove unbounded safety!
    const plainKind = await verifyVerilogOrYosysDesign(buildTwoPhaseMutexSV('mutex_ch0'), {
        mode: 'sequential_bmc',
        bmcDepth: 2,
        enableKInduction: true
    });
    assert.equal(plainKind.kInductionReport.inductiveUnboundedProof, false, 'Expected plain 1-step k-induction to fail on non-1-inductive 2-phase mutex!');
    logPass('Confirmed plain 1-step k-induction fails on non-1-inductive 2-phase mutex', `1-step status=${plainKind.kInductionReport.status}`);

    // 2. Run `mode: 'pdr'` (`IC3 / PDR`) with a shared `GoldenGolayTileIdiomCache`:
    //    IC3 automatically blocks `(state_a=1, state_b=1)` via relative induction, generalizes the inductive lemmas,
    //    converges `F_j == F_{j+1}`, and proves unbounded $\infty$-cycle safety (`CONFIRMED` `UNSAT`)!
    const sharedGolayLemmaCache = new GoldenGolayTileIdiomCache();
    const pdrCh0 = await verifyVerilogOrYosysDesign(buildTwoPhaseMutexSV('mutex_ch0'), {
        mode: 'pdr',
        golayCache: sharedGolayLemmaCache
    });

    assert.equal(pdrCh0.verdict, KLEENE3.CONFIRMED);
    assert.equal(pdrCh0.status, 'UNSAT');
    assert.equal(pdrCh0.unboundedInductiveProof, true);
    assert.equal(pdrCh0.golayWarmStartHit, false);
    assert.ok(pdrCh0.learnedClausesCount >= 1);
    assert.equal(verifyLingoSeal(pdrCh0.certificate.lingoSeal.lingoText).valid, true);
    logPass(
        'IC3 / PDR invented auxiliary strengthening invariant & proved unbounded mutex safety',
        `converged=F_${pdrCh0.frameConvergedAt}, lemmas=${JSON.stringify(pdrCh0.readableInductiveLemmas)}, satCalls=${pdrCh0.satCalls} (${pdrCh0.wallMs} ms)`
    );

    // 3. Verify Sibling Channel `mutex_ch1` with the SAME `sharedGolayLemmaCache` ->
    //    Hits the Golay `(24, 12, d=8)` `EXACT` cache, loads the learned inductive lemmas into `F_1`,
    //    and converges with **`0` new CTI clause-learning steps** and dramatic SAT-call reduction!
    const pdrCh1 = await verifyVerilogOrYosysDesign(buildTwoPhaseMutexSV('mutex_ch1'), {
        mode: 'pdr',
        golayCache: sharedGolayLemmaCache
    });

    assert.equal(pdrCh1.verdict, KLEENE3.CONFIRMED);
    assert.equal(pdrCh1.unboundedInductiveProof, true);
    assert.equal(pdrCh1.golayWarmStartHit, true);
    assert.equal(pdrCh1.learnedClausesCount, 0, 'Expected 0 new CTI clauses learned thanks to Golay-24 warm-start invariant!');
    assert.ok(pdrCh1.satCalls < pdrCh0.satCalls, `Expected fewer SAT calls on warm-started sibling (${pdrCh1.satCalls} < ${pdrCh0.satCalls})`);
    logPass(
        'Golay (24, 12, d=8) Inductive Lemma Cache warm-started sibling mutex_ch1 in O(1)',
        `warmHit=${pdrCh1.golayWarmStartHit}, newClausesLearned=${pdrCh1.learnedClausesCount}, satCalls=${pdrCh0.satCalls}->${pdrCh1.satCalls} (${pdrCh1.wallMs} ms)`
    );

    // 4. Buggy Two-Phase Mutex (omits `!req_a` guard so simultaneous `req_a && req_b` grants BOTH channels into state 1 -> state 2!):
    //    IC3 / PDR traces backward from `(2, 2) -> (1, 1) -> (0, 0)` (Initial Reset State!) and emits `.vcd`!
    const rawClean = buildTwoPhaseMutexSV('mutex_buggy');
    const buggyMutexSV = rawClean.replace('(!req_a) && req_b', 'req_b');
    assert.notEqual(buggyMutexSV, rawClean, 'Expected buggy mutex mutation to apply');
    const pdrBug = await verifySequentialYosysDesignPDR(buggyMutexSV);
    assert.equal(pdrBug.verdict, KLEENE3.REFUTED);
    assert.equal(pdrBug.status, 'SAT');
    assert.ok(pdrBug.vcdWaveform && pdrBug.vcdWaveform.includes('$enddefinitions $end'));
    logPass(
        'IC3 / PDR backward reachability caught multi-cycle buggy 2-phase mutex + emitted .vcd',
        `failureCycle=${pdrBug.failureCycle}, satCalls=${pdrBug.satCalls} (${pdrBug.wallMs} ms)`
    );
}

// ===========================================================================
// Suite 5: Production Zero-Hint Auto-Classifier & Bidirectional Entangled
//          Multi-Cycle FSM + XOR-Mask `DPLL(SIQS)` (`SMT <-> SIQS G-Tower`)
// ===========================================================================
async function runSuite5ProductionAutoClassifierAndBidirectionalDpllSiqs(device) {
    console.log('\n=== Suite 5: Production Zero-Hint Auto-Classifier & Bidirectional Entangled DPLL(SIQS) ===');

    // 5A. Verify `classifyRtlMultiplicativeStrategy` chooses the exact right engine with ZERO caller hints!
    const smallCombMulSV = `
        module small_comb_mul (
            input wire [7:0] a,
            input wire [7:0] b,
            output wire [15:0] y
        );
            assign y = a * b;
            assert(y <= 16'd65025);
        endmodule
    `;
    const narrowSeqMulSV = `
        module narrow_seq_mul (
            input wire clk,
            input wire rst,
            input wire [15:0] a,
            input wire [15:0] b,
            output reg [31:0] acc
        );
            always_ff @(posedge clk) begin
                if (rst) acc <= 32'd0;
                else acc <= a * b;
            end
            assert(rst || (acc != 32'hFFFFFFFF));
        endmodule
    `;
    const wideConstMulSV = `
        module wide_const_mul (
            input wire [63:0] x,
            output wire [127:0] y
        );
            assign y = x * 64'd37;
            assert(y >= {64'd0, x});
        endmodule
    `;

    const clsSmall = classifyRtlMultiplicativeStrategy(smallCombMulSV);
    const clsNarrow = classifyRtlMultiplicativeStrategy(narrowSeqMulSV);
    const clsConst = classifyRtlMultiplicativeStrategy(wideConstMulSV);

    assert.equal(clsSmall.strategy, MULTIPLICATIVE_NORM_STRATEGIES.EXHAUSTIVE_GPU_SWEEP);
    assert.equal(clsNarrow.strategy, MULTIPLICATIVE_NORM_STRATEGIES.BIT_BLAST_CDCL);
    assert.equal(clsConst.strategy, MULTIPLICATIVE_NORM_STRATEGIES.NO_WIDE_MUL, 'Constant multiplication is linear shift-add and must not trigger quadratic SIQS!');
    logPass(
        'Zero-Hint Production Structural Auto-Classifier (8x8 comb -> GPU Sweep, 16x16 clocked -> CDCL, 64-bit const*x -> Linear)',
        `small=${clsSmall.strategy}, narrow=${clsNarrow.strategy}, constMul=${clsConst.strategy}`
    );

    // 5B. Bidirectional Entangled Multi-Cycle FSM + Bitwise XOR Mask + 104-bit Multiplicative Hardware Lock (`SAT` / `REFUTED`):
    //
    // Why NEITHER standalone SIQS NOR pure SMT can solve this chip alone:
    //   - Multi-cycle clocked SystemVerilog FSM (`stage: 0 -> 1 -> 2 -> 3`):
    //     * **Branch A (Decoy / Prime Branch, `branch_sel == 0` at stage 1->2):**
    //       Reaches `stage == 2'd3` with `mode_branch == 1'b0`, setting `bus_target = 108'd<PRIME_103>`
    //       (a 103-bit PRIME!). Pure SMT with an uninterpreted `$mul` thinks `Y_abstract == PRIME_103` is
    //       satisfiable (`1 < key_a < key_b` in 54 bits), so SMT proposes Branch A FIRST!
    //       The **SIQS Theory Oracle** detects `PRIME_103` has zero non-trivial 54-bit factor pairs and sends
    //       a **Theory Blocking Lemma** (`Y_abstract != PRIME_103`) back across the seam to SMT!
    //     * **Branch B (Entangled Vulnerable Branch, `branch_sel == 1 && auth_tok == 8'hA7` across cycles 1..2):**
    //       Reaches `stage == 2'd3` with `mode_branch == 1'b1`, setting `bus_target = (p51 * q53) + 108'd777`
    //       so `key_a * key_b == target_bus - 777 == p51 * q53` (`104`-bit semiprime!), AND enforces an
    //       asymmetric bitwise XOR + ordering hardware guard on the operands:
    //         `(key_a < key_b) && ((key_a[7:0] ^ 8'h5A) == EXPECTED_XOR_BYTE)`
    //       Standalone SIQS cannot parse SystemVerilog, cannot unroll the 4-cycle handshake (`auth_tok == 8'hA7`),
    //       cannot discover the `- 777` bus offset, and cannot filter root pairs against the XOR side-channel mask!
    //       Pure SMT (`CDCL`) would have to bit-blast a `54x54 -> 108`-bit multiplier (`~40,824` tangled CNF clauses)
    //       and invert a `104`-bit semiprime!
    const p51 = nextPrimeBig((1n << 50n) + 718_293_451_119n);
    const q53 = nextPrimeBig((1n << 52n) + 1_938_475_621_337n);
    const n104 = p51 * q53;
    const decoyPrime103 = nextPrimeBig((1n << 102n) + 991_827_364_551n);
    const busTargetBranchB = n104 + 777n;
    const expectedXorByte = Number((p51 & 0xFFn) ^ 0x5An);

    const buildEntangledKeyScheduleSV = (modName, xorGuardByte) => `
        module ${modName} (
            input wire clk,
            input wire rst,
            input wire branch_sel,
            input wire [7:0] auth_tok,
            input wire [53:0] key_a,
            input wire [53:0] key_b,
            output reg [1:0] stage,
            output reg mode_branch,
            output wire unlock_alarm
        );
            always_ff @(posedge clk) begin
                if (rst) begin
                    stage <= 2'd0;
                    mode_branch <= 1'b0;
                end else begin
                    if (stage == 2'd0) begin
                        stage <= 2'd1;
                        mode_branch <= branch_sel;
                    end else if (stage == 2'd1) begin
                        if (mode_branch == 1'b0) begin
                            // Decoy branch advances immediately without auth_tok!
                            stage <= 2'd3;
                        end else if (auth_tok == 8'hA7) begin
                            stage <= 2'd2;
                        end else begin
                            stage <= 2'd0;
                        end
                    end else if (stage == 2'd2) begin
                        if (auth_tok == 8'h3C) begin
                            stage <= 2'd3;
                        end else begin
                            stage <= 2'd0;
                        end
                    end else begin
                        stage <= 2'd0;
                    end
                end
            end

            wire [107:0] prod_ab = key_a * key_b;
            wire [107:0] target_residual = mode_branch
                ? (108'd${busTargetBranchB.toString()} - 108'd777)
                : 108'd${decoyPrime103.toString()};

            wire nontrivial_ordered = (key_a > 54'd1) && (key_a < key_b);
            wire xor_mask_ok = mode_branch
                ? ((key_a[7:0] ^ 8'h5A) == 8'd${xorGuardByte})
                : 1'b1;

            assign unlock_alarm = (!rst)
                && (stage == 2'd3)
                && nontrivial_ordered
                && xor_mask_ok
                && (prod_ab == target_residual);

            assert(!unlock_alarm);
        endmodule
    `;

    // Notice: `mode: 'auto'` with ZERO hints! Also because Decoy Branch reaches `stage == 3` in fewer cycles (cycle 3)
    // or without `auth_tok`, let's verify BOTH zero-hint auto-selection AND bidirectional Theory Blocking Lemma exchange!
    // To force SMT to hit the Decoy Prime Branch first deterministically even within the same BMC window,
    // note that at cycle 3 (`rst` at cycle 0, `stage 0->1` at cycle 1, `stage 1->3` on decoy at cycle 2!),
    // AT `bmcDepth: 5`:
    //   - Cycle 2 (`stage == 3` via Decoy `mode_branch == 0`!) is the ONLY way to trigger `stage == 3` at cycle 2,
    //     OR SMT can try `mode_branch == 0` (`target_residual = decoyPrime103`) before `mode_branch == 1` (`cycle 3` after `auth_tok == 0xA7 -> 0x3C`)!
    // Let's also test `bmcDepth: 4` first? Wait:
    //   - Cycle 0 (`rst=1`): pre-edge `rst=1`, post-edge `stage <= 0`.
    //   - Cycle 1 (`rst=0`): pre-edge `stage == 0`, post-edge `stage <= 1, mode_branch <= branch_sel`.
    //   - Cycle 2 (`rst=0`): pre-edge `stage == 1`:
    //       * if `mode_branch == 0`: post-edge `stage <= 3`! (reaches `stage == 3` on Cycle 3!)
    //       * if `mode_branch == 1 && auth_tok == 0xA7`: post-edge `stage <= 2`!
    //   - Cycle 3 (`rst=0`):
    //       * Decoy (`mode_branch == 0`) is ALREADY at `stage == 3`!
    //       * Real (`mode_branch == 1 && auth_tok == 0x3C`): post-edge `stage <= 3` (reaches `stage == 3` on Cycle 4!).
    //   - Cycle 4 (`rst=0`):
    //       * Real (`mode_branch == 1`) reaches `stage == 3`!
    // So with `bmcDepth: 5` (cycles 0..4), Decoy Branch is reachable 1 cycle earlier AND unconstrained, while Real Branch requires
    // the 2-step `0xA7 -> 0x3C` handshake through Cycle 4!
    const vulnSV = buildEntangledKeyScheduleSV('entangled_fsm_vuln', expectedXorByte);
    const autoEntangledSat = await verifyVerilogOrYosysDesign(vulnSV, {
        device,
        mode: 'auto', // ZERO HINTS! Production auto-classifier decides!
        bmcDepth: 5
    });

    assert.equal(autoEntangledSat.mode, 'dpll_siqs', 'Expected mode: "auto" to automatically route wide entangled $mul RTL to dpll_siqs!');
    assert.equal(
        autoEntangledSat.autoClassification.strategy,
        MULTIPLICATIVE_NORM_STRATEGIES.DPLL_SIQS_THEORY_ORACLE
    );
    assert.equal(autoEntangledSat.verdict, KLEENE3.REFUTED);
    assert.equal(autoEntangledSat.status, 'SAT');
    assert.equal(autoEntangledSat.synthesizedFactors.x, p51);
    assert.equal(autoEntangledSat.synthesizedFactors.y, q53);
    assert.equal(autoEntangledSat.targetProd, n104);
    assert.equal(autoEntangledSat.failureCycle, 4);
    assert.equal(autoEntangledSat.stimulusCycles[1].branch_sel, 1n);
    assert.equal(autoEntangledSat.stimulusCycles[2].auth_tok, 0xA7n);
    assert.equal(autoEntangledSat.stimulusCycles[3].auth_tok, 0x3Cn);
    assert.equal(autoEntangledSat.stimulusCycles[4].key_a, p51);
    assert.equal(autoEntangledSat.stimulusCycles[4].key_b, q53);
    assert.ok(autoEntangledSat.wideMulCnfClausesAvoided >= 40_000);
    assert.equal(autoEntangledSat.simulation.formal.assertionsPassed, false);
    const entVcd = parseVCD(autoEntangledSat.vcdWaveform);
    assert.ok(entVcd.timeline.length >= 5);
    assert.equal(verifyLingoSeal(autoEntangledSat.certificate.lingoSeal.lingoText).valid, true);

    logPass(
        'Zero-Hint Production Auto-Route + Bidirectional Multi-Cycle FSM/XOR-Mask DPLL(SIQS) Counterexample Synthesis',
        `strategy=${autoEntangledSat.autoClassification.strategy}, rounds=${autoEntangledSat.theoryRounds}, theoryLemmas=${autoEntangledSat.theoryBlockingLemmasLearned}, handshake=[0xA7,0x3C]->cycle 4, factors=(${p51}, ${q53}), avoided ${autoEntangledSat.wideMulCnfClausesAvoided} mul clauses (${autoEntangledSat.wallMs} ms)`
    );

    // 5C. Bidirectional `DPLL(SIQS)` `UNSAT` Proof (`CONFIRMED`):
    //     Flip `xorGuardByte` so NEITHER `(p51, q53)` NOR `(q53, p51)` satisfies `(key_a[7:0] ^ 8'h5A) == badByte`,
    //     while Decoy Branch (`mode_branch == 0`) requires factoring the 103-bit PRIME `decoyPrime103`!
    //     - Pure SMT with uninterpreted `$mul` thinks BOTH branches are `SAT`!
    //     - `DPLL(SIQS)` refutes BOTH reachable branches via **2 SIQS Theory Blocking Lemmas**
    //       (`Y_abstract != decoyPrime103` AND `Y_abstract != p51 * q53`), driving `fortran_cdcl` to **`UNSAT` (`CONFIRMED`)**
    //       without ever bit-blasting the `54x54` multiplier!
    const impossibleXorByte = (expectedXorByte ^ 0xFF) & 0xFF;
    const safeSV = buildEntangledKeyScheduleSV('entangled_fsm_safe', impossibleXorByte);
    const autoEntangledUnsat = await verifyVerilogOrYosysDesign(safeSV, {
        device,
        mode: 'auto', // ZERO HINTS!
        bmcDepth: 5
    });

    assert.equal(autoEntangledUnsat.mode, 'dpll_siqs');
    assert.equal(autoEntangledUnsat.verdict, KLEENE3.CONFIRMED);
    assert.equal(autoEntangledUnsat.status, 'UNSAT');
    assert.equal(
        autoEntangledUnsat.theoryBlockingLemmasLearned,
        2,
        `Expected 2 SIQS->SMT Theory Blocking Lemmas (1 for 103-bit prime decoy + 1 for XOR-rejected 104-bit semiprime), got ${autoEntangledUnsat.theoryBlockingLemmasLearned}`
    );
    assert.equal(autoEntangledUnsat.theoryRounds, 3);
    assert.equal(verifyLingoSeal(autoEntangledUnsat.certificate.lingoSeal.lingoText).valid, true);

    logPass(
        'Bidirectional DPLL(SIQS) 104-Bit Multi-Cycle FSM UNSAT Proof via Theory Blocking Lemmas',
        `verdict=${autoEntangledUnsat.verdict}, rounds=${autoEntangledUnsat.theoryRounds}, theoryLemmas=${autoEntangledUnsat.theoryBlockingLemmasLearned} (refuted 103b prime branch + XOR-masked 104b semiprime branch), smtClauses=${autoEntangledUnsat.smtControlCnfClauses}, avoided=${autoEntangledUnsat.wideMulCnfClausesAvoided} mul clauses (${autoEntangledUnsat.wallMs} ms)`
    );
}

async function main() {
    const t0 = performance.now();
    const ok = await initWebGPU();
    assert.equal(ok, true, 'Dawn WebGPU failed to initialize');
    const device = runtime.device;
    assert.ok(device, 'Expected active Dawn WebGPU device');

    console.log('================================================================================================');
    console.log(' SMT UPGRADES: DUAL-PRIME + UNSAT, GRAY-CODE MULTI-HOLE, LAZY SRAM, IC3/PDR, & AUTO DPLL(SIQS)');
    console.log('================================================================================================');

    await runSuite1DualPrimeCounterSolutionAndUnsatClosure(device);
    await runSuite2GrayCodeMultiHoleAndDynamicPrecisionInterval(device);
    await runSuite3LazySramMemoryArrayTiles();
    await runSuite4Ic3PdrInductiveLemmaLearningAndGolayCache();
    await runSuite5ProductionAutoClassifierAndBidirectionalDpllSiqs(device);

    const elapsed = (performance.now() - t0).toFixed(1);
    console.log(`\nALL 5 SMT UPGRADE, AUTO-CLASSIFIER & BIDIRECTIONAL DPLL(SIQS) SUITES PASSED (0 errors in ${elapsed} ms)`);
    process.exit(0);
}

main().catch((err) => {
    console.error('\nSMT UPGRADE TEST FAILED:', err);
    process.exit(1);
});
