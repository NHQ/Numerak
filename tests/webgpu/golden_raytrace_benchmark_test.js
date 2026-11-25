/**
 * WebGPU Benchmark: Pure-Integer Golden Numerology Raytracer (480p & 720p)
 *
 * Measures real uncapped GPU FPS, frame time (ms), and MRays/sec on WebGPU
 * for `GOLDEN_RAYTRACE_COMPUTE_WGSL` (zero f32 ops in raytracing/shading).
 *
 * Run via local WebGPU runner:
 *   base64 -i tests/webgpu/golden_raytrace_benchmark_test.js | curl -d @- -X POST http://localhost:8080/run
 */

import { GOLDEN_RAYTRACE_COMPUTE_WGSL } from '../../visualizer/react-apps/raytrace-viz/src/goldenRaytraceShader.js';

export async function runTest(device) {
  const ONE = 2584; // F_18 = 2584
  const module = device.createShaderModule({ code: GOLDEN_RAYTRACE_COMPUTE_WGSL });
  const pipeline = device.createComputePipeline({
    layout: 'auto',
    compute: { module, entryPoint: 'main' },
  });

  const configs = [
    { name: '480p (640x480)', width: 640, height: 480, frames: 200 },
    { name: '720p (1280x720)', width: 1280, height: 720, frames: 200 },
  ];

  const results = [];
  for (const cfg of configs) {
    const fbBuf = device.createBuffer({
      size: cfg.width * cfg.height * 4,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
    });
    const uniformBuf = device.createBuffer({
      size: 112,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    const data = new Int32Array(28);
    const u32 = new Uint32Array(data.buffer);
    const camDist = 6.4;
    const tZoom = (camDist - 2.1) / (8.5 - 2.1);
    const pitch = 0.08 + 0.92 * tZoom * tZoom;
    u32[0] = cfg.width;
    u32[1] = cfg.height;
    data[2] = Math.round(Math.sin(0.35) * Math.cos(pitch) * camDist * ONE);
    data[3] = Math.round(Math.sin(pitch) * camDist * ONE);
    data[4] = Math.round(Math.cos(0.35) * Math.cos(pitch) * camDist * ONE);
    data[5] = Math.round(Math.cos(0.35) * ONE);
    data[6] = Math.round(Math.sin(0.35) * ONE);
    data[7] = Math.round(Math.cos(pitch) * ONE);
    data[8] = Math.round(-Math.sin(pitch) * ONE);
    data[9] = Math.round(3.1 * ONE);
    data[10] = Math.round(2.4 * ONE);
    data[11] = 0;
    data[12] = Math.round(2.35 * ONE);
    data[13] = Math.round(0.15 * ONE);
    data[14] = 0;
    u32[15] = 0; // Golden shaded
    u32[16] = 8; // F_6 specular power
    u32[17] = 1; // 1-bounce reflection enabled
    u32[18] = 252; // full multiples-of-7 gLog band resolution (phi^(1/252))
    u32[19] = 0; // 1x1 default (toggleable 2x2 SSAA)
    data[20] = 0; // time_ticks
    u32[21] = 0; // enable_waves
    u32[22] = 0; // enable_fire
    u32[23] = 0; // enable_fog
    data[24] = 256; // wave_mag = 1.0x
    device.queue.writeBuffer(uniformBuf, 0, data);

    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: uniformBuf } },
        { binding: 1, resource: { buffer: fbBuf } },
      ],
    });

    const wgX = Math.ceil(cfg.width / 8);
    const wgY = Math.ceil(cfg.height / 8);

    // Warmup
    const warm = device.createCommandEncoder();
    const wp = warm.beginComputePass();
    wp.setPipeline(pipeline);
    wp.setBindGroup(0, bindGroup);
    wp.dispatchWorkgroups(wgX, wgY);
    wp.end();
    device.queue.submit([warm.finish()]);
    await device.queue.onSubmittedWorkDone();

    // Benchmark
    const t0 = performance.now();
    const enc = device.createCommandEncoder();
    for (let f = 0; f < cfg.frames; f++) {
      const pass = enc.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(wgX, wgY);
      pass.end();
    }
    device.queue.submit([enc.finish()]);
    await device.queue.onSubmittedWorkDone();
    const elapsedMs = performance.now() - t0;

    const fps = (cfg.frames * 1000) / elapsedMs;
    const msPerFrame = elapsedMs / cfg.frames;
    const mraysPerSec = (cfg.width * cfg.height * 3 * fps) / 1e6;

    // Spot-check center pixel is non-zero (primary Golden sphere hit)
    const readBuf = device.createBuffer({
      size: 4,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    const copyEnc = device.createCommandEncoder();
    const centerOff = (Math.floor(cfg.height / 2) * cfg.width + Math.floor(cfg.width / 2)) * 4;
    copyEnc.copyBufferToBuffer(fbBuf, centerOff, readBuf, 0, 4);
    device.queue.submit([copyEnc.finish()]);
    await readBuf.mapAsync(GPUMapMode.READ);
    const centerPixel = new Uint32Array(readBuf.getMappedRange())[0];
    readBuf.unmap();

    fbBuf.destroy();
    uniformBuf.destroy();
    readBuf.destroy();

    const r = centerPixel & 255;
    const g = (centerPixel >> 8) & 255;
    const b = (centerPixel >> 16) & 255;
    results.push(`${cfg.name}: ${fps.toFixed(1)} FPS (${msPerFrame.toFixed(2)} ms/frame, ${mraysPerSec.toFixed(1)} MRays/s) | centerRGB=(${r},${g},${b})`);
  }

  return results.join('\n');
}
