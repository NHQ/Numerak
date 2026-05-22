// square_test.js
// Implements and tests the 'parallel square shift' algorithm from touche.md.

const { log, MultiWordNumber } = runtime;

log('Running Square Test (JavaScript implementation)...', 'info');

const test = async () => {
    const n_val = 65537n; // A number with sparse bits: 2^16 + 1
    const n = new MultiWordNumber(n_val);

    log(`Testing with n = ${n_val}`);

    // 1. Calculate p = floor(log2(n))
    const p = n.toBigInt().toString(2).length - 1;
    log(`p = floor(log2(n)) = ${p}`);

    // 2. Build the list of terms to add, as per the algorithm
    const terms_to_add = [];
    // The first term is always n << p
    terms_to_add.push(n.shiftLeft(BigInt(p)));

    // Add the other terms based on the set bits of n
    for (let i = 0; i < p; i++) {
        // Check if bit i is set in n
        if ((n_val >> BigInt(i)) & 1n) {
            terms_to_add.push(n.shiftLeft(BigInt(i)));
        }
    }

    log(`${terms_to_add.length} terms will be summed.`);

    // 3. Sum all the terms together
    let result = new MultiWordNumber(0n);
    for (const term of terms_to_add) {
        result = result.add(term);
    }
    result.normalize();

    // 4. Calculate the expected result using standard multiplication for verification
    const expected = n.mul(n);
    expected.normalize();

    log(`Final Result:    ${result.toString()}`, 'info');
    log(`Expected Result: ${expected.toString()}`, 'info');

    const success = result.compareTo(expected) === 0;
    log(`Result: ${success ? 'PASS' : 'FAIL'}`, success ? 'success' : 'error');
};

test();
