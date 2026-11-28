import { Process } from './Process.js';
import { decodeFibonacciLanesParallel } from '../../codec/GoldenFibonacciEntropy.js';

/**
 * GoldenFibonacciEntropyDecodeProcess
 *
 * Intra-op parallel NumerakEngineV2 process backed by `mwn_fibonacci_entropy_decode.wgsl`.
 * Dispatches all 256 workgroup threads across `symbol_count` `11`-delimited Fibonacci codewords.
 */
export class GoldenFibonacciEntropyDecodeProcess extends Process {
  constructor() {
    super('golden_fibonacci_entropy_decode');
    this.is_intra_op_parallel = true;
  }

  getResources(options = {}) {
    const limbCount = Math.max(1, options.limbCount || 8);
    const symbolCount = Math.max(1, options.symbol_count || options.symbolCount || limbCount);
    const streamWords = Math.max(1, options.stream_words || options.streamWords || limbCount);
    const streamSlots = Math.max(1, Math.ceil(streamWords / limbCount));
    const symbolSlots = Math.max(1, Math.ceil(symbolCount / limbCount));

    return {
      libs: ['mwn_fibonacci_entropy_decode.wgsl'],
      bindings: [
        { name: 'packed_stream', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: streamSlots },
        { name: 'bit_offsets', type: 'storage', access: 'read', dataType: 'array<u32>', role: 'input', size: symbolSlots },
        { name: 'decoded_out', type: 'storage', access: 'read_write', dataType: 'array<u32>', role: 'output', size: symbolSlots }
      ],
      uniforms: [
        { name: 'symbol_count', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' },
        { name: 'max_bits', type: 'uniform', access: 'read', dataType: 'u32', role: 'uniform' }
      ]
    };
  }

  getExecutionWGSL(resource_map) {
    const packed_stream = resource_map.get('packed_stream');
    const bit_offsets = resource_map.get('bit_offsets');
    const decoded_out = resource_map.get('decoded_out');
    const symbol_count = resource_map.get('symbol_count');
    const max_bits = resource_map.get('max_bits');

    return `
    let sym_count: u32 = ${symbol_count};
    let total_bits: u32 = ${max_bits};
    let stream_base: u32 = ${packed_stream};
    let offsets_base: u32 = ${bit_offsets};
    let out_base: u32 = ${decoded_out};

    var lane: u32 = thread_idx;
    loop {
        if (lane >= sym_count) { break; }
        mwn_fibonacci_entropy_decode_lane(stream_base, offsets_base, out_base, lane, sym_count, total_bits);
        lane = lane + 256u;
    }
    workgroupBarrier();
`;
  }

  /**
   * Executes bit-exact decoding through NumerakEngineV2 if a live WebGPU device is provided,
   * or falls back cleanly to the identical lane-parallel reference over Uint32Array HEAP buffers.
   */
  static async execute(packedWords, bitOffsets, symbolCount, maxBits, { engine = null, signed = false } = {}) {
    if (engine && engine.device) {
      const limbCount = engine.compiler.options.limbCount || 8;
      const streamSlots = Math.max(1, Math.ceil(packedWords.length / limbCount));
      const symbolSlots = Math.max(1, Math.ceil(symbolCount / limbCount));
      const paddedStream = new Uint32Array(streamSlots * limbCount);
      paddedStream.set(packedWords);
      const paddedOffsets = new Uint32Array(symbolSlots * limbCount);
      paddedOffsets.set(bitOffsets.subarray(0, symbolCount));

      const nodes = [
        {
          id: 'fib_dec',
          process: new GoldenFibonacciEntropyDecodeProcess(),
          inputs: ['in_stream', 'in_offsets'],
          outputs: 'out_syms',
          params: {
            symbol_count: symbolCount,
            max_bits: maxBits,
            stream_words: paddedStream.length
          }
        }
      ];
      const rawU32 = await new Promise((resolve, reject) => {
        const jid = engine.exec(nodes, { in_stream: paddedStream, in_offsets: paddedOffsets }, 'out_syms', 1, true);
        engine.on(jid, (err, res) => {
          if (err) return reject(err);
          if (Array.isArray(res)) return resolve(res[0].results);
          const idx = res.map.get('out_syms').heap_index;
          resolve(res.heap.slice(idx * limbCount, (idx + symbolSlots) * limbCount));
        });
      });
      const out = new Int32Array(symbolCount);
      for (let i = 0; i < symbolCount; i++) {
        const u = rawU32[i] >>> 0;
        out[i] = signed ? ((u & 1) === 0 ? (u >>> 1) : -((u + 1) >>> 1)) : u;
      }
      return { decoded: out, backend: 'webgpu' };
    }
    return {
      decoded: decodeFibonacciLanesParallel(packedWords, bitOffsets, symbolCount, { signed, bitLength: maxBits }),
      backend: 'cpu'
    };
  }
}
    
