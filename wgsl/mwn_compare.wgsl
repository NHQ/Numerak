
// mwn_compare.wgsl
// Compares two multi-word numbers, A and B.
// Writes -1 to the result if A < B, 0 if A == B, and 1 if A > B.
// This shader uses a single-threaded loop for simplicity and correctness.

@group(0) @binding(0) var<storage, read> a: array<u32>;
@group(0) @binding(1) var<storage, read> b: array<u32>;
// Output buffer of size 1, must be initialized to 0.
@group(0) @binding(2) var<storage, read_write> result: array<i32>; 

@compute @workgroup_size(1)
fn main() {
    let len_a = arrayLength(&a);
    let len_b = arrayLength(&b);
    let N = max(len_a, len_b);

    // FIX: Use a robust looping construct that avoids unsigned underflow.
    var i = N;
    loop {
        if (i == 0u) {
            break;
        }
        i = i - 1u; // Decrement at the start

        let val_a = select(0u, a[i], i < len_a);
        let val_b = select(0u, b[i], i < len_b);
        
        if (val_a > val_b) {
            result[0] = 1;
            return;
        }
        if (val_a < val_b) {
            result[0] = -1;
            return;
        }
    }

    result[0] = 0;
}
