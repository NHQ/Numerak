// Numerak/engine_v2.js (Final Correction)
import { GraphCompiler } from './engine/GraphCompiler.js';
import { processRegistry } from './engine/ProcessRegistry.js';

export class NumerakEngineV2 {
    constructor(runtime, options = {}) {
        this.runtime = runtime;
        this.device = runtime.device;
        this.compiler = new GraphCompiler(runtime, options);
        this.listeners = new Map();
        this.job_counter = 0;
        this.graphCache = new Map();
        this.megakernelPipelines = new Map();
    }

    _hashGraph(graph, batch_size) {
        let str = `BATCH:${batch_size}|`;
        const nodes = Array.isArray(graph) ? graph : (graph.nodes || []);
        for (const node of nodes) {
            str += `${node.id}:${node.process}:${JSON.stringify(node.inputs)}:${JSON.stringify(node.params)}|`;
        }
        return str;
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

    exec(graph, inputs, output_node_id, batch_size = 1) {
        const job_id = `job_graph_${this.job_counter++}`;
        // Fire-and-forget the async execution, but attach a catch handler
        // to prevent unhandled promise rejections. The internal try/catch
        // already emits the error, so this is primarily a safety net.
        this._execute_graph(job_id, graph, inputs, output_node_id, batch_size)
            .catch(err => {
                this.runtime.log(`[Engine Safety Net] Caught error from _execute_graph: ${err.message}`, 'error');
                // Ensure the event is still emitted if the internal try/catch fails.
                if (!this.listeners.has(job_id)) {
                     this.emit(job_id, err, null);
                }
            });
        return job_id;
    }

    async _execute_graph(job_id, graph, inputs, output_node_id, batch_size) {
        try {
            const { device } = this;
            const cacheKey = this._hashGraph(graph, batch_size);
            
            const getProcessName = n => typeof n.process === 'string' ? n.process : n.process.constructor.name;
            const used_opcodes = [...new Set(graph.nodes ? graph.nodes.map(getProcessName) : graph.map(getProcessName))].sort().join(',');
            
            let megakernelPipeline = this.megakernelPipelines.get(used_opcodes);
            if (!megakernelPipeline) {
                const mk_start = performance.now();
                const megakernel_wgsl = this.compiler.generateMegakernel(graph);
                const mk_end = performance.now();
                this.last_wgsl = megakernel_wgsl;
                this.last_opcodeMap = Object.fromEntries(this.compiler.opcodeMap);
                
                const pl_start = performance.now();
                const shaderModule = device.createShaderModule({ code: megakernel_wgsl });
                megakernelPipeline = await device.createComputePipelineAsync({
                    layout: 'auto',
                    compute: { module: shaderModule, entryPoint: 'main' },
                });
                const pl_end = performance.now();
                this.runtime.log(`[Timer] generateMegakernel (JS string): ${(mk_end - mk_start).toFixed(2)} ms`);
                this.runtime.log(`[Timer] WebGPU createComputePipelineAsync: ${(pl_end - pl_start).toFixed(2)} ms`);
                
                this.megakernelPipelines.set(used_opcodes, megakernelPipeline);
            }
            
            let cached = this.graphCache.get(cacheKey);
            if (!cached) {
                const nodes = Array.isArray(graph) ? graph : graph.nodes;
                const compiled = this.compiler.compile(nodes, batch_size, output_node_id);
                
                const SCRATCH_VAR_COUNT = 48;
                const HEAP_SIZE = (compiled.heap_gen_id + SCRATCH_VAR_COUNT) * batch_size * this.compiler.options.limbCount * 4;
                const heapBuffer = device.createBuffer({
                    size: HEAP_SIZE,
                    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
                });
                
                const INSTRUCTION_SIZE = compiled.instructions.byteLength;
                const instructionBuffer = device.createBuffer({
                    size: INSTRUCTION_SIZE,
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
                const totalHeapPerJobArray = new Uint32Array([(compiled.heap_gen_id + SCRATCH_VAR_COUNT) * this.compiler.options.limbCount]);
                const totalHeapPerJobBuffer = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
                device.queue.writeBuffer(totalHeapPerJobBuffer, 0, totalHeapPerJobArray);
                bindGroupEntries.push({ binding: binding_counter++, resource: { buffer: totalHeapPerJobBuffer } });
                
                // BATCH_SIZE
                const batchSizeArray = new Uint32Array([batch_size]);
                const batchSizeBuffer = device.createBuffer({ size: 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
                device.queue.writeBuffer(batchSizeBuffer, 0, batchSizeArray);
                bindGroupEntries.push({ binding: binding_counter++, resource: { buffer: batchSizeBuffer } });
                
                // EXP2_LUT Buffer
                if (compiled.required_libs.has('mwn_fp_exp2.wgsl')) {
                    const exp2LutArray = compiled.exp2_lut_buffer;
                    const exp2LutBuffer = device.createBuffer({
                        size: exp2LutArray.byteLength,
                        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
                    });
                    device.queue.writeBuffer(exp2LutBuffer, 0, exp2LutArray);
                    bindGroupEntries.push({ binding: binding_counter++, resource: { buffer: exp2LutBuffer } });
                }
                
                const bindGroup = device.createBindGroup({
                    layout: megakernelPipeline.getBindGroupLayout(0),
                    entries: bindGroupEntries,
                });

                cached = { compiled, heapBuffer, bindGroup };
                this.graphCache.set(cacheKey, cached);
                
                console.log("=== HEAP MAP ===");
                for (const [ext_id, h] of compiled.heap_map.entries()) {
                    console.log(`ext_id: ${ext_id}, heap_index: ${h.heap_index}, size: ${h.size}`);
                }
                console.log("================");
            }

            const { compiled, heapBuffer, bindGroup } = cached;
            const { heap_map } = compiled;
            let final_output_var = compiled.final_output_var;

            if (output_node_id) {
                if (heap_map.has(output_node_id)) {
                    const h = heap_map.get(output_node_id);
                    final_output_var = { external_id: output_node_id, heap_index: h.heap_index, size: h.size || 1 };
                } else {
                    const nodes = Array.isArray(graph) ? graph : (graph.nodes || []);
                    const target_node = nodes.find(n => n.id === output_node_id);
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

            for (const [ext_id, heap_info] of heap_map.entries()) {
                const data = inputs[ext_id];
                if (data) {
                    let dataBuffer;
                    if (ArrayBuffer.isView(data)) {
                        dataBuffer = data;
                    } else if (Array.isArray(data)) {
                        dataBuffer = new Uint32Array(data);
                    } else if (typeof data === 'object') {
                        // Handle cases where JSON.stringify serialized a TypedArray into a generic object like {"0": 1, "1": 2}
                        dataBuffer = new Uint32Array(Object.values(data));
                    } else {
                        dataBuffer = data;
                    }

                    // HEAP mapping offset logic based on job_id memory partitioning layout:
                    // offset = job_id * TOTAL_HEAP_PER_JOB + heap_idx * LIMB_COUNT
                    // Since inputs are provided per-batch-element, we write directly to job 0 (and ignore batched input writes for now unless modified in a loop)
                    // Wait, Numerak batch data inputs are given as a single flat TypedArray.
                    // Actually, if we use job-partitioned memory layout, the CPU input array is NO LONGER interleaved!
                    // Before: element 0 of all jobs, element 1 of all jobs.
                    // Now: Job 0 full data, Job 1 full data.
                    // So we can just write the flat dataBuffer sequentially to the heapBuffer,
                    // BUT it needs to be written to the `heap_idx` offset INSIDE each job's block!
                    
                    const limbCount = this.compiler.options.limbCount;
                    const TOTAL_HEAP_PER_JOB = compiled.heap_gen_id * limbCount;
                    
                    if (batch_size === 1) {
                        const byteOffset = heap_info.heap_index * limbCount * 4;
                        // this.runtime.log(`[DEBUG] writeBuffer: ext_id=${ext_id}, byteOffset=${byteOffset}, byteLength=${dataBuffer.byteLength}`);
                        device.queue.writeBuffer(heapBuffer, byteOffset, dataBuffer);
                    } else {
                        // For batch sizes > 1, scatter the input values into their respective job partitions
                        const elementsPerJob = dataBuffer.length / batch_size;
                        for (let j = 0; j < batch_size; j++) {
                            const jobData = dataBuffer.slice(j * elementsPerJob, (j + 1) * elementsPerJob);
                            const byteOffset = (j * TOTAL_HEAP_PER_JOB + heap_info.heap_index * limbCount) * 4;
                            device.queue.writeBuffer(heapBuffer, byteOffset, jobData);
                        }
                    }
                }
            }

            const commandEncoder = device.createCommandEncoder();
            const pass = commandEncoder.beginComputePass();
            pass.setPipeline(megakernelPipeline);
            pass.setBindGroup(0, bindGroup);
            const workgroup_size = 256;
            let num_workgroups = batch_size;
            pass.dispatchWorkgroups(num_workgroups);
            pass.end();
            device.queue.submit([commandEncoder.finish()]);
            await device.queue.onSubmittedWorkDone();

            const result_buffer = heapBuffer;
            const results = [];
            
            // Read back the entire HEAP once
            const full_heap_array = await this.runtime.readback(result_buffer, Uint32Array);
            try { require('fs').writeFileSync('megakernel_heap_dump.json', JSON.stringify(Array.from(full_heap_array))); } catch(e) {}
            
            const limbCount = this.compiler.options.limbCount;
            const TOTAL_HEAP_PER_JOB = compiled.heap_gen_id * limbCount;
            const finalSize = final_output_var.size || 1;
            for(let i = 0; i < batch_size; i++) {
                const elementOffset = i * TOTAL_HEAP_PER_JOB + final_output_var.heap_index * limbCount;
                
                const single_result = full_heap_array.slice(elementOffset, elementOffset + finalSize * limbCount);
                results.push({ 
                    [final_output_var.external_id]: single_result,
                    results: single_result,
                    wgsl: this.compiler.generateMegakernel(graph)
                });
            }
            results.fullHeap = full_heap_array;
            results.heapMap = heap_map;
            results.instructions = compiled.instructions;
            
            this.emit(job_id, null, results);

        } catch (e) {
            this.runtime.log(`Graph execution failed: ${e.message}`, 'error');
            this.emit(job_id, e, null);
        }
    }
}
