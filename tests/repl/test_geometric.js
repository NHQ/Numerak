const { CalculusParser } = require('../../engine/CalculusParser.js');
const { GoldenDorf } = require('../../engine/GoldenDorf.js');

// Helper to create ASTs
function parse(str) {
    return CalculusParser.parseMatrix(str);
}

// F_15 split into 3 and 4
let ast15 = parse(`
15
3
`);

// F_16 split into 4 and 5
let ast16 = parse(`
16
4
`);

console.log("=== AST 15 Steps ===");
let steps15 = ast15.toSteps();
steps15.forEach(s => console.log(`Value: ${s.value}, Repeats: ${s.repeats}n`));

console.log("\n=== AST 16 Steps ===");
let steps16 = ast16.toSteps();
steps16.forEach(s => console.log(`Value: ${s.value}, Repeats: ${s.repeats}n`));

// Create a Dorf of AST15 + AST16
// Instead of algebraic reduction, we use the raw step geometric merge
let dorf = new GoldenDorf([ast15, ast16]);

console.log("\n=== Geometric Addition (Merged Steps) ===");
let merged = dorf.toSteps();
merged.forEach(s => console.log(`Value: ${s.value}, Repeats: ${s.repeats}n`));
