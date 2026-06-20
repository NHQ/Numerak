const { GoldenDorf } = require('../../engine/GoldenDorf.js');
const { CalculusParser } = require('../../engine/CalculusParser.js');

function create(n) {
    let ast = CalculusParser.parseMatrix(n.toString());
    return new GoldenDorf([ast]);
}

function testDiv(yRoots, xRoots) {
    let y = new GoldenDorf(yRoots.map(n => CalculusParser.parseMatrix(n.toString())));
    let x = new GoldenDorf(xRoots.map(n => CalculusParser.parseMatrix(n.toString())));
    
    // Algorithm
    let remainder = y;
    let quotientRoots = [];
    
    let xMax = Math.max(...xRoots);
    let effXMax = xMax <= 2 ? 1 : xMax;
    
    while (remainder.getRoots().length > 0) {
        let yRts = remainder.getRoots();
        let yMax = Math.max(...yRts);
        let effYMax = yMax <= 2 ? 1 : yMax;
        
        if (effYMax < effXMax) break;
        
        let wEst = effXMax === 1 ? effYMax : effYMax - effXMax + 2;
        if (wEst < 1) wEst = 1;
        
        let success = false;
        while (wEst >= 1) {
            let wPart = create(wEst);
            let prod = wPart.mul(x);
            let nextRem = remainder.sub(prod);
            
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
    return { q: quotientRoots, r: remainder.getRoots() };
}

// 1. Exact division: F_11 + F_7 + F_4 (which is F_8 * F_5) / F_5
console.log("Expected Q=[8], R=[]:", testDiv([11, 7, 4], [5]));

// 2. Division with remainder: F_11 + F_7 + F_4 + F_2 / F_5
console.log("Expected Q=[8], R=[2]:", testDiv([11, 7, 4, 2], [5]));

// 3. Division causing carry: F_10 / F_5 (which is F_6 * F_5 = F_9+F_5+F_2 and Remainder F_7+F_3)
console.log("Expected Q=[6, 4], R=[]:", testDiv([10], [5]));
