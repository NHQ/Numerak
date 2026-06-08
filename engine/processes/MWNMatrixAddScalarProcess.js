import { Process } from './Process.js';

export class MWNMatrixAddScalarProcess extends Process {
    constructor() {
        super('MWNMatrixAddScalarProcess');
        this.is_intra_op_parallel = true;
    }

    getResources(params) {
        const size = params.size || 1;
        return {
            bindings: [
                { name: 'input_matrix', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: size },
                { name: 'input_scalar', role: 'input', access: 'read', dataType: 'array<u32>', is_batched: true, size: 1 },
                { name: 'output_matrix', role: 'output', access: 'read_write', dataType: 'array<u32>', is_batched: true, size: size } 
            ],
            uniforms: [
                { name: 'matrix_size', dataType: 'u32' }
            ],
            libs: ['mwn_add.wgsl']
        };
    }

    getExecutionWGSL(resource_map) {
        return `
        {
            let baseMatrix = ${resource_map.get('input_matrix')};
            let baseScalar = ${resource_map.get('input_scalar')};
            let baseOut = ${resource_map.get('output_matrix')};
            let size = ${resource_map.get('matrix_size')};

            // Each thread in the workgroup handles a subset of the matrix elements
            var idx = thread_idx;
            while (idx < size) {
                let offset_Matrix = baseMatrix + (idx * LIMB_COUNT);
                let offset_Out = baseOut + (idx * LIMB_COUNT);

                mwn_add(offset_Matrix, baseScalar, offset_Out);

                idx = idx + 256u; // WORKGROUP_SIZE stride
            }
        }
`;
    }
}
