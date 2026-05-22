import { Process } from './Process.js';

const WORD_SIZE = 4; // 4 * 32-bit words = 128-bit numbers

class MultiWordPipelinedReduceProcess extends Process {
    constructor() {
        super();
    }

    getShader() {
        return `
            struct MultiWordNumber {
                words: array<u32, ${WORD_SIZE}>
            };

            @group(0) @binding(0) var<storage, read_write> data_buffer: array<MultiWordNumber>;
            @group(0) @binding(1) var<storage, read> inbound_data: array<u32>;
            @group(0) @binding(2) var<storage, read_write> data_count: atomic<u32>;
            @group(0) @binding(3) var<uniform> control: Control;

            struct Control {
                mode: u32,
                num_words_to_process: u32,
                word_size: u32,
                max_data_count: u32
            };

            fn zero_mwn(mwn: ptr<function, MultiWordNumber>) {
                for (var i = 0u; i < ${WORD_SIZE}u; i = i + 1u) {
                    (*mwn).words[i] = 0u;
                }
            }

            fn is_zero_mwn(mwn: ptr<function, MultiWordNumber>) -> bool {
                for (var i = 0u; i < ${WORD_SIZE}u; i = i + 1u) {
                    if ((*mwn).words[i] != 0u) {
                        return false;
                    }
                }
                return true;
            }

            fn add_mwns(mwn1: ptr<function, MultiWordNumber>, mwn2: ptr<function, MultiWordNumber>) {
                var carry = 0u;
                for (var i = 0u; i < ${WORD_SIZE}u; i = i + 1u) {
                    let sum = u64((*mwn1).words[i]) + u64((*mwn2).words[i]) + u64(carry);
                    (*mwn1).words[i] = u32(sum & 0xFFFFFFFFu);
                    carry = u32(sum >> 32u);
                }
            }

            fn u32_to_mwn(word: u32, mwn: ptr<function, MultiWordNumber>) {
                zero_mwn(mwn);
                (*mwn).words[0] = word;
            }
        `;
    }

    getExecutionWGSL() {
        return `
            // Stage 1: Ingest new u32s into MultiWordNumbers
            if (control.mode == 0u && workgroup_id.x == 0u) {
                let num_new_words = min(control.num_words_to_process, arrayLength(&inbound_data));
                for (var i = 0u; i < num_new_words; i = i + 1u) {
                    let word = inbound_data[i];
                    if (word > 0u) {
                        let new_idx = atomicAdd(&data_count, 1u);
                        if (new_idx < control.max_data_count) {
                            var new_mwn: MultiWordNumber;
                            u32_to_mwn(word, &new_mwn);
                            data_buffer[new_idx] = new_mwn;
                        }
                    }
                }
            }
            workgroupBarrier();

            // Stage 2: Clean (Compact) MWN buffer
            if (control.mode == 1u && workgroup_id.x == 0u) {
                var write_index = 0u;
                let count = atomicLoad(&data_count);
                for (var read_index = 0u; read_index < count; read_index = read_index + 1u) {
                    var current_mwn = data_buffer[read_index];
                    if (!is_zero_mwn(&current_mwn)) {
                        data_buffer[write_index] = current_mwn;
                        write_index = write_index + 1u;
                    }
                }
                atomicStore(&data_count, write_index);
            }
            workgroupBarrier();

            // Stage 3: Add (Pairwise Reduction)
            if (control.mode == 1u) {
                let count = atomicLoad(&data_count);
                let num_pairs = count / 2u;
                let pair_index = workgroup_id.x;

                if (pair_index < num_pairs) {
                    let mwn1_index = pair_index * 2u;
                    let mwn2_index = mwn1_index + 1u;

                    var mwn1 = data_buffer[mwn1_index];
                    var mwn2 = data_buffer[mwn2_index];

                    add_mwns(&mwn1, &mwn2);

                    data_buffer[mwn1_index] = mwn1;

                    var zeroed_mwn: MultiWordNumber;
                    zero_mwn(&zeroed_mwn);
                    data_buffer[mwn2_index] = zeroed_mwn;
                }
            }
        `;
    }

    getResourceManifest() {
        return {
            storages: [
                { name: 'data_buffer', access: 'read_write' },
                { name: 'inbound_data', access: 'read' },
                { name: 'data_count', access: 'read_write', is_atomic: true }
            ],
            uniforms: [
                { name: 'control' }
            ]
        };
    }
}

export { MultiWordPipelinedReduceProcess };
