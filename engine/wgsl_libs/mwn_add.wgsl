// Numerak Standard Library - Multi-Word Number Addition (Corrected)
// Adds two MWNs with manual carry propagation using only u32 arithmetic.
// Assumes the GraphCompiler provides:
// const LIMB_COUNT: u32 = ...;
// struct MWN { limbs: array<u32, LIMB_COUNT> }

fn mwn_add(a_ptr: u32, b_ptr: u32, out_ptr: u32) {
    var carry: u32 = 0u;

    for (var i: u32 = 0u; i < LIMB_COUNT; i = i + 1u) {
        let val_a = HEAP[a_ptr + i];
        let val_b = HEAP[b_ptr + i];

        let sum1 = val_a + val_b;
        let carry1 = select(0u, 1u, sum1 < val_a);

        let sum2 = sum1 + carry;
        let carry2 = select(0u, 1u, sum2 < sum1);
        
        HEAP[out_ptr + i] = sum2;
        carry = carry1 + carry2; 
    }
}