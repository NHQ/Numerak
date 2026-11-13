import { GoldenAST } from './CalculusParser.js';

class GoldenDorf {
    constructor(nomials = [], sign = 1) {
        this.nomials = nomials; // Array of GoldenAST objects
        this.sign = sign; // 1 or -1
    }

    /**
     * Extracts all root N values from the contained ASTs.
     * Roots are the implicit N value at index 1 of the AST.
     */
    getRoots() {
        return this.nomials.map(ast => ast.getImplicitN(1)).filter(x => x !== null);
    }

    static subZeckendorf(rootsA, rootsB) {
        let a = rootsA.map(x => x === 1 ? 2 : x).sort((x,y) => y - x);
        let b = rootsB.map(x => x === 1 ? 2 : x).sort((x,y) => y - x);
        
        let changed = true;
        while(changed) {
            changed = false;
            for (let i = 0; i < a.length; i++) {
                let idxB = b.indexOf(a[i]);
                if (idxB !== -1) {
                    a.splice(i, 1);
                    b.splice(idxB, 1);
                    changed = true;
                    break;
                }
            }
        }
        
        while (b.length > 0) {
            b.sort((x,y) => y - x);
            a.sort((x,y) => x - y); // Sort A ascending so we borrow from the tightest fit
            
            let targetB = b[0];
            let foundBorrow = false;
            
            for (let i = 0; i < a.length; i++) {
                if (a[i] > targetB) {
                    let n = a[i];
                    a.splice(i, 1);
                    a.push(n - 1 === 1 ? 2 : n - 1);
                    if (n - 2 > 0) a.push(n - 2 === 1 ? 2 : n - 2);
                    foundBorrow = true;
                    break;
                }
            }
            
            if (!foundBorrow) {
                return { sign: -1, roots: GoldenDorf.subZeckendorf(b, a).roots };
            }
            
            a.sort((x,y) => y - x);
            for (let i = 0; i < a.length; i++) {
                let idxB = b.indexOf(a[i]);
                if (idxB !== -1) {
                    a.splice(i, 1);
                    b.splice(idxB, 1);
                    break;
                }
            }
        }
        
        return { sign: 1, roots: GoldenDorf.reduceZeckendorf(a) };
    }

    /**
     * Algebraically subtracts another Dorf from this one, returning a new Dorf (potentially negative).
     */
    sub(otherDorf) {
        // If signs are different, it's an addition
        if (this.sign !== otherDorf.sign) {
            let res = this.add(new GoldenDorf(otherDorf.nomials, this.sign));
            res.sign = this.sign;
            return res;
        }

        let myRoots = this.getRoots();
        let otherRoots = otherDorf.getRoots();
        
        let subRes = GoldenDorf.subZeckendorf(myRoots, otherRoots);
        
        let newNomials = subRes.roots.map(n => {
            let ast = new GoldenAST();
            ast.set(1, n);
            return ast;
        });
        
        return new GoldenDorf(newNomials, this.sign * subRes.sign);
    }

    /**
     * Performs an exact algebraic Zeckendorf reduction on an array of Fibonacci indices.
     * Merges adjacent terms (F_n + F_{n+1} = F_{n+2})
     * Expands duplicates (F_n + F_n = F_{n+1} + F_{n-2})
     */
    static reduceZeckendorf(indices) {
        let arr = indices.map(x => x === 1 ? 2 : x).sort((a, b) => b - a);
        let changed = true;
        
        while (changed) {
            changed = false;
            arr.sort((a, b) => b - a);
            
            for (let i = 0; i < arr.length; i++) {
                // Rule 1: Duplicate Expansion: F_n + F_n = F_{n+1} + F_{n-2}
                if (i < arr.length - 1 && arr[i] === arr[i+1]) {
                    let n = arr[i];
                    arr.splice(i, 2); // Remove both duplicates
                    arr.push(n + 1);
                    if (n - 2 > 0) arr.push(n - 2 === 1 ? 2 : n - 2);
                    changed = true;
                    break;
                }
                
                // Rule 2: Adjacent Collapse: F_n + F_{n-1} = F_{n+1}
                if (i < arr.length - 1 && arr[i] === arr[i+1] + 1) {
                    let n = arr[i];
                    arr.splice(i, 2); // Remove both
                    arr.push(n + 1);
                    changed = true;
                    break;
                }
            }
        }
        
        // Final cleanup sort
        return arr.sort((a, b) => b - a);
    }

    /**
     * Algebraic Symbolic Zeckendorf Division
     * Returns an object { quotient: GoldenDorf, remainder: GoldenDorf }
     */
    div(otherDorf) {
        if (otherDorf.getRoots().length === 0) throw new Error("Division by zero");
        if (this.sign < 0 || otherDorf.sign < 0) throw new Error("Signed division not yet supported");

        let remainder = new GoldenDorf(this.nomials, this.sign);
        let quotientRoots = [];
        
        let xRoots = otherDorf.getRoots();
        let xMax = Math.max(...xRoots);
        let effXMax = xMax <= 2 ? 1 : xMax;
        
        while (remainder.getRoots().length > 0) {
            let yRoots = remainder.getRoots();
            let yMax = Math.max(...yRoots);
            let effYMax = yMax <= 2 ? 1 : yMax;
            
            if (effYMax < effXMax) break;
            
            let wEst = effXMax === 1 ? effYMax : effYMax - effXMax + 2;
            if (wEst < 1) wEst = 1;
            
            let success = false;
            while (wEst >= 1) {
                let ast = new GoldenAST();
                ast.set(1, wEst);
                let wPart = new GoldenDorf([ast]);
                
                let product = wPart.mul(otherDorf);
                let nextRem = remainder.sub(product);
                
                if (nextRem.sign > 0 || nextRem.getRoots().length === 0) {
                    quotientRoots.push(wEst);
                    remainder = nextRem;
                    success = true;
                    break;
                } else {
                    wEst--;
                }
            }
            if (!success) break;
        }
        
        quotientRoots = GoldenDorf.reduceZeckendorf(quotientRoots);
        let quotientNomials = quotientRoots.map(n => {
            let ast = new GoldenAST();
            ast.set(1, n);
            return ast;
        });
        
        let quotient = new GoldenDorf(quotientNomials);
        return { quotient, remainder };
    }

    /**
     * Converts a standard BigInt or Number into a sparse array of Zeckendorf indices.
     */
    static factorIntegerToZeckendorf(num) {
        let n = typeof num === 'bigint' ? num : BigInt(Math.floor(num));
        if (n <= 0n) return [];
        
        let fibs = [0n, 1n, 1n]; // F_0, F_1, F_2
        while (fibs[fibs.length - 1] <= n) {
            fibs.push(fibs[fibs.length - 1] + fibs[fibs.length - 2]);
        }
        
        let roots = [];
        while (n > 0n) {
            let idx = -1;
            for (let i = fibs.length - 1; i >= 2; i--) {
                if (fibs[i] <= n) {
                    idx = i;
                    break;
                }
            }
            if (idx === -1) break;
            roots.push(idx);
            n -= fibs[idx];
        }
        return roots;
    }

    /**
     * Decodes an array of Zeckendorf roots to an exact BigInt integer.
     */
    static decodeZeckendorf(roots) {
        if (!roots || roots.length === 0) return 0n;
        let maxRoot = Math.max(...roots);
        let fibs = [0n, 1n, 1n];
        while (fibs.length <= maxRoot) {
            fibs.push(fibs[fibs.length - 1] + fibs[fibs.length - 2]);
        }
        let sum = 0n;
        for (let r of roots) {
            if (r < fibs.length) {
                sum += fibs[r];
            }
        }
        return sum;
    }

    /**
     * Constructs a GoldenDorf directly from an integer or BigInt.
     */
    static fromBigInt(n) {
        let nBig = BigInt(n);
        let sign = nBig < 0n ? -1 : 1;
        let absN = nBig < 0n ? -nBig : nBig;
        let roots = GoldenDorf.factorIntegerToZeckendorf(absN);
        let nomials = roots.map(r => {
            let ast = new GoldenAST();
            ast.set(1, r);
            return ast;
        });
        return new GoldenDorf(nomials, sign);
    }

    /**
     * Returns the exact BigInt integer value of this Zeckendorf representation.
     */
    getBigIntValue() {
        let roots = this.getRoots();
        if (roots.length === 0) return 0n;
        
        let maxRoot = Math.max(...roots);
        let fibs = [0n, 1n, 1n];
        while (fibs.length <= maxRoot) {
            fibs.push(fibs[fibs.length - 1] + fibs[fibs.length - 2]);
        }
        
        let sum = 0n;
        for (let r of roots) {
            sum += fibs[r];
        }
        
        return this.sign === 1 ? sum : -sum;
    }

    /**
     * Synthetic Division by a Lucas Base (e.g., L_4 = 7).
     * Returns { quotient, remainder } Dorfs.
     */
    divLucas(divisor_base = 7) {
        let m2 = 0;
        if (divisor_base === 3) m2 = 2;
        else if (divisor_base === 7) m2 = 4;
        else if (divisor_base === 18) m2 = 6;
        else throw new Error("Unsupported Lucas Base: " + divisor_base);
        
        let Q_roots = [];
        let X = new GoldenDorf(this.nomials.map(ast => {
            let n = new GoldenAST();
            n.set(1, ast.getImplicitN(1));
            return n;
        }), this.sign);

        while (true) {
            let roots = X.getRoots();
            if (roots.length === 0) break;
            
            let k = Math.max(...roots);
            if (k <= m2) break; 
            
            let idx = roots.indexOf(k);
            roots.splice(idx, 1);
            
            Q_roots.push(k - m2);
            
            let newXNomials = roots.map(n => {
                let ast = new GoldenAST();
                ast.set(1, n);
                return ast;
            });
            X = new GoldenDorf(newXNomials, X.sign);
            
            let tailValue = k - 2 * m2;
            if (tailValue > 0) {
                let tailAst = new GoldenAST();
                tailAst.set(1, tailValue);
                X = X.sub(new GoldenDorf([tailAst], X.sign));
            } else if (tailValue === 0) {
                // F_0 = 0
            } else {
                let absVal = -tailValue;
                let termSign = (absVal % 2 === 0) ? -1 : 1;
                let tailAst = new GoldenAST();
                tailAst.set(1, absVal);
                let tailDorf = new GoldenDorf([tailAst], X.sign * termSign);
                X = X.sub(tailDorf);
            }
        }
        
        let quotient = new GoldenDorf(GoldenDorf.reduceZeckendorf(Q_roots).map(n => {
            let ast = new GoldenAST();
            ast.set(1, n);
            return ast;
        }), this.sign);
        
        return { quotient, remainder: X };
    }

    /**
     * Symmetrical Outward Expansion Multiplication.
     * Computes A * B using Lucas Shift sublogarithmic algorithm.
     */
    lucasMultiply(otherDorf, base = 7) {
        let m2 = 0;
        if (base === 3) m2 = 2;
        else if (base === 7) m2 = 4;
        else if (base === 18) m2 = 6;
        else throw new Error("Unsupported Lucas Base");

        let B = otherDorf;
        let digits = [];
        while (B.getRoots().length > 0) {
            let divRes = B.divLucas(base);
            digits.push(divRes.remainder);
            B = divRes.quotient;
            if (B.getRoots().length === 0) break;
        }
        
        let accumulator = new GoldenDorf([]);
        let currentShiftDorf = this;
        
        for (let i = 0; i < digits.length; i++) {
            let digitDorf = digits[i];
            
            if (digitDorf.getRoots().length > 0) {
                let part = currentShiftDorf.mul(digitDorf);
                accumulator = accumulator.add(part);
            }
            
            if (i < digits.length - 1) {
                let positiveRoots = [];
                let negativeRoots = [];
                for (let r of currentShiftDorf.getRoots()) {
                    positiveRoots.push(r + m2);
                    let lower = r - m2;
                    if (lower > 0) {
                        positiveRoots.push(lower);
                    } else if (lower < 0) {
                        let absVal = -lower;
                        let sign = (absVal % 2 === 0) ? -1 : 1;
                        if (sign === 1) positiveRoots.push(absVal);
                        else negativeRoots.push(absVal);
                    }
                }
                
                let posDorf = new GoldenDorf(GoldenDorf.reduceZeckendorf(positiveRoots).map(n => {
                    let ast = new GoldenAST(); ast.set(1, n); return ast;
                }), currentShiftDorf.sign);
                
                if (negativeRoots.length > 0) {
                    let negDorf = new GoldenDorf(GoldenDorf.reduceZeckendorf(negativeRoots).map(n => {
                        let ast = new GoldenAST(); ast.set(1, n); return ast;
                    }), currentShiftDorf.sign);
                    currentShiftDorf = posDorf.sub(negDorf);
                } else {
                    currentShiftDorf = posDorf;
                }
            }
        }
        
        accumulator.sign = this.sign * otherDorf.sign;
        return accumulator;
    }

    goldenMul(otherDorf, base = 7) {
        return this.lucasMultiply(otherDorf, base);
    }

    lucasMul(otherDorf, base = 7) {
        return this.lucasMultiply(otherDorf, base);
    }

    gMul(otherDorf, base = 7) {
        return this.lucasMultiply(otherDorf, base);
    }

    /**
     * Lucas Butterfly Shift Helper.
     * Computes this * L_k = (this << k) + (-1)^k (this >> k).
     */
    lucasButterfly(k) {
        if (k === 0) return this.mul(GoldenDorf.fromBigInt(2n)); // L_0 = 2
        let posRoots = [];
        let negRoots = [];
        let isOdd = (k % 2 !== 0);
        for (let r of this.getRoots()) {
            posRoots.push(r + k);
            let lower = r - k;
            if (lower > 0) {
                if (isOdd) negRoots.push(lower);
                else posRoots.push(lower);
            } else if (lower < 0) {
                let m = -lower;
                let sign = ((k + m + 1) % 2 === 0) ? 1 : -1;
                if (sign === 1) posRoots.push(m);
                else negRoots.push(m);
            }
        }
        let posNomials = GoldenDorf.reduceZeckendorf(posRoots).map(n => {
            let ast = new GoldenAST(); ast.set(1, n); return ast;
        });
        let posDorf = new GoldenDorf(posNomials, this.sign);
        if (negRoots.length > 0) {
            let negNomials = GoldenDorf.reduceZeckendorf(negRoots).map(n => {
                let ast = new GoldenAST(); ast.set(1, n); return ast;
            });
            let negDorf = new GoldenDorf(negNomials, this.sign);
            return posDorf.sub(negDorf);
        }
        return posDorf;
    }

    /**
     * Symmetrical Outward Expansion Division (Lucas-Shift Division).
     * Computes A / B using the Lucas Butterfly Shift-and-Subtract algorithm.
     * Returns { quotient: GoldenDorf, remainder: GoldenDorf }.
     */
    lucasDivide(otherDorf) {
        if (otherDorf.getRoots().length === 0) throw new Error("Division by zero");
        let R = new GoldenDorf(this.nomials, 1);
        let Q = new GoldenDorf([]);
        let divVal = otherDorf.getBigIntValue();
        if (divVal < 0n) divVal = -divVal;

        let aRoots = otherDorf.getRoots();
        let maxA = Math.max(...aRoots);

        let iters = 0;
        let oneDorf = GoldenDorf.fromBigInt(1n);

        while (iters < 512) {
            iters++;
            let rRoots = R.getRoots();
            if (rRoots.length === 0) break;
            let rVal = R.getBigIntValue();
            if (rVal < 0n) rVal = -rVal;
            if (rVal < divVal) break;

            let maxR = Math.max(...rRoots);
            let k = maxR - maxA + 1;
            if (k < 1) k = 1;

            let found = false;
            for (let testK = k; testK >= 1; testK--) {
                let cand = otherDorf.lucasButterfly(testK);
                let candVal = cand.getBigIntValue();
                if (candVal < 0n) candVal = -candVal;

                if (candVal <= rVal && candVal > 0n) {
                    R = R.sub(cand);
                    let lDorf = oneDorf.lucasButterfly(testK);
                    Q = Q.add(lDorf);
                    found = true;
                    break;
                }
            }
            if (!found) break;
        }

        Q.sign = this.sign * otherDorf.sign;
        R.sign = this.sign;
        return { quotient: Q, remainder: R };
    }

    goldenDiv(otherDorf) {
        return this.lucasDivide(otherDorf);
    }

    lucasDiv(otherDorf) {
        return this.lucasDivide(otherDorf);
    }

    gDiv(otherDorf) {
        return this.lucasDivide(otherDorf);
    }

    /**
     * Algebraic Zeckendorf Modulo (zmod)
     * Returns the exact Zeckendorf remainder of division (Symbolic CPU).
     */
    zmod(otherDorf) {
        return this.div(otherDorf).remainder;
    }

    /**
     * Algebraically adds this Dorf to another Dorf, yielding a new perfectly factored Dorf.
     */
    add(otherDorf) {
        if (this.sign !== otherDorf.sign) {
            // A + B is mathematically equivalent to A - (-B)
            return this.sub(new GoldenDorf(otherDorf.nomials, this.sign));
        }

        let myRoots = this.getRoots();
        let otherRoots = otherDorf.getRoots();
        
        let combined = [...myRoots, ...otherRoots];
        let reduced = GoldenDorf.reduceZeckendorf(combined);
        
        let newNomials = reduced.map(n => {
            let ast = new GoldenAST();
            ast.set(1, n);
            return ast;
        });
        
        return new GoldenDorf(newNomials, this.sign);
    }

    /**
     * Shifts a Fibonacci index a by offset b recursively until base cases.
     * This simulates F_a * F_b symbolically.
     */
    static mulIndices(a, b, memo = {}) {
        let key = `${a},${b}`;
        if (memo[key]) return memo[key];
        
        // Base cases
        if (b <= 0) return [];
        if (b === 1 || b === 2) return [a];
        
        // F_a * F_b = F_a * (F_{b-1} + F_{b-2})
        // So we just recursively shift!
        let shifts = [
            ...GoldenDorf.mulIndices(a, b - 1, memo),
            ...GoldenDorf.mulIndices(a, b - 2, memo)
        ];
        
        memo[key] = GoldenDorf.reduceZeckendorf(shifts);
        return memo[key];
    }

    /**
     * Algebraically multiplies this Dorf by another Dorf using Lucas/Shift convolutions.
     * Yields a new perfectly factored Dorf.
     */
    mul(otherDorf) {
        let myRoots = this.getRoots();
        let otherRoots = otherDorf.getRoots();
        
        let products = [];
        
        // Distribute multiplication across all polynomials
        for (let a of myRoots) {
            for (let b of otherRoots) {
                // Ensure a >= b for efficiency
                let max = Math.max(a, b);
                let min = Math.min(a, b);
                let terms = GoldenDorf.mulIndices(max, min);
                products.push(...terms);
            }
        }
        
        let reduced = GoldenDorf.reduceZeckendorf(products);
        
        let newNomials = reduced.map(n => {
            let ast = new GoldenAST();
            ast.set(1, n);
            return ast;
        });
        
        return new GoldenDorf(newNomials, this.sign * otherDorf.sign);
    }

    /**
     * Algebraically multiplies this Dorf by another Dorf, but preserves the 
     * unreduced sequence of leaves (Chained Factorials) for geometric evaluation.
     */
    mulUnreduced(otherDorf) {
        let myLeaves = this.toSequentialSteps();
        let otherLeaves = otherDorf.toSequentialSteps();
        
        let productLeaves = [];
        
        // Distribute multiplication sequentially to preserve order
        for (let a of myLeaves) {
            for (let b of otherLeaves) {
                let max = Math.max(a, b);
                let min = Math.min(a, b);
                let terms = GoldenDorf.mulIndices(max, min);
                productLeaves.push(...terms);
            }
        }
        
        // DO NOT REDUCE! Preserve the Chained Factorial geometry.
        let newNomials = productLeaves.map(n => {
            let ast = new GoldenAST();
            ast.set(1, n);
            return ast;
        });
        
        return new GoldenDorf(newNomials, this.sign * otherDorf.sign);
    }

    static mergeSteps(stepsA, stepsB) {
        let result = [];
        let i = 0, j = 0;
        
        let a = stepsA.map(s => ({...s}));
        let b = stepsB.map(s => ({...s}));
        
        while(i < a.length || j < b.length) {
            let valA = i < a.length ? a[i].value : 0;
            let valB = j < b.length ? b[j].value : 0;
            
            let repA = i < a.length ? a[i].repeats : 0n;
            let repB = j < b.length ? b[j].repeats : 0n;
            
            if (repA === 0n && i < a.length) { i++; continue; }
            if (repB === 0n && j < b.length) { j++; continue; }
            
            if (i >= a.length) {
                result.push({ value: valB, repeats: repB });
                j++;
            } else if (j >= b.length) {
                result.push({ value: valA, repeats: repA });
                i++;
            } else {
                let minRep = repA < repB ? repA : repB;
                result.push({ value: valA + valB, repeats: minRep });
                a[i].repeats -= minRep;
                b[j].repeats -= minRep;
            }
        }
        
        let clean = [];
        for (let step of result) {
            if (clean.length > 0 && clean[clean.length-1].value === step.value) {
                clean[clean.length-1].repeats += step.repeats;
            } else {
                clean.push(step);
            }
        }
        return clean;
    }

    toSteps() {
        if (this.nomials.length === 0) return [];
        let merged = this.nomials[0].toSteps();
        for (let i = 1; i < this.nomials.length; i++) {
            merged = GoldenDorf.mergeSteps(merged, this.nomials[i].toSteps());
        }
        return merged;
    }

    /**
     * Extracts the AST leaves sequentially without parallel merging,
     * maintaining the true geometric sequence (Chained Factorials).
     */
    toSequentialSteps() {
        if (this.nomials.length === 0) return [];
        let steps = [];
        for (let i = 0; i < this.nomials.length; i++) {
            let astSteps = this.nomials[i].toSteps();
            for (let step of astSteps) {
                // Unroll repeats into discrete steps
                for (let r = 0n; r < step.repeats; r++) {
                    steps.push(step.value);
                }
            }
        }
        return steps;
    }

    /**
     * Formats the Dorf back into Matrix grammar strings.
     */
    toMatrixStrings() {
        return this.nomials.map(ast => ast.toMatrixString());
    }
}

export { GoldenDorf };
