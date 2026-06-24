class GoldenAST {
    constructor() {
        this.heapMap = {};
    }

    set(index, value) {
        if (value === null || value === undefined || Number.isNaN(value)) {
            delete this.heapMap[index];
        } else {
            this.heapMap[index] = value;
        }
    }

    get(index) {
        return this.heapMap[index] !== undefined ? this.heapMap[index] : null;
    }

    getImplicitN(index) {
        if (index === 1) return this.heapMap[1] !== undefined ? this.heapMap[1] : null;
        if (this.heapMap[index] !== undefined) return this.heapMap[index];
        
        // Right child is implicit: left child + 1
        if (index % 2 === 1) {
            let leftChildN = this.getImplicitN(index - 1);
            if (leftChildN !== null) return leftChildN + 1;
        }
        return null;
    }

    validate() {
        for (const idxStr of Object.keys(this.heapMap)) {
            const idx = parseInt(idxStr, 10);
            const val = this.heapMap[idx];
            
            if (val < 0) {
                throw new Error(`Parse Error at index ${idx}: Negative values (${val}) are illegal inside the matrix. Golden functions must slope up/down at the Dorf level.`);
            }

            if (idx === 1) continue;

            const parentIdx = Math.floor(idx / 2);
            const parentN = this.getImplicitN(parentIdx);
            
            if (parentN === null) {
                throw new Error(`Parse Error at index ${idx}: Parent node at index ${parentIdx} is undefined.`);
            }

            if (idx % 2 === 0) {
                // Left child (split point k)
                if (val >= parentN - 1) {
                    throw new Error(`Parse Error at index ${idx}: Invalid split. Cannot split ${parentN} at ${val}. Maximum split is ${parentN - 2}.`);
                }
            } else {
                // Right child (must be k+1)
                const leftChildN = this.getImplicitN(idx - 1);
                if (leftChildN !== null && val !== leftChildN + 1) {
                    throw new Error(`Parse Error at index ${idx}: Right child must be exactly left child + 1 (${leftChildN + 1}), but got ${val}.`);
                }
            }
        }
    }

    getMaxDepth() {
        let maxIndex = 0;
        for (const idxStr of Object.keys(this.heapMap)) {
            let idx = parseInt(idxStr, 10);
            if (idx > maxIndex) maxIndex = idx;
        }
        if (maxIndex === 0) return -1;
        return Math.floor(Math.log2(maxIndex));
    }

    resolvePath(path) {
        if (!path) return 1;
        let idx = 1;
        for (let char of path.toUpperCase()) {
            if (char === 'L') idx = idx * 2;
            else if (char === 'R') idx = idx * 2 + 1;
            else throw new Error(`Invalid path character: ${char}`);
        }
        return idx;
    }

    getNode(path) {
        return this.getImplicitN(this.resolvePath(path));
    }

    subduct(path) {
        let idx = this.resolvePath(path);
        let n = this.getImplicitN(idx);
        if (n === null) return false;
        
        let leftIdx = idx * 2;
        let rightIdx = idx * 2 + 1;
        
        if (this.getImplicitN(leftIdx) !== null || this.getImplicitN(rightIdx) !== null) {
            throw new Error(`Cannot subduct node at path '${path}' because it already has branches.`);
        }
        
        if (n <= 2) return false;
        
        this.set(leftIdx, n - 2);
        this.set(rightIdx, n - 1);
        return true;
    }

    superduct(path) {
        let idx = this.resolvePath(path);
        let leftIdx = idx * 2;
        let rightIdx = idx * 2 + 1;
        
        if (this.getImplicitN(leftIdx) === null && this.getImplicitN(rightIdx) === null) {
            return false;
        }
        
        const deleteSubtree = (currIdx) => {
            this.set(currIdx, null);
            let l = currIdx * 2;
            let r = currIdx * 2 + 1;
            if (this.getImplicitN(l) !== null) deleteSubtree(l);
            if (this.getImplicitN(r) !== null) deleteSubtree(r);
        };
        
        deleteSubtree(leftIdx);
        deleteSubtree(rightIdx);
        return true;
    }

    toMatrixString(explicit = false) {
        if (explicit) {
            let parts = [];
            for (const idxStr of Object.keys(this.heapMap).sort((a,b) => parseInt(a)-parseInt(b))) {
                parts.push(`${idxStr}: ${this.heapMap[idxStr]}`);
            }
            return parts.join('\n');
        }

        const maxDepth = this.getMaxDepth();
        if (maxDepth === -1) return "";

        let lines = [];
        for (let L = 0; L <= maxDepth; L++) {
            let rowLength = Math.pow(2, L);
            let rowOffset = rowLength;
            let rowVals = [];

            for (let i = 0; i < rowLength; i++) {
                let val = this.get(rowOffset + i);
                rowVals.push(val !== null ? val.toString() : "");
            }

            while (rowVals.length > 0 && rowVals[rowVals.length - 1] === "") {
                rowVals.pop();
            }
            lines.push(rowVals.join(", "));
        }
        return lines.join("\n");
    }

    _fib(n) {
        if (n <= 0) return 0n;
        if (n <= 2) return 1n;
        let a = 1n, b = 1n;
        for (let i = 3; i <= n; i++) {
            let c = a + b;
            a = b;
            b = c;
        }
        return b;
    }

    toSteps() {
        let steps = [];
        
        const traverse = (idx, current_n, multiplier) => {
            let leftIdx = idx * 2;
            let rightIdx = idx * 2 + 1;
            let left_k = this.heapMap[leftIdx];
            
            if (left_k !== undefined && left_k !== null) {
                let right_k = left_k + 1;
                let leftMult = multiplier * this._fib(current_n - left_k - 1);
                let rightMult = multiplier * this._fib(current_n - left_k);
                traverse(leftIdx, left_k, leftMult);
                traverse(rightIdx, right_k, rightMult);
            } else {
                steps.push({ value: current_n, repeats: multiplier });
            }
        };
        
        let rootN = this.getImplicitN(1);
        if (rootN !== null) {
            traverse(1, rootN, 1n);
        }
        
        return steps;
    }

    interleave(options = {}) {
        console.warn("GoldenAST.interleave() is a placeholder morphism.");
        return this;
    }
}

class CalculusParser {
    static parseMatrix(matrixString) {
        const ast = new GoldenAST();
        if (!matrixString) return ast;
        
        const cleanString = matrixString.trim();
        if (cleanString === "") return ast;

        const lines = cleanString.split('\n');
        let isExplicit = cleanString.includes(':');

        if (isExplicit) {
            for (let i = 0; i < lines.length; i++) {
                const line = lines[i].trim();
                if (line === "") continue;
                const items = line.split(',');
                for (let j = 0; j < items.length; j++) {
                    const itemStr = items[j].trim();
                    if (itemStr === "") continue;
                    const parts = itemStr.split(':');
                    if (parts.length === 2) {
                        const idx = parseInt(parts[0].trim(), 10);
                        const val = parseInt(parts[1].trim(), 10);
                        if (!Number.isNaN(idx) && !Number.isNaN(val)) {
                            ast.set(idx, val);
                        }
                    }
                }
            }
        } else {
            let currentLayer = 0;
            for (let i = 0; i < lines.length; i++) {
                const line = lines[i].trim();
                const items = line.split(',');
                const rowOffset = Math.pow(2, currentLayer);

                for (let j = 0; j < items.length; j++) {
                    const itemStr = items[j].trim();
                    if (itemStr !== "") {
                        const val = parseInt(itemStr, 10);
                        if (!Number.isNaN(val)) {
                            ast.set(rowOffset + j, val);
                        }
                    }
                }
                currentLayer++;
            }
        }
        
        ast.validate();
        return ast;
    }
}

export { GoldenAST, CalculusParser };
