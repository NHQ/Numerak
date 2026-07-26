// async - Required for the test harness to decode the base64 payload
test.log("=== Running Opcode Mismatch Test ===");

try {
    const { NumerakGraph, Numerak } = await import('./numerak.js');
    const { GraphCompiler } = await import('./engine/GraphCompiler.js');

    const graph = new NumerakGraph({ PBA_MAX_BITS: 256 });
    
    // Create a graph with matMul, transpose, etc.
    const seqLength = 4;
    const X = graph.input("X");
    const WQ = graph.input("WQ");
    
    const Q = graph.matMul(X, WQ, seqLength, seqLength, seqLength);
    const K_T = graph.transpose(Q, seqLength, seqLength);
    const attnScoresRaw = graph.matMul(Q, K_T, seqLength, seqLength, seqLength);
    
    const compiler = new GraphCompiler(runtime);
    const sorted_nodes = compiler._linearSort(graph.nodes);
    const wgsl = compiler.generateMegakernel(graph);
    const compile_result = compiler.compile(graph.nodes, 1);
    const instructions = compile_result.instructions;
    
    const INSTRUCTION_STRIDE = 8;
    
    // Collect opcodes from compiled instructions
    const instruction_opcodes = new Set();
    for (let i = 0; i < sorted_nodes.length; i++) {
        const ptr = i * INSTRUCTION_STRIDE;
        instruction_opcodes.add(instructions[ptr]);
        test.log(`Instruction ${i}: Opcode ${instructions[ptr]} (Process: ${sorted_nodes[i].process})`);
    }
    
    // Find opcodes generated in WGSL
    const wgsl_cases = [];
    const case_regex = /case (\d+)u: \{ exec_opcode_\1/g;
    let match;
    while ((match = case_regex.exec(wgsl)) !== null) {
        wgsl_cases.push(parseInt(match[1]));
    }
    
    test.log(`WGSL Cases: ${wgsl_cases.join(', ')}`);
    
    let mismatch = false;
    for (const opcode of instruction_opcodes) {
        if (!wgsl_cases.includes(opcode)) {
            test.log(`❌ Mismatch: Opcode ${opcode} is in INSTRUCTIONS but NOT in WGSL switch cases!`);
            mismatch = true;
        }
    }
    
    if (mismatch) {
        throw new Error("Opcode mismatch detected!");
    }
    
    test.log("✅ Opcode match successful!");
    test.pass();
} catch (e) {
    test.fail(e.message);
}
