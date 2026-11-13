// Numerak/app.js

import { NumerakEngineV2 } from './engine_v2.js';
import { TestDataGenerator } from './test_data_generator.js';
import { initWebGPU, runtime } from './runtime_init.js';
import { processRegistry } from './engine/ProcessRegistry.js';
import { Process } from './engine/processes/Process.js';
import { PbaReduceProcess } from './engine/processes/PbaReduceProcess.js';
import { DebugPassthroughProcess } from './engine/processes/DebugPassthroughProcess.js';
import { LucasMultiplyPipelineProcess } from './engine/processes/LucasMultiplyPipelineProcess.js';
import { LucasDividePipelineProcess } from './engine/processes/LucasDividePipelineProcess.js';
import { GoldenMatrixTransformProcess } from './engine/processes/GoldenMatrixTransformProcess.js';
import { LucasMatrixTransformProcess } from './engine/processes/LucasMatrixTransformProcess.js';
import { BandedLucasMultiplyProcess } from './engine/processes/BandedLucasMultiplyProcess.js';
import { MWNGoldenMultiplyProcess } from './engine/processes/MWNGoldenMultiplyProcess.js';
import { GoldenMaterializeProcess } from './engine/processes/GoldenMaterializeProcess.js';
import { MWNGoldenDivideProcess } from './engine/processes/MWNGoldenDivideProcess.js';
import { MWNDivideProcess } from './engine/processes/MWNDivideProcess.js';
import { Reporter } from './testing/Reporter.js';
import { NumerakMathAPI } from './math_api.js';

processRegistry.register('lucas_multiply_pipeline', LucasMultiplyPipelineProcess);
processRegistry.register('LucasMultiplyPipelineProcess', LucasMultiplyPipelineProcess);
processRegistry.register('lucas_divide_pipeline', LucasDividePipelineProcess);
processRegistry.register('LucasDividePipelineProcess', LucasDividePipelineProcess);
processRegistry.register('golden_matrix_transform', GoldenMatrixTransformProcess);
processRegistry.register('GoldenMatrixTransformProcess', GoldenMatrixTransformProcess);
processRegistry.register('lucas_matrix_transform', LucasMatrixTransformProcess);
processRegistry.register('LucasMatrixTransformProcess', LucasMatrixTransformProcess);
processRegistry.register('banded_lucas_multiply', BandedLucasMultiplyProcess);
processRegistry.register('BandedLucasMultiplyProcess', BandedLucasMultiplyProcess);
processRegistry.register('mwn_golden_multiply', MWNGoldenMultiplyProcess);
processRegistry.register('MWNGoldenMultiplyProcess', MWNGoldenMultiplyProcess);
processRegistry.register('golden_materialize', GoldenMaterializeProcess);
processRegistry.register('GoldenMaterializeProcess', GoldenMaterializeProcess);
processRegistry.register('mwn_golden_divide', MWNGoldenDivideProcess);
processRegistry.register('MWNGoldenDivideProcess', MWNGoldenDivideProcess);
processRegistry.register('MWNDivideProcess', MWNDivideProcess);

let resolveRuntimeReady;
window.runtimeReadyPromise = new Promise(resolve => {
    resolveRuntimeReady = resolve;
});

// Override console.log to broadcast to the terminal via WebSocket
const originalConsoleLog = console.log;
let globalSocket = null;
console.log = function(...args) {
    originalConsoleLog.apply(console, args);
    if (globalSocket && globalSocket.readyState === WebSocket.OPEN) {
        try {
            const msg = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
            globalSocket.send(JSON.stringify({ type: 'log', payload: '[BROWSER LOG] ' + msg }));
        } catch(e) {}
    }
};

// --- Test Harness Class (The Nexus) ---
class TestHarness {
    constructor() {
        this.socket = null;
        this.connect();
    }

    connect() {
        this.socket = new WebSocket('ws://localhost:8080');
        globalSocket = this.socket;
        this.socket.onopen = () => console.log("WebSocket connection established.");
        this.socket.onclose = () => {
            console.log("WebSocket connection closed. Reconnecting in 2 seconds...");
            setTimeout(() => this.connect(), 2000);
        };
        this.socket.onmessage = (event) => this.handleMessage(event);
        this.socket.onerror = (error) => console.error(`WebSocket Error: ${error.message}`);
    }

    async handleMessage(event) {
        const msg = JSON.parse(event.data);
        if (msg.type === 'execute') {
            this.runTest(msg.payload);
        }
    }

    createTestInterface(reporter) {
        const sendLog = (type, message) => {
            const timestamp = Math.round(performance.now() - reporter.startTime);
            if (this.socket && this.socket.readyState === WebSocket.OPEN) {
                const payload = `[${type.toUpperCase()}] [${timestamp}ms] ${message}`;
                this.socket.send(JSON.stringify({ type: 'log', payload }));
            }
            const consoleMethod = type === 'success' ? 'log' : type;
            console[consoleMethod] ? console[consoleMethod](message) : console.log(message);
        };

        return {
            log: (message) => { reporter.log(message); sendLog('log', message); },
            pass: (message) => { reporter.pass(message); sendLog('success', message); },
            fail: (message) => { reporter.fail(message); sendLog('error', message); },
            warn: (message) => { reporter.warn(message); sendLog('warn', message); },
            error: (message) => { reporter.error(message); sendLog('error', message); }
        };
    }

    async runTest(scriptContent) {
        const reporter = new Reporter('Dynamic Test');
        const testInterface = this.createTestInterface(reporter);
        
        try {
            let isRpc = false;
            let rpcPayload = null;
            try {
                if (scriptContent.trim().startsWith('{')) {
                    rpcPayload = JSON.parse(scriptContent, (k, v) => (typeof v === 'string' && v.endsWith('n') && /^[0-9]+n$/.test(v)) ? BigInt(v.slice(0, -1)) : v);
                    if (rpcPayload.isNumerakRpc) isRpc = true;
                }
            } catch(e) {}

            if (isRpc) {
                const { NumerakGraph, Numerak } = await import('./numerak.js');
                const builder = new NumerakGraph(rpcPayload.options);
                builder.nodes = rpcPayload.nodes;
                builder.constants = rpcPayload.constants;
                builder.nodeCounter = rpcPayload.nodeCounter;
                
                const execution_inputs = rpcPayload.dataInputs || {};
                
                const batchSize = rpcPayload.batchSize || 1;
                const results = await Numerak.compute(runtime, builder, execution_inputs, batchSize, rpcPayload.finalOutputId);
                
                if (batchSize === 1) {
                    const gpuResultArray = results[0][rpcPayload.finalOutputId];
                    if (true) {
                        try {
                            const { GraphCompiler } = await import('./engine/GraphCompiler.js');
                            const compiler = new GraphCompiler(runtime, builder.options);
                            // (Verbose megakernel printing removed)
                        } catch(e) {
                            console.error("WGSL DUMP ERROR:", e);
                        }
                    }
                    // Return the raw buffer directly via socket so it does not spam the VM console
                    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
                        this.socket.send(JSON.stringify({ type: 'log', payload: "GPU_RAW_BUFFER:" + JSON.stringify(Array.from(gpuResultArray)) }));
                    }
                } else {
                    // Only serialize the first result to avoid massive WebSocket payloads
                    let firstResult = results[0];
                    let obj = { job_id: firstResult.job_id };
                    for (const key of Object.keys(firstResult)) {
                        if (key !== 'job_id') obj[key] = Array.from(firstResult[key]);
                    }
                    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
                        this.socket.send(JSON.stringify({ type: 'log', payload: "GPU_RAW_BUFFER:" + JSON.stringify([obj]) }));
                    }
                }
            } else {
                const testFunction = new Function('runtime', 'test', `return (async (runtime, test) => { ${scriptContent} })(runtime, test);`);
                await testFunction(runtime, testInterface);
            }
        } catch (e) {
            testInterface.fail(`FATAL HARNESS ERROR: An uncaught exception occurred. ${e.message}\n${e.stack}`);
        } finally {
            const finalReport = reporter.digest();
            const reportJson = JSON.stringify(finalReport, null, 2);
            
//            console.log(reportJson);
            if (this.socket && this.socket.readyState === WebSocket.OPEN) {
                this.socket.send(JSON.stringify({ type: 'log', payload: `--- Final Report ---\n${reportJson}` }));
                setTimeout(e => this.socket.send(JSON.stringify({ type: 'eot' })), 50);
            }
        }
    }
}

// --- Global Scope Setup ---
async function main() {
    window.NumerakEngineV2 = NumerakEngineV2;
    window.TestDataGenerator = TestDataGenerator;
    window.runtime = runtime;
    window.processRegistry = processRegistry;
    window.Process = Process;

    const success = await initWebGPU(runtime);
    if (!success) {
        console.error("Fatal: WebGPU Runtime initialization failed.");
        resolveRuntimeReady(false);
        return;
    }

    // Level 1 legacy processes removed for Megakernel:
    // processRegistry.register('pba_reduce', PbaReduceProcess);
    // processRegistry.register('debug_passthrough', DebugPassthroughProcess);
    
    console.log("Numerak App and Engines Loaded. Runtime is initialized.");

    new TestHarness();
    
    resolveRuntimeReady(true);
}

main();
