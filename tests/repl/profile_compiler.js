import { NumerakEngineV2 } from '../../engine_v2.js';
import { NumerakGraph } from '../../Numerak.js';

const runtime_mock = {
    device: {
        createShaderModule: () => ({}),
        createComputePipelineAsync: async () => ({}),
        createBuffer: () => ({}),
        createBindGroup: () => ({}),
        queue: { writeBuffer: () => {} }
    },
    log: console.log
};

async function runProfile() {
    console.log("Starting profile...");
    const engineOptions = { limbCount: 64, fpBits: 2048 };
    const engine = new NumerakEngineV2(runtime_mock, engineOptions);
    
    // Profile _generateExp2LUT
    console.log("Profiling _generateExp2LUT...");
    const start_lut = performance.now();
    engine.compiler._generateExp2LUT(engineOptions.fpBits, engineOptions.limbCount);
    const end_lut = performance.now();
    console.log(`_generateExp2LUT took ${(end_lut - start_lut).toFixed(2)} ms`);

    // Profile generateMegakernel
    console.log("Profiling generateMegakernel...");
    const start_mega = performance.now();
    const wgsl = engine.compiler.generateMegakernel();
    const end_mega = performance.now();
    console.log(`generateMegakernel took ${(end_mega - start_mega).toFixed(2)} ms`);
    console.log(`Megakernel length: ${wgsl.length} characters`);
}

runProfile();
