// Numerak/engine/wgsl_libs/csa.wgsl
// A standard library function for a single carry-save adder pass.
fn csa_add(a: u32, b: u32) -> vec2<u32> { 
    return vec2<u32>(a ^ b, a & b); 
}
