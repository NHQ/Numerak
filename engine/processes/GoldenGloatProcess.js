import { Process } from './Process.js';
import {
  createGloatConfig,
  gloatRecip,
  gloatNeg,
  gloatCmp,
  gloatMul,
  gloatDiv,
  gloatSqrt,
  gloatRsqrt,
  gloatAdd,
  gloatSub,
  gloatGLog,
  gloatGExp,
  gloatELog,
  gloatEExp,
  gloatHLog,
  gloatHExp,
  gloatFLog,
  gloatFExp,
  ugloatSwarRecipU32,
  ugloatAdd,
  projectLowBitsAndPrimes
} from '../../codec/GoldenGloat.js';
import {
  softFP16RecipU32,
  softFP16MulU32,
  softFP16RsqrtU32,
  softFP16AddU32
} from '../../codec/SoftIEEEFloat.js';

export const GLOAT_GPU_OPCODES = Object.freeze({
  RECIP: 0,
  NEG: 1,
  CMP: 2,
  MUL: 3,
  DIV: 4,
  SQRT: 5,
  RSQRT: 6,
  ADD: 7,
  VIEW2_PRIMES: 8,
  UGLOAT_SWAR_RECIP: 9,
  SOFTFP16_RECIP: 10,
  SOFTFP16_MUL: 11,
  SOFTFP16_RSQRT: 12,
  SOFTFP16_ADD: 13,
  SUB: 14,
  GLOG: 15,
  GEXP: 16,
  ELOG: 17,
  UGLOAT_ADD: 18,
  EEXP: 19,
  HLOG: 20,
  HEXP: 21,
  FLOG: 22,
  FEXP: 23
});

const MODE_CODE_MAP = Object.freeze({
  regular: 0,
  super_octave: 1,
  uniform_glog: 2,
  recursive: 3
});

export function packGloatGpuConfig(widthOrCfg = 16) {
  const cfg = typeof widthOrCfg === 'object' ? widthOrCfg : createGloatConfig(widthOrCfg);
  const modeCode = MODE_CODE_MAP[cfg.mode] ?? 0;
  return ((cfg.width & 0xff) | ((cfg.pBits & 0xff) << 8) | ((modeCode & 0xff) << 16)) >>> 0;
}

/**
 * GoldenGloatProcess
 *
 * Intra-op parallel NumerakEngineV2 process backed by `mwn_gloat.wgsl`.
 * Dispatches all 256 workgroup threads across `elem_count` Gloat words in pure u32/i32 WGSL.
 * Total instruction slots = 1 (opcode) + 1 (output) + 2 (inputs) + 3 (uniforms) = 7 <= INSTRUCTION_STRIDE (8).
 */
export class GoldenGloatProcess extends Process {
  constructor() {
    super('mwn_golden_gloat');
    this.is_intra_op_parallel = true;
  }

  getResources(options = {}) {
    const limbCount = Math.max(1, options.limbCount || 8);
    const elemCount = Math.max(1, options.elem_count || options.elemCount || limbCount);
    const slots = Math.max(1, Math.ceil(elemCount / limbCount));

    return {
      libs: ['mwn_gloat.wgsl'],
      bindings: [
        { name: 'in_a', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: slots },
        { name: 'in_b', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: slots },
        { name: 'out_res', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: slots }
      ],
      uniforms: [
        { name: 'elem_count', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
        { name: 'op_code', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
        { name: 'packed_cfg', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
      ]
    };
  }

  getExecutionWGSL(resource_map) {
    const in_a = resource_map.get('in_a');
    const in_b = resource_map.get('in_b');
    const out_res = resource_map.get('out_res');
    const elem_count = resource_map.get('elem_count');
    const op_code = resource_map.get('op_code');
    const packed_cfg = resource_map.get('packed_cfg');

    return `
    let g_count: u32 = ${elem_count};
    let g_op: u32 = ${op_code};
    let g_cfg: u32 = ${packed_cfg};
    var g_lane: u32 = thread_idx;
    loop {
        if (g_lane >= g_count) { break; }
        mwn_gloat_dispatch_lane(${in_a}, ${in_b}, ${out_res}, g_lane, g_count, g_op, g_cfg);
        g_lane = g_lane + 256u;
    }
    workgroupBarrier();
`;
  }

  /**
   * Executes batch Gloat ALU / View-2 / SoftFP16 operations on NumerakEngineV2 WebGPU if `engine` is live,
   * or falls back cleanly to identical pure-integer CPU execution.
   */
  static async execute(inA, inB = null, { op = 'MUL', config = 16, engine = null } = {}) {
    const cfg = typeof config === 'object' ? config : createGloatConfig(config);
    const opCode = typeof op === 'number' ? op : (GLOAT_GPU_OPCODES[String(op).toUpperCase()] ?? GLOAT_GPU_OPCODES.MUL);
    const packedCfg = packGloatGpuConfig(cfg);
    const count = inA.length;
    const arrB = inB || new Uint32Array(count);

    if (engine && engine.device) {
      const limbCount = engine.compiler.options.limbCount || 8;
      const slots = Math.max(1, Math.ceil(count / limbCount));
      const padA = new Uint32Array(slots * limbCount);
      const padB = new Uint32Array(slots * limbCount);
      padA.set(inA);
      padB.set(arrB.subarray(0, count));

      const nodes = [
        {
          id: 'gloat_op',
          process: new GoldenGloatProcess(),
          inputs: ['buf_a', 'buf_b'],
          outputs: 'buf_out',
          params: {
            elem_count: count,
            op_code: opCode,
            packed_cfg: packedCfg
          }
        }
      ];

      const rawU32 = await new Promise((resolve, reject) => {
        const jid = engine.exec(nodes, { buf_a: padA, buf_b: padB }, 'buf_out', 1, true);
        engine.on(jid, (err, res) => {
          if (err) return reject(err);
          if (Array.isArray(res)) return resolve(res[0].results);
          const idx = res.map.get('buf_out').heap_index;
          resolve(res.heap.slice(idx * limbCount, (idx + slots) * limbCount));
        });
      });
      return { output: rawU32.subarray(0, count), backend: 'webgpu' };
    }

    const out = new Uint32Array(count);
    for (let i = 0; i < count; i++) {
      const a = inA[i] >>> 0;
      const b = arrB[i] >>> 0;
      switch (opCode) {
        case GLOAT_GPU_OPCODES.RECIP: out[i] = gloatRecip(a, cfg); break;
        case GLOAT_GPU_OPCODES.NEG: out[i] = gloatNeg(a, cfg); break;
        case GLOAT_GPU_OPCODES.CMP: {
          const c = gloatCmp(a, b, cfg);
          out[i] = Number.isNaN(c) ? 3 : (c < 0 ? 0 : c === 0 ? 1 : 2);
          break;
        }
        case GLOAT_GPU_OPCODES.MUL: out[i] = gloatMul(a, b, cfg); break;
        case GLOAT_GPU_OPCODES.DIV: out[i] = gloatDiv(a, b, cfg); break;
        case GLOAT_GPU_OPCODES.SQRT: out[i] = gloatSqrt(a, cfg); break;
        case GLOAT_GPU_OPCODES.RSQRT: out[i] = gloatRsqrt(a, cfg); break;
        case GLOAT_GPU_OPCODES.ADD: out[i] = gloatAdd(a, b, cfg); break;
        case GLOAT_GPU_OPCODES.SUB: out[i] = gloatSub(a, b, cfg); break;
        case GLOAT_GPU_OPCODES.GLOG: out[i] = gloatGLog(a, cfg); break;
        case GLOAT_GPU_OPCODES.GEXP: out[i] = gloatGExp(a, cfg); break;
        case GLOAT_GPU_OPCODES.ELOG: out[i] = gloatELog(a, cfg); break;
        case GLOAT_GPU_OPCODES.EEXP: out[i] = gloatEExp(a, cfg); break;
        case GLOAT_GPU_OPCODES.HLOG: out[i] = gloatHLog(a, cfg); break;
        case GLOAT_GPU_OPCODES.HEXP: out[i] = gloatHExp(a, cfg); break;
        case GLOAT_GPU_OPCODES.FLOG: out[i] = gloatFLog(a, cfg); break;
        case GLOAT_GPU_OPCODES.FEXP: out[i] = gloatFExp(a, cfg); break;
        case GLOAT_GPU_OPCODES.UGLOAT_SWAR_RECIP: out[i] = ugloatSwarRecipU32(a); break;
        case GLOAT_GPU_OPCODES.UGLOAT_ADD: out[i] = ugloatAdd(a, b, cfg); break;
        case GLOAT_GPU_OPCODES.VIEW2_PRIMES: {
          const p = projectLowBitsAndPrimes(a).primeResidues;
          out[i] = ((p[89] & 0xff) | ((p[233] & 0xff) << 8) | ((p[1597] & 0xfff) << 16)) >>> 0;
          break;
        }
        case GLOAT_GPU_OPCODES.SOFTFP16_RECIP: out[i] = softFP16RecipU32(a); break;
        case GLOAT_GPU_OPCODES.SOFTFP16_MUL: out[i] = softFP16MulU32(a, b); break;
        case GLOAT_GPU_OPCODES.SOFTFP16_RSQRT: out[i] = softFP16RsqrtU32(a); break;
        case GLOAT_GPU_OPCODES.SOFTFP16_ADD: out[i] = softFP16AddU32(a, b); break;
        default: out[i] = a;
      }
    }
    return { output: out, backend: 'cpu' };
  }

  /**
   * Standalone zero-VM-overhead WebGPU compute pipeline benchmark helper.
   * Compiles `mwn_gloat.wgsl` directly into a dedicated `@compute @workgroup_size(256)` shader
   * and dispatches `repeats` inner iterations per thread over `N` elements to measure pure GPU ALU speed.
   */
  static async benchmarkRawWebGPU(runtime, inA, inB, { op = 'RECIP', config = 16, innerRepeats = 64, dispatches = 5 } = {}) {
    const device = runtime && runtime.device;
    if (!device) throw new Error('benchmarkRawWebGPU requires an initialized WebGPU runtime.device');
    const wgslLibRaw = runtime.wgsl_libs && runtime.wgsl_libs['mwn_gloat.wgsl'];
    if (!wgslLibRaw) throw new Error('mwn_gloat.wgsl not loaded in runtime.wgsl_libs');

    // Strip the NumerakEngineV2 `HEAP`-specific tail function so standalone buffers compile cleanly
    const libBody = wgslLibRaw.split('// Unified NumerakEngineV2 HEAP lane dispatcher')[0];
    const cfg = typeof config === 'object' ? config : createGloatConfig(config);
    const opCode = typeof op === 'number' ? op : (GLOAT_GPU_OPCODES[String(op).toUpperCase()] ?? GLOAT_GPU_OPCODES.RECIP);
    const modeCode = MODE_CODE_MAP[cfg.mode] ?? 0;

    let bodyExpr = 'acc = mwn_gloat_recip(acc ^ b_val, ' + cfg.width + 'u);';
    if (opCode === GLOAT_GPU_OPCODES.MUL) {
      bodyExpr = `acc = mwn_gloat_mul(acc, b_val, ${cfg.width}u, ${cfg.pBits}u, ${modeCode}u);`;
    } else if (opCode === GLOAT_GPU_OPCODES.RSQRT) {
      bodyExpr = `acc = mwn_gloat_rsqrt((acc & ${cfg.quarter - 1}u) + ${cfg.quarter >> 1}u, ${cfg.width}u, ${cfg.pBits}u, ${modeCode}u);`;
    } else if (opCode === GLOAT_GPU_OPCODES.ADD) {
      bodyExpr = `acc = mwn_gloat_add(acc, b_val, ${cfg.width}u, ${cfg.pBits}u, ${modeCode}u);`;
    } else if (opCode === GLOAT_GPU_OPCODES.SUB) {
      bodyExpr = `acc = mwn_gloat_sub(acc, b_val, ${cfg.width}u, ${cfg.pBits}u, ${modeCode}u);`;
    } else if (opCode === GLOAT_GPU_OPCODES.GLOG) {
      bodyExpr = `acc = mwn_gloat_glog((acc & ${cfg.quarter - 1}u) + ${cfg.quarter >> 1}u, ${cfg.width}u, ${cfg.pBits}u, ${modeCode}u);`;
    } else if (opCode === GLOAT_GPU_OPCODES.ELOG) {
      bodyExpr = `acc = mwn_gloat_elog((acc & ${cfg.quarter - 1}u) + ${cfg.quarter >> 1}u, ${cfg.width}u, ${cfg.pBits}u, ${modeCode}u);`;
    } else if (opCode === GLOAT_GPU_OPCODES.HLOG) {
      bodyExpr = `acc = mwn_gloat_hlog((acc & ${cfg.quarter - 1}u) + ${cfg.quarter >> 1}u, ${cfg.width}u, ${cfg.pBits}u, ${modeCode}u);`;
    } else if (opCode === GLOAT_GPU_OPCODES.FLOG) {
      bodyExpr = `acc = mwn_gloat_flog((acc & ${cfg.quarter - 1}u) + ${cfg.quarter >> 1}u, ${cfg.width}u, ${cfg.pBits}u, ${modeCode}u);`;
    } else if (opCode === GLOAT_GPU_OPCODES.UGLOAT_SWAR_RECIP) {
      bodyExpr = 'acc = mwn_ugloat_swar_recip(acc ^ b_val);';
    } else if (opCode === GLOAT_GPU_OPCODES.UGLOAT_ADD) {
      bodyExpr = `acc = mwn_ugloat_add(acc, b_val, ${cfg.width}u, ${cfg.pBits}u);`;
    } else if (opCode === GLOAT_GPU_OPCODES.SOFTFP16_RECIP) {
      bodyExpr = 'acc = mwn_soft_fp16_recip(acc ^ (b_val & 3u));';
    } else if (opCode === GLOAT_GPU_OPCODES.SOFTFP16_MUL) {
      bodyExpr = 'acc = mwn_soft_fp16_mul(acc, b_val);';
    } else if (opCode === GLOAT_GPU_OPCODES.SOFTFP16_RSQRT) {
      bodyExpr = 'acc = mwn_soft_fp16_rsqrt((acc & 0x3fffu) | 0x2000u);';
    } else if (opCode === GLOAT_GPU_OPCODES.SOFTFP16_ADD) {
      bodyExpr = 'acc = mwn_soft_fp16_add(acc, b_val);';
    }

    const shaderCode = `${libBody}
@group(0) @binding(0) var<storage, read> buf_a: array<u32>;
@group(0) @binding(1) var<storage, read> buf_b: array<u32>;
@group(0) @binding(2) var<storage, read_write> buf_out: array<u32>;

@compute @workgroup_size(256)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let idx = gid.x;
    if (idx >= ${inA.length}u) { return; }
    var acc: u32 = buf_a[idx];
    let b_val: u32 = buf_b[idx];
    for (var rep: u32 = 0u; rep < ${innerRepeats}u; rep = rep + 1u) {
        ${bodyExpr}
    }
    buf_out[idx] = acc;
}
`;

    const module = device.createShaderModule({ code: shaderCode });
    const pipeline = device.createComputePipeline({
      layout: 'auto',
      compute: { module, entryPoint: 'main' }
    });

    const byteLen = inA.byteLength;
    const gpuA = device.createBuffer({ size: byteLen, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const gpuB = device.createBuffer({ size: byteLen, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    const gpuOut = device.createBuffer({ size: byteLen, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
    const gpuRead = device.createBuffer({ size: 64, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });

    device.queue.writeBuffer(gpuA, 0, inA);
    device.queue.writeBuffer(gpuB, 0, inB);

    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: gpuA } },
        { binding: 1, resource: { buffer: gpuB } },
        { binding: 2, resource: { buffer: gpuOut } }
      ]
    });

    const workgroups = Math.ceil(inA.length / 256);

    // Warmup
    {
      const enc = device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(workgroups);
      pass.end();
      enc.copyBufferToBuffer(gpuOut, 0, gpuRead, 0, 16);
      device.queue.submit([enc.finish()]);
      await gpuRead.mapAsync(GPUMapMode.READ);
      gpuRead.unmap();
    }

    // Timed dispatches
    const t0 = performance.now();
    for (let d = 0; d < dispatches; d++) {
      const enc = device.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(workgroups);
      pass.end();
      if (d === dispatches - 1) {
        enc.copyBufferToBuffer(gpuOut, 0, gpuRead, 0, 16);
      }
      device.queue.submit([enc.finish()]);
    }
    await gpuRead.mapAsync(GPUMapMode.READ);
    const sampleOut = new Uint32Array(gpuRead.getMappedRange().slice(0, 16));
    gpuRead.unmap();
    const elapsedMs = performance.now() - t0;

    gpuA.destroy();
    gpuB.destroy();
    gpuOut.destroy();
    gpuRead.destroy();

    const totalOps = inA.length * innerRepeats * dispatches;
    const gopsPerSec = (totalOps / (elapsedMs / 1000)) / 1e9;
    return { elapsedMs, totalOps, gopsPerSec, sampleOut };
  }
}
