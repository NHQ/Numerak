// Numerak/runtime_init.js
import { load_wgsl_stdlib } from './engine/wgsl_stdlib.js';

const consoleContainer = document.getElementById('console');

function logToConsole(message, type = 'log') {
    const el = document.createElement('div');
    el.className = `log-${type}`;
    el.textContent = `> ${message}`;
    consoleContainer.appendChild(el);
    console[type] ? console[type](message) : console.log(message);
}

export const runtime = {
    device: null,
    pipelines: {},
    wgsl_libs: {}, // This will be populated by the loader
    log: logToConsole,
    compare: function(a, b) {
        if (a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) {
            if (a[i] !== b[i]) return false;
        }
        return true;
    }
};

export async function initWebGPU(runtime) {
    if (runtime.device) return true;
    logToConsole('Initializing WebGPU...', 'info');
    try {
        if (!navigator.gpu) {
            throw new Error("WebGPU not supported on this browser.");
        }
        const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
        if (!adapter) {
            throw new Error("No appropriate GPUAdapter found.");
        }
        
        runtime.device = await adapter.requestDevice({
            requiredLimits: {
                maxComputeWorkgroupStorageSize: adapter.limits.maxComputeWorkgroupStorageSize,
                maxStorageBuffersPerShaderStage: adapter.limits.maxStorageBuffersPerShaderStage
            }
        });

        // Load the entire WGSL standard library
        runtime.wgsl_libs = await load_wgsl_stdlib();
        
        logToConsole(`WebGPU device initialized. Max storage buffers per stage: ${runtime.device.limits.maxStorageBuffersPerStage}`, 'success');
        return true;
    } catch (e) {
        logToConsole(`Fatal Error Initializing WebGPU: ${e.message}`, 'error');
        return false;
    }
}

runtime.readback = async function(bufferToRead, outputType = Uint32Array) {
    const { device } = runtime;
    if (!device) {
        throw new Error("Device not initialized for readback.");
    }

    const commandEncoder = device.createCommandEncoder();
    const readbackBuffer = device.createBuffer({
        size: bufferToRead.size,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ
    });

    commandEncoder.copyBufferToBuffer(bufferToRead, 0, readbackBuffer, 0, bufferToRead.size);
    device.queue.submit([commandEncoder.finish()]);
    await device.queue.onSubmittedWorkDone();

    await readbackBuffer.mapAsync(GPUMapMode.READ);
    const resultData = readbackBuffer.getMappedRange().slice(0);
    readbackBuffer.unmap();
    readbackBuffer.destroy();

    return new outputType(resultData);
};
