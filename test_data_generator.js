// Numerak Test Data Generator
// Generates diverse batches of word lists for rigorous engine testing.

import { MultiWordNumber } from './multi_word_number.js';

export class TestDataGenerator {
    constructor() {
        this.MAX_WORDS = 3072;
        this.MAX_U32 = 0xFFFFFFFF;
    }

    createMultiWordBatch(num_mwns_per_job, num_limbs_per_mwn, batchSize) {
        const batch = [];
        const reference_mwns = []; // Keep track of the MWNs for verification

        for (let i = 0; i < batchSize; i++) {
            const job_word_list = [];
            const job_mwns = [];
            for (let j = 0; j < num_mwns_per_job; j++) {
                const limbs = [];
                for (let k = 0; k < num_limbs_per_mwn; k++) {
                    limbs.push(Math.floor(Math.random() * this.MAX_U32));
                }
                const mwn = new MultiWordNumber(limbs, num_limbs_per_mwn);
                job_word_list.push(...mwn.limbs);
                job_mwns.push(mwn);
            }
            batch.push(job_word_list);
            reference_mwns.push(job_mwns);
        }
        return { batch, reference_mwns, limbs_per_mwn: num_limbs_per_mwn };
    }
    
    // ... (rest of the class is the same)
    // A batch where each list sums to a number with a specific bit length.
    createBitSweepBatch(startBit, endBit) {
        if (startBit > endBit) {
            // This prevents the creation of an empty batch which causes GPU errors.
            throw new Error(`Invalid arguments for createBitSweepBatch: startBit (${startBit}) cannot be greater than endBit (${endBit}).`);
        }
        const batch = [];
        for (let bit = startBit; bit <= endBit; bit++) {
            // Create a number that is 2^bit + some random lower bits
            // Use `>>> 0` to ensure the result is treated as an unsigned 32-bit integer, preventing negatives.
            const high_word = (1 << (bit % 32)) >>> 0; 
            const wordList = [high_word];
            // Add some random smaller words for noise
            for (let i = 0; i < 10; i++) {
                wordList.push(Math.floor(Math.random() * (high_word / 2)) >>> 0);
            }
            batch.push(wordList);
        }
        return batch;
    }

    // A batch of random word lists.
    createRandomBatch(wordListLength, batchSize) {
        const batch = [];
        for (let i = 0; i < batchSize; i++) {
            const wordList = [];
            for (let j = 0; j < wordListLength; j++) {
                wordList.push(Math.floor(Math.random() * this.MAX_U32));
            }
            batch.push(wordList);
        }
        return batch;
    }

    // Dense: uses almost all available words.
    createDenseBatch(batchSize) {
        return this.createRandomBatch(this.MAX_WORDS - 100, batchSize); // Leave some room
    }

    // Sparse: uses very few words.
    createSparseBatch(batchSize) {
        return this.createRandomBatch(10, batchSize);
    }
    
    // Uniform: all word lists in the batch are identical.
    createUniformBatch(wordList, batchSize) {
        const batch = [];
        for (let i = 0; i < batchSize; i++) {
            batch.push([...wordList]);
        }
        return batch;
    }

    // Interpreting "G Numeral" as a mixed-proportion batch.
    // e.g., 90% sparse lists, 10% dense lists.
    createMixedProportionBatch(generatorA, argsA, generatorB, argsB, proportionA, batchSize) {
        const batch = [];
        for (let i = 0; i < batchSize; i++) {
            if (Math.random() < proportionA) {
                batch.push(this[generatorA](...argsA, 1)[0]);
            } else {
                batch.push(this[generatorB](...argsB, 1)[0]);
            }
        }
        return batch;
    }
}
