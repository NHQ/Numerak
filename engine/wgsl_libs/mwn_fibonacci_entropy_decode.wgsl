// Numerak WGSL Library - Parallel Universal Fibonacci `11`-Sync Entropy Decoder
// Decodes LSB-first packed u32 bitstreams into MWN HEAP slots across workgroup threads.

fn mwn_fib_u32_at(idx: u32) -> u32 {
    if (idx == 0u) { return 0u; }
    if (idx <= 2u) { return 1u; }
    var a: u32 = 1u;
    var b: u32 = 1u;
    var i: u32 = 3u;
    loop {
        if (i > idx) { break; }
        let c = a + b;
        a = b;
        b = c;
        i = i + 1u;
    }
    return b;
}

fn mwn_fibonacci_read_bit(stream_ptr: u32, bit_pos: u32) -> u32 {
    let word_idx = bit_pos >> 5u;
    let bit_idx = bit_pos & 31u;
    return (HEAP[stream_ptr + word_idx] >> bit_idx) & 1u;
}

fn mwn_fibonacci_decode_at(stream_ptr: u32, start_bit: u32, max_bits: u32) -> vec2<u32> {
    var acc: u32 = 0u;
    var prev_bit: u32 = 0u;
    var fib_a: u32 = 1u; // F_2 = 1
    var fib_b: u32 = 2u; // F_3 = 2
    var b: u32 = start_bit;

    loop {
        if (b >= max_bits) { break; }
        let bit = mwn_fibonacci_read_bit(stream_ptr, b);
        if (bit == 1u && prev_bit == 1u) {
            return vec2<u32>(acc - 1u, b + 1u);
        }
        if (bit == 1u) {
            acc = acc + fib_a;
        }
        let next_fib = fib_a + fib_b;
        fib_a = fib_b;
        fib_b = next_fib;
        prev_bit = bit;
        b = b + 1u;
    }
    return vec2<u32>(0u, max_bits);
}

fn mwn_fibonacci_entropy_decode_lane(
    stream_ptr: u32,
    offsets_ptr: u32,
    out_ptr: u32,
    lane_idx: u32,
    symbol_count: u32,
    max_bits: u32
) {
    if (lane_idx >= symbol_count) { return; }
    let start_bit = HEAP[offsets_ptr + lane_idx];
    let decoded = mwn_fibonacci_decode_at(stream_ptr, start_bit, max_bits);
    HEAP[out_ptr + lane_idx] = decoded.x;
}
    
