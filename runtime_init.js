// Numerak/runtime_init.js

const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
const consoleContainer = isBrowser ? document.getElementById('console') : null;

function logToConsole(message, type = 'log') {
    if (consoleContainer && isBrowser) {
        const el = document.createElement('div');
        el.className = `log-${type}`;
        el.textContent = `> ${message}`;
        consoleContainer.appendChild(el);
    }
    if (type === 'error') {
        console.error(message);
    } else if (type === 'warn') {
        console.warn(message);
    } else if (!isBrowser && process.env.NUMERAK_VERBOSE) {
        console.log(message);
    } else if (isBrowser) {
        console[type] ? console[type](message) : console.log(message);
    }
}

export const runtime = {
    device: null,
    pipelines: {},
    wgsl_libs: {}, // This will be populated by the loader
    engineCache: {},
    platform: isBrowser ? 'browser' : 'node',
    log: logToConsole,
    compare: function(a, b) {
        if (a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) {
            if (a[i] !== b[i]) return false;
        }
        return true;
    }
};

let initPromise = null;

export async function initWebGPU(targetRuntime = runtime, options = {}) {
    if (targetRuntime.device && Object.keys(targetRuntime.wgsl_libs || {}).length > 0) {
        return true;
    }
    if (targetRuntime === runtime && initPromise) {
        return initPromise;
    }

    const doInit = async () => {
        logToConsole('Initializing WebGPU...', 'info');
        try {
            const platform = options.platform || (isBrowser ? 'browser' : 'node');
            targetRuntime.platform = platform;

            let gpuProvider = null;
            if (platform === 'browser' || (typeof navigator !== 'undefined' && navigator.gpu && platform !== 'node')) {
                if (typeof navigator === 'undefined' || !navigator.gpu) {
                    throw new Error("WebGPU not supported on this browser.");
                }
                gpuProvider = navigator.gpu;
            } else {
                const webgpuModule = await import('webgpu');
                if (webgpuModule.globals) {
                    Object.assign(globalThis, webgpuModule.globals);
                }
                gpuProvider = webgpuModule.create([]);
            }

            targetRuntime.gpuProvider = gpuProvider;
            const adapter = await gpuProvider.requestAdapter({ powerPreference: "high-performance" });
            if (!adapter) {
                throw new Error("No appropriate GPUAdapter found.");
            }
            targetRuntime.adapter = adapter;
            
            const requiredLimits = {};
            if (adapter.limits) {
                if (adapter.limits.maxComputeWorkgroupStorageSize) {
                    requiredLimits.maxComputeWorkgroupStorageSize = adapter.limits.maxComputeWorkgroupStorageSize;
                }
                if (adapter.limits.maxStorageBuffersPerShaderStage) {
                    requiredLimits.maxStorageBuffersPerShaderStage = adapter.limits.maxStorageBuffersPerShaderStage;
                }
                const SAFE_2GB = 2147483648; // 2 GiB ceiling (safe for 32-bit offsets and browser/Dawn limits)
                if (adapter.limits.maxBufferSize) {
                    requiredLimits.maxBufferSize = Math.min(adapter.limits.maxBufferSize, SAFE_2GB);
                }
                if (adapter.limits.maxStorageBufferBindingSize) {
                    const maxBuf = requiredLimits.maxBufferSize || adapter.limits.maxBufferSize || SAFE_2GB;
                    // Align down to 4 bytes and keep <= maxBufferSize
                    const wantStorage = Math.min(adapter.limits.maxStorageBufferBindingSize, maxBuf, SAFE_2GB);
                    requiredLimits.maxStorageBufferBindingSize = Math.floor(wantStorage / 4) * 4;
                }
            }

            targetRuntime.device = await adapter.requestDevice({ requiredLimits });

            // Ensure readback helper is attached to any custom runtime object
            if (typeof targetRuntime.readback !== 'function') {
                targetRuntime.readback = runtime.readback.bind(targetRuntime);
            }
            if (typeof targetRuntime.log !== 'function') {
                targetRuntime.log = logToConsole;
            }

            // Load the entire WGSL standard library
            const { load_wgsl_stdlib } = await import('./engine/wgsl_stdlib.js');
            targetRuntime.wgsl_libs = await load_wgsl_stdlib();
            
            logToConsole(`WebGPU device initialized (${platform}).`, 'success');
            return true;
        } catch (e) {
            logToConsole(`Fatal Error Initializing WebGPU: ${e.message}`, 'error');
            initPromise = null;
            return false;
        }
    };

    if (targetRuntime === runtime) {
        initPromise = doInit();
        return initPromise;
    }
    return doInit();
}

export function createJsRuntime(overrides = {}) {
    return {
        device: null,
        mode: 'js',
        pipelines: {},
        wgsl_libs: {},
        engineCache: {},
        platform: isBrowser ? 'browser' : 'node',
        log: logToConsole,
        compare: runtime.compare,
        ...overrides
    };
}

export async function getOrInitRuntime(customRuntime = null, options = {}) {
    if (options && options.mode === 'js') {
        if (customRuntime && customRuntime.mode === 'js') return customRuntime;
        return createJsRuntime();
    }
    if (customRuntime && customRuntime.mode === 'js') {
        if (!customRuntime.engineCache) customRuntime.engineCache = {};
        if (typeof customRuntime.log !== 'function') customRuntime.log = logToConsole;
        return customRuntime;
    }
    const target = customRuntime || runtime;
    if (!target.device || !target.wgsl_libs || Object.keys(target.wgsl_libs).length === 0) {
        const ok = await initWebGPU(target, options);
        if (!ok) {
            if (options && options.allowCpuFallback) {
                target.mode = 'js';
                target.device = null;
                if (!target.engineCache) target.engineCache = {};
                return target;
            }
            throw new Error("Failed to initialize WebGPU runtime.");
        }
    }
    return target;
}

runtime.readback = async function(bufferToRead, outputType = Uint32Array) {
    const { device } = this || runtime;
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
    if (typeof device.queue.onSubmittedWorkDone === 'function') {
        await device.queue.onSubmittedWorkDone();
    }

    await readbackBuffer.mapAsync(GPUMapMode.READ);
    const resultData = readbackBuffer.getMappedRange().slice(0);
    readbackBuffer.unmap();
    readbackBuffer.destroy();

    return new outputType(resultData);
};

