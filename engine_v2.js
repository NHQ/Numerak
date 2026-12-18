// Numerak/engine_v2.js
import { GraphCompiler, isControlFlowNode, getControlFlowOpName } from './engine/GraphCompiler.js';
import { processRegistry } from './engine/ProcessRegistry.js';
import { executeInstructionsOnCpuHeap, writeInputsToCpuHeap } from './engine/CpuGraphInterpreter.js';

export class NumerakEngineV2 {
    constructor(runtime, options = {}) {
        this.runtime = runtime || { device: null, mode: 'js', log: () => {} };
        this.device = (options && options.mode === 'js') ? null : (this.runtime.device || null);
        this.compiler = new GraphCompiler(this.runtime, options);
        this.listeners = new Map();
        this.job_counter = 0;
        this.graphCache = new Map();
        this.megakernelPipelines = new Map();
        this.jobCache = new Map();
        this.lastStreamStats = null;
    }

    _hashGraph(graph, batch_size) {
        let str = `BATCH:${batch_size}|L:${this.compiler.options.limbCount}|FP:${this.compiler.options.fpBits}|MB:${this.compiler.options.maxBins}|`;
        const nodes = Array.isArray(graph) ? graph : (graph.nodes || []);
        for (const node of nodes) {
            const cfOp = getControlFlowOpName(node);
            if (cfOp) {
                const cfMeta = {
                    op: cfOp,
                    label: node.label,
                    target: node.target,
                    skipTarget: node.skipTarget,
                    reg: node.reg,
                    count: node.count,
                    countVar: node.countVar,
                    var: node.var,
                    input: node.input,
                    syndromeVar: node.syndromeVar,
                    marginVar: node.marginVar,
                    minMargin: node.minMargin,
                    tickOut: node.tickOut,
                    out: node.out,
                    inputs: node.inputs,
                    outputs: node.outputs,
                    params: node.params
                };
                str += `${node.id}:CF:${JSON.stringify(cfMeta)}|`;
            } else {
                const procName = typeof node.process === 'string' ? node.process : node.process.constructor.name;
                str += `${node.id}:${node.label || ''}:${procName}:${JSON.stringify(node.inputs)}:${JSON.stringify(node.outputs)}:${JSON.stringify(node.params)}|`;
            }
        }
        return str;
    }

    _writeInputsToHeap(heapBuffer, heap_map, inputs, batch_size, totalHeapPerJob) {
        if (!inputs) return;
        const { device } = this;
        const limbCount = this.compiler.options.limbCount;

        for (const [ext_id, heap_info] of heap_map.entries()) {
            const data = inputs[ext_id];
            if (data === undefined || data === null) continue;

            let dataBuffer;
            if (data instanceof Uint32Array) {
                dataBuffer = data;
            } else if (ArrayBuffer.isView(data)) {
                dataBuffer = new Uint32Array(data.buffer, data.byteOffset, Math.floor(data.byteLength / 4));
            } else if (Array.isArray(data)) {
                dataBuffer = new Uint32Array(data);
            } else if (typeof data === 'object') {
                dataBuffer = new Uint32Array(Object.values(data));
            } else {
                dataBuffer = data;
            }

            // If precision auto-upscaled limbCount after a caller pre-packed a narrower Uint32Array
            // (e.g. 8 limbs/element -> 16 limbs/element), zero-extend each element into limbCount limbs!
            const slotSize = heap_info.size || 1;
            const totalElements = slotSize * batch_size;
            const expectedWords = totalElements * limbCount;
            if (
                dataBuffer instanceof Uint32Array &&
                dataBuffer.length > 0 &&
                dataBuffer.length < expectedWords &&
                dataBuffer.length % totalElements === 0
            ) {
                const srcLimbs = dataBuffer.length / totalElements;
                const widened = new Uint32Array(expectedWords);
                for (let el = 0; el < totalElements; el++) {
                    widened.set(dataBuffer.subarray(el * srcLimbs, (el + 1) * srcLimbs), el * limbCount);
                }
                dataBuffer = widened;
            }

            if (batch_size === 1) {
                const byteOffset = heap_info.heap_index * limbCount * 4;
                device.queue.writeBuffer(heapBuffer, byteOffset, dataBuffer);
            } else {
                // For batch sizes > 1, scatter each job's input into its exact TOTAL_HEAP_PER_JOB partition
                const elementsPerJob = dataBuffer.length / batch_size;
                for (let j = 0; j < batch_size; j++) {
                    const jobData = dataBuffer.subarray(j * elementsPerJob, (j + 1) * elementsPerJob);
                    const byteOffset = (j * totalHeapPerJob + heap_info.heap_index * limbCount) * 4;
                    device.queue.writeBuffer(heapBuffer, byteOffset, jobData);
                }
            }
        }
    }

    init(runtime) {
        // This method is redundant if the constructor handles initialization.
        // Kept for potential backward compatibility, but new code should use the constructor.
        if (!this.runtime) {
            this.runtime = runtime;
            this.device = runtime.device;
            this.compiler = new GraphCompiler(runtime); // Default options on legacy init
        }
    }

    on(eventName, listener) {
        if (!this.listeners.has(eventName)) this.listeners.set(eventName, []);
        this.listeners.get(eventName).push(listener);
    }

    emit(eventName, ...args) {
        if (this.listeners.has(eventName)) {
            this.listeners.get(eventName).forEach(listener => listener(...args));
            this.listeners.delete(eventName);
        }
    }

    exec(graph, inputs, output_node_id, batch_size = 1, do_readback = true) {
        const job_id = `job_graph_${this.job_counter++}`;
        this._execute_graph(job_id, graph, inputs, output_node_id, batch_size, do_readback)
            .catch(err => {
                this.runtime.log(`[Engine Safety Net] Caught error from _execute_graph: ${err.message}`, 'error');
                this.emit(job_id, err, null);
            });
        return job_id;
    }

    async _execute_graph(job_id, graph, inputs, output_node_id, batch_size, do_readback) {
        try {
            const { device } = this;
            const nodesList = Array.isArray(graph) ? graph : (graph.nodes || []);
            const cacheKey = this._hashGraph(nodesList, batch_size);

            if (!device) {
                await Promise.resolve();
                let cached = this.graphCache.get(cacheKey);
                if (!cached) {
                    const opcodeMap = new Map(this.compiler.buildOpcodeMap(nodesList));
                    const compiled = this.compiler.compile(nodesList, batch_size, output_node_id);
                    const totalHeapPerJob = Math.max(1, compiled.heap_gen_id) * this.compiler.options.limbCount;
                    const cpuHeap = new Uint32Array(totalHeapPerJob * batch_size);
                    cached = {
                        isCpu: true,
                        compiled,
                        baseCompiled: compiled,
                        wasStreamed: false,
                        cpuHeap,
                        opcodeMap,
                        allocatedBatchSize: batch_size,
                        lastBatchSize: batch_size,
                        allocatedHeapGenId: compiled.heap_gen_id,
                        instructionBufferSize: Math.max(compiled.instructions.byteLength, 65536),
                        totalHeapPerJob,
                        wgsl: null
                    };
                    this.graphCache.set(cacheKey, cached);
                } else if (cached.wasStreamed) {
                    cached.compiled = cached.baseCompiled;
                    cached.lastBatchSize = batch_size;
                    cached.wasStreamed = false;
                }

                this.jobCache.set(job_id, cached);
                const { compiled, cpuHeap, opcodeMap, totalHeapPerJob } = cached;
                const { heap_map } = compiled;
                const limbCount = this.compiler.options.limbCount;
                const fpBits = this.compiler.options.fpBits;

                let final_output_var = compiled.final_output_var;
                if (output_node_id) {
                    if (heap_map.has(output_node_id)) {
                        const h = heap_map.get(output_node_id);
                        final_output_var = { external_id: output_node_id, heap_index: h.heap_index, size: h.size || 1 };
                    } else {
                        const target_node = nodesList.find(n => n.id === output_node_id);
                        if (target_node) {
                            for (const [ext_id, h] of heap_map.entries()) {
                                if (h.logical_names && h.logical_names.some(ln => ln.startsWith(target_node.id + '.'))) {
                                    final_output_var = { external_id: ext_id, heap_index: h.heap_index, size: h.size || 1 };
                                    break;
                                }
                            }
                        }
                    }
                }

                writeInputsToCpuHeap(cpuHeap, heap_map, inputs, batch_size, totalHeapPerJob, limbCount);
                executeInstructionsOnCpuHeap({
                    heap: cpuHeap,
                    instructions: compiled.instructions,
                    instructionCount: compiled.instruction_count,
                    opcodeMap,
                    heapMap: heap_map,
                    exp2LutBuffer: compiled.exp2_lut_buffer,
                    options: this.compiler.options,
                    batchSize: batch_size,
                    totalHeapPerJob
                });

                if (!do_readback) {
                    this.emit(job_id, null, { status: 'dispatched', backend: 'cpu' });
                    return;
                }

                const full_heap_array = cpuHeap.slice();
                const results = [];
                const finalSize = final_output_var ? (final_output_var.size || 1) : 1;
                for (let i = 0; i < batch_size; i++) {
                    if (final_output_var) {
                        const elementOffset = i * totalHeapPerJob + final_output_var.heap_index * limbCount;
                        const single_result = full_heap_array.slice(elementOffset, elementOffset + finalSize * limbCount);
                        single_result.limbCount = limbCount;
                        single_result.fpBits = fpBits;
                        results.push({
                            [final_output_var.external_id]: single_result,
                            results: single_result,
                            limbCount,
                            fpBits,
                            backend: 'cpu'
                        });
                    } else {
                        results.push({
                            results: new Uint32Array(0),
                            limbCount,
                            fpBits,
                            backend: 'cpu'
                        });
                    }
                }
                results.fullHeap = full_heap_array;
                results.heapMap = heap_map;
                results.instructions = compiled.instructions;
                results.limbCount = limbCount;
                results.fpBits = fpBits;
                results.backend = 'cpu';

                this.emit(job_id, null, results);
                return;
            }
            
            const getProcessName = n => typeof n.process === 'string' ? n.process : n.process.constructor.name;
            const used_opcodes =
                `${this.compiler.options.limbCount}_${this.compiler.options.fpBits}_${this.compiler.options.maxBins}:` +
                [...new Set(nodesList.filter(n => !isControlFlowNode(n)).map(getProcessName))].sort().join(',');
            
            let pipelineCache = this.megakernelPipelines.get(used_opcodes);
            if (!pipelineCache) {
                const mk_start = performance.now();
                const megakernel_wgsl = this.compiler.generateMegakernel(nodesList);
                const mk_end = performance.now();
                this.last_wgsl = megakernel_wgsl;
                this.last_opcodeMap = Object.fromEntries(this.compiler.opcodeMap);
                const compilePromise = (async () => {
                    const shaderModule = device.createShaderModule({ code: megakernel_wgsl });
                    const compilationInfo = await shaderModule.getCompilationInfo();
                    
                    const hasErrors = compilationInfo.messages.some(m => m.type === 'error');
                    if (hasErrors) {
                        let errStr = "WGSL Compilation Error:\n";
                        const lines = megakernel_wgsl.split('\n');
                        for (const m of compilationInfo.messages) {
                            if (m.type === 'error') {
                                errStr += `Line ${m.lineNum}: ${m.message}\n`;
                                if (m.lineNum > 0 && m.lineNum <= lines.length) {
                                    errStr += `> ${lines[m.lineNum - 1]}\n`;
                                }
                            }
                        }
                        this.runtime.log("Failed WGSL dump to console...", 'error');
                        console.log(megakernel_wgsl);
                        this.runtime.log(errStr, 'error');
                        throw new Error(errStr);
                    }
                    
                    const pl_start = performance.now();
                    this.runtime.log(`[NumerakEngineV2] Starting createComputePipelineAsync...`);
                    const pipeline = await device.createComputePipelineAsync({
                        layout: 'auto',
                        compute: { module: shaderModule, entryPoint: 'main' },
                    });
                    this.runtime.log(`[NumerakEngineV2] Finished createComputePipelineAsync.`);
                    const pl_end = performance.now();
                    this.runtime.log(`[Timer] generateMegakernel (JS string): ${(mk_end - mk_start).toFixed(2)} ms`);
                    this.runtime.log(`[Timer] WebGPU createComputePipelineAsync: ${(pl_end - pl_start).toFixed(2)} ms`);
                    return pipeline;
                })();
                
                pipelineCache = {
                    promise: compilePromise,
                    opcodeMap: new Map(this.compiler.opcodeMap),
                    wgsl: megakernel_wgsl
                };
                
                this.megakernelPipelines.set(used_opcodes, pipelineCache);
            }
            
            // Wait for the shared promise
            const megakernelPipeline = await pipelineCache.promise;
            
            let cached = this.graphCache.get(cacheKey);
            if (!cached) {
                this.compiler.opcodeMap = pipelineCache.opcodeMap;
                const compiled = this.compiler.compile(nodesList, batch_size, output_node_id);
                // Allocate HEAP and SCRATCH
                const SCRATCH_VAR_COUNT = Math.ceil((this.compiler.options.maxBins * 64) / this.compiler.options.limbCount);
                const heapBuffer = device.createBuffer({
                    size: (compiled.heap_gen_id + SCRATCH_VAR_COUNT) * this.compiler.options.limbCount * batch_size * 4,
                    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
                });
                
                const scratchBuffer = device.createBuffer({
                    size: this.compiler.options.maxBins * 64 * batch_size * 4,
                    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC,
                });
                
                const INSTRUCTION_SIZE = compiled.instructions.byteLength;
                const instructionBufferSize = Math.max(INSTRUCTION_SIZE, 65536); // Support streaming up to 64KB instructions
                const instructionBuffer = device.createBuffer({
                    size: instructionBufferSize,
                    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
                });
                device.queue.writeBuffer(instructionBuffer, 0, compiled.instructions);

                const bindGroupEntries = [];
                let binding_counter = 0;

                bindGroupEntries.push({ binding: binding_counter++, resource: { buffer: heapBuffer } });
                bindGroupEntries.push({ binding: binding_counter++, resource: { buffer: instructionBuffer } });
                
                // instruction_count
                const countArray = new Uint32Array([compiled.instruction_count]);
                const countBuffer = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
                device.queue.writeBuffer(countBuffer, 0, countArray);
                bindGroupEntries.push({ binding: binding_counter++, resource: { buffer: countBuffer } });
                
                // TOTAL_HEAP_PER_JOB = (heap_gen_id + SCRATCH_VAR_COUNT) * LIMB_COUNT
                const totalHeapPerJob = (compiled.heap_gen_id + SCRATCH_VAR_COUNT) * this.compiler.options.limbCount;
                const totalHeapPerJobArray = new Uint32Array([totalHeapPerJob]);
                const totalHeapPerJobBuffer = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
                device.queue.writeBuffer(totalHeapPerJobBuffer, 0, totalHeapPerJobArray);
                bindGroupEntries.push({ binding: binding_counter++, resource: { buffer: totalHeapPerJobBuffer } });
                
                // BATCH_SIZE
                const batchSizeArray = new Uint32Array([batch_size]);
                const batchSizeBuffer = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
                device.queue.writeBuffer(batchSizeBuffer, 0, batchSizeArray);
                bindGroupEntries.push({ binding: binding_counter++, resource: { buffer: batchSizeBuffer } });
                
                // EXP2_LUT Buffer (Unconditionally bind to match megakernel layout)
                const exp2LutArray = compiled.exp2_lut_buffer;
                const minLutSize = Math.max(exp2LutArray ? exp2LutArray.byteLength : 0, this.compiler.options.limbCount * 4, 128);
                const exp2LutBuffer = device.createBuffer({
                    size: minLutSize,
                    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
                });
                if (exp2LutArray.byteLength > 0) {
                    device.queue.writeBuffer(exp2LutBuffer, 0, exp2LutArray);
                }
                bindGroupEntries.push({ binding: 5, resource: { buffer: exp2LutBuffer } });
                
                // Add SCRATCH_BUFFER binding at binding 6
                bindGroupEntries.push({ binding: 6, resource: { buffer: scratchBuffer } });
                
                const bindGroup = device.createBindGroup({
                    layout: megakernelPipeline.getBindGroupLayout(0),
                    entries: bindGroupEntries,
                });

                const activeReadbackWords = Math.max(
                    1,
                    (batch_size - 1) * totalHeapPerJob + Math.max(1, compiled.heap_gen_id) * this.compiler.options.limbCount
                );
                const readbackByteSize = activeReadbackWords * 4;
                const readbackBuffer = device.createBuffer({
                    size: readbackByteSize,
                    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
                });

                cached = {
                    compiled,
                    baseCompiled: compiled,
                    wasStreamed: false,
                    heapBuffer,
                    scratchBuffer,
                    readbackBuffer,
                    readbackByteSize,
                    readbackBusy: false,
                    bindGroup,
                    instructionBuffer,
                    instructionBufferSize,
                    countBuffer,
                    batchSizeBuffer,
                    allocatedBatchSize: batch_size,
                    lastBatchSize: batch_size,
                    allocatedHeapGenId: compiled.heap_gen_id,
                    megakernelPipeline,
                    opcodeMap: pipelineCache.opcodeMap,
                    wgsl: pipelineCache.wgsl,
                    totalHeapPerJob
                };
                this.graphCache.set(cacheKey, cached);
            } else if (cached.wasStreamed) {
                // Restore base instruction stream when reusing a previously streamed graph cache entry
                cached.compiled = cached.baseCompiled;
                device.queue.writeBuffer(cached.instructionBuffer, 0, cached.baseCompiled.instructions);
                device.queue.writeBuffer(cached.countBuffer, 0, new Uint32Array([cached.baseCompiled.instruction_count]));
                if (cached.lastBatchSize !== batch_size) {
                    device.queue.writeBuffer(cached.batchSizeBuffer, 0, new Uint32Array([batch_size]));
                    cached.lastBatchSize = batch_size;
                }
                cached.wasStreamed = false;
            }

            const { compiled, heapBuffer, bindGroup, totalHeapPerJob } = cached;
            this.jobCache.set(job_id, cached);
            const { heap_map } = compiled;
            let final_output_var = compiled.final_output_var;

            if (output_node_id) {
                if (heap_map.has(output_node_id)) {
                    const h = heap_map.get(output_node_id);
                    final_output_var = { external_id: output_node_id, heap_index: h.heap_index, size: h.size || 1 };
                } else {
                    const target_node = nodesList.find(n => n.id === output_node_id);
                    if (target_node) {
                        for (const [ext_id, h] of heap_map.entries()) {
                            if (h.logical_names && h.logical_names.some(ln => ln.startsWith(target_node.id + '.'))) {
                                final_output_var = { external_id: ext_id, heap_index: h.heap_index, size: h.size || 1 };
                                break;
                            }
                        }
                    }
                }
            }

            this._writeInputsToHeap(heapBuffer, heap_map, inputs, batch_size, totalHeapPerJob);

            const limbCount = this.compiler.options.limbCount;
            const fpBits = this.compiler.options.fpBits;
            const activeWords = Math.max(
                1,
                (batch_size - 1) * totalHeapPerJob + Math.max(1, compiled.heap_gen_id) * limbCount
            );
            const copyBytes = Math.min(heapBuffer.size, activeWords * 4);

            const commandEncoder = device.createCommandEncoder();
            const pass = commandEncoder.beginComputePass();
            pass.setPipeline(megakernelPipeline);
            pass.setBindGroup(0, bindGroup);
            pass.dispatchWorkgroups(batch_size);
            pass.end();

            if (!do_readback) {
                device.queue.submit([commandEncoder.finish()]);
                await device.queue.onSubmittedWorkDone();
                this.emit(job_id, null, { status: 'dispatched' });
                return;
            }

            // Single-submit fused active-heap readback using pooled staging buffer (skips SCRATCH_VAR_COUNT tail)
            let usePooled = Boolean(cached.readbackBuffer && !cached.readbackBusy && copyBytes <= cached.readbackByteSize);
            let stagingBuf = usePooled
                ? cached.readbackBuffer
                : device.createBuffer({ size: copyBytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
            if (usePooled) cached.readbackBusy = true;

            commandEncoder.copyBufferToBuffer(heapBuffer, 0, stagingBuf, 0, copyBytes);
            device.queue.submit([commandEncoder.finish()]);

            let full_heap_array;
            try {
                await stagingBuf.mapAsync(GPUMapMode.READ, 0, copyBytes);
                const mappedCopy = stagingBuf.getMappedRange(0, copyBytes).slice(0);
                stagingBuf.unmap();
                full_heap_array = new Uint32Array(mappedCopy);
            } finally {
                if (usePooled) {
                    cached.readbackBusy = false;
                } else {
                    stagingBuf.destroy();
                }
            }

            const results = [];
            const TOTAL_HEAP_PER_JOB = totalHeapPerJob;
            const finalSize = final_output_var ? (final_output_var.size || 1) : 1;
            for (let i = 0; i < batch_size; i++) {
                if (final_output_var) {
                    const elementOffset = i * TOTAL_HEAP_PER_JOB + final_output_var.heap_index * limbCount;
                    const single_result = full_heap_array.slice(elementOffset, elementOffset + finalSize * limbCount);
                    single_result.limbCount = limbCount;
                    single_result.fpBits = fpBits;
                    results.push({ 
                        [final_output_var.external_id]: single_result,
                        results: single_result,
                        limbCount,
                        fpBits,
                        wgsl: cached.wgsl
                    });
                } else {
                    results.push({
                        results: new Uint32Array(0),
                        limbCount,
                        fpBits,
                        wgsl: cached.wgsl
                    });
                }
            }
            results.fullHeap = full_heap_array;
            results.heapMap = heap_map;
            results.instructions = compiled.instructions;
            results.limbCount = limbCount;
            results.fpBits = fpBits;
            
            this.emit(job_id, null, results);

        } catch (e) {
            this.runtime.log(`Graph execution failed: ${e.message}`, 'error');
            this.emit(job_id, e, null);
        }
    }

    async stream(job_id, new_graph, batch_size = null, new_inputs = null) {
        try {
            const t0 = performance.now();
            const { device } = this;
            const nodes = Array.isArray(new_graph) ? new_graph : new_graph.nodes;
            const cached = this.jobCache.get(job_id);
            if (!cached) throw new Error(`Job ${job_id} not found for streaming`);

            const effectiveBatch = batch_size ?? cached.allocatedBatchSize;
            if (effectiveBatch > cached.allocatedBatchSize) {
                throw new Error(`Stream batch_size (${effectiveBatch}) exceeds allocated batch capacity (${cached.allocatedBatchSize})`);
            }

            // Restore the exact opcodeMap bound to this job's cached WGSL pipeline
            this.compiler.opcodeMap = cached.opcodeMap;
            const compiled = this.compiler.compile(nodes, effectiveBatch, null, cached.compiled.heap_map);

            if (compiled.heap_gen_id > cached.allocatedHeapGenId) {
                throw new Error(`Streamed graph requires ${compiled.heap_gen_id} heap slots, exceeding allocated capacity ${cached.allocatedHeapGenId}`);
            }
            if (compiled.instructions.byteLength > cached.instructionBufferSize) {
                throw new Error(`Streamed instruction stream (${compiled.instructions.byteLength} B) exceeds buffer capacity (${cached.instructionBufferSize} B)`);
            }
            
            if (cached.isCpu || !device) {
                const limbCount = this.compiler.options.limbCount;
                cached.lastBatchSize = effectiveBatch;
                if (new_inputs) {
                    writeInputsToCpuHeap(cached.cpuHeap, compiled.heap_map, new_inputs, effectiveBatch, cached.totalHeapPerJob, limbCount);
                }
                cached.compiled = compiled;
                cached.wasStreamed = true;
                const tDispatch = performance.now();
                executeInstructionsOnCpuHeap({
                    heap: cached.cpuHeap,
                    instructions: compiled.instructions,
                    instructionCount: compiled.instruction_count,
                    opcodeMap: cached.opcodeMap,
                    heapMap: compiled.heap_map,
                    exp2LutBuffer: compiled.exp2_lut_buffer,
                    options: this.compiler.options,
                    batchSize: effectiveBatch,
                    totalHeapPerJob: cached.totalHeapPerJob
                });
                const tEnd = performance.now();
                this.lastStreamStats = {
                    compileAndWriteMs: tDispatch - t0,
                    gpuDispatchMs: tEnd - tDispatch,
                    totalMs: tEnd - t0,
                    instructionCount: compiled.instruction_count,
                    backend: 'cpu'
                };
                return true;
            }
            
            device.queue.writeBuffer(cached.instructionBuffer, 0, compiled.instructions);
            const countArray = new Uint32Array([compiled.instruction_count]);
            device.queue.writeBuffer(cached.countBuffer, 0, countArray);
            if (effectiveBatch !== cached.lastBatchSize) {
                device.queue.writeBuffer(cached.batchSizeBuffer, 0, new Uint32Array([effectiveBatch]));
                cached.lastBatchSize = effectiveBatch;
            }
            if (new_inputs) {
                this._writeInputsToHeap(cached.heapBuffer, compiled.heap_map, new_inputs, effectiveBatch, cached.totalHeapPerJob);
            }

            cached.compiled = compiled;
            cached.wasStreamed = true;
            const tDispatch = performance.now();
            
            const commandEncoder = device.createCommandEncoder();
            const pass = commandEncoder.beginComputePass();
            pass.setPipeline(cached.megakernelPipeline);
            pass.setBindGroup(0, cached.bindGroup);
            pass.dispatchWorkgroups(effectiveBatch);
            pass.end();
            device.queue.submit([commandEncoder.finish()]);
            await device.queue.onSubmittedWorkDone();

            const tEnd = performance.now();
            this.lastStreamStats = {
                compileAndWriteMs: tDispatch - t0,
                gpuDispatchMs: tEnd - tDispatch,
                totalMs: tEnd - t0,
                instructionCount: compiled.instruction_count
            };
            return true;
        } catch(e) {
            this.runtime.log(`Graph streaming failed: ${e.message}`, 'error');
            throw e;
        }
    }

    async readback(job_id, output_node_id, batch_size = null) {
        const cached = this.jobCache.get(job_id);
        if (!cached) throw new Error(`Job ${job_id} not found for readback`);
        
        const effectiveBatch = batch_size ?? cached.lastBatchSize ?? 1;
        const { compiled, heapBuffer, totalHeapPerJob } = cached;
        const full_heap_array = cached.isCpu
            ? cached.cpuHeap.slice()
            : await this.runtime.readback(heapBuffer, Uint32Array);
        
        let final_output_var = compiled.final_output_var;
        if (output_node_id && compiled.heap_map.has(output_node_id)) {
            const h = compiled.heap_map.get(output_node_id);
            final_output_var = { external_id: output_node_id, heap_index: h.heap_index, size: h.size || 1 };
        }
        
        const results = [];
        const limbCount = this.compiler.options.limbCount;
        const TOTAL_HEAP_PER_JOB = totalHeapPerJob;
        const finalSize = final_output_var ? (final_output_var.size || 1) : 1;
        
        for (let i = 0; i < effectiveBatch; i++) {
            if (final_output_var) {
                const elementOffset = i * TOTAL_HEAP_PER_JOB + final_output_var.heap_index * limbCount;
                const single_result = full_heap_array.slice(elementOffset, elementOffset + finalSize * limbCount);
                results.push({ 
                    [final_output_var.external_id]: single_result,
                    results: single_result
                });
            } else {
                results.push({ results: new Uint32Array(0) });
            }
        }
        results.fullHeap = full_heap_array;
        results.heapMap = compiled.heap_map;
        return results;
    }
}
