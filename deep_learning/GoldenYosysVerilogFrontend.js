/**
 * GoldenYosysVerilogFrontend.js — Pre-`techmap` Yosys `write_json` Ingestor, Topological AIG
 * `"models"` Evaluator/Lowerer, Native Formal Verilog-2005 / SystemVerilog-2012 -> Yosys-JSON
 * Emulator (`read_verilog -formal; hierarchy -top; proc; opt; write_json`), Hierarchical
 * Word-Level Tile Incidence Graph Extractor (`G_T = (V_T, E_T, w)` + Seam Cutwidth `cw(pi)`),
 * and Exact BigInt Word-Level Multi-Cycle RTL Simulator + `.vcd` Waveform Emitter.
 *
 * Strictly preserves word-level Yosys internal cells (`$add`, `$sub`, `$mul`, `$mux`, `$pmux`,
 * `$dff`, `$adff`, `$sdff`, `$assert`, `$assume`, `$cover`, etc.) with ZERO bit-blasting at ingest
 * and zero floating-point arithmetic in the hot simulation / bit-vector evaluation loops.
 */

export const YOSYS_FRONTEND_FORMAT = 'numerak-yosys-verilog-frontend-v1';
export const YOSYS_TILE_GRAPH_FORMAT = 'numerak-yosys-tile-graph-v1';
export const YOSYS_EMULATOR_CREATOR = 'Numerak Formal Verilog->Yosys-JSON Emulator 1.0 (pre-techmap)';

export const YOSYS_WORD_LEVEL_CELL_TYPES = Object.freeze(new Set([
    // Arithmetic & relational
    '$add', '$sub', '$mul', '$neg', '$pos',
    '$eq', '$ne', '$eqx', '$nex', '$lt', '$le', '$gt', '$ge',
    '$shl', '$shr', '$sshl', '$sshr', '$shift', '$shiftx',
    // Bitwise, logical & reduction
    '$and', '$or', '$xor', '$xnor', '$not',
    '$logic_and', '$logic_or', '$logic_not',
    '$reduce_and', '$reduce_or', '$reduce_xor', '$reduce_xnor', '$reduce_bool',
    '$mux', '$pmux',
    // Sequential
    '$dff', '$adff', '$sdff', '$dffsr', '$dlatch',
    // Formal verification
    '$assert', '$assume', '$cover'
]));

export const YOSYS_SEQ_CELL_TYPES = Object.freeze(new Set([
    '$dff', '$adff', '$sdff', '$dffsr', '$dlatch'
]));

export const YOSYS_FORMAL_CELL_TYPES = Object.freeze(new Set([
    '$assert', '$assume', '$cover'
]));

const YOSYS_CONST_BITS = new Set(['0', '1', 'x', 'z']);

// ---------------------------------------------------------------------------
// 1. Exact Yosys Parameter, Attribute & Bit-Vector Conventions
// ---------------------------------------------------------------------------

/**
 * Decodes an exact Yosys `write_json` parameter / attribute value:
 *   - Plain JS numbers (`42` -> `42`)
 *   - Yosys binary strings `"00000000000000000000000000101010"` -> `42` (or BigInt if > 53 bits)
 *   - 4-state binary strings containing `'x'` / `'z'` -> `{ kind: 'four_state', raw, maskX, value }`
 *   - Yosys trailing-blank string disambiguation (`/[01xz]* /` -> strips the trailing `' '`!)
 *   - Plain strings -> string
 */
export function decodeYosysParamValue(rawVal) {
    if (typeof rawVal === 'number') {
        return Number.isInteger(rawVal) ? rawVal : Math.trunc(rawVal);
    }
    if (typeof rawVal === 'bigint') {
        return rawVal <= BigInt(Number.MAX_SAFE_INTEGER) && rawVal >= BigInt(Number.MIN_SAFE_INTEGER)
            ? Number(rawVal)
            : rawVal;
    }
    if (typeof rawVal === 'boolean') {
        return rawVal ? 1 : 0;
    }
    if (typeof rawVal !== 'string') {
        return rawVal;
    }
    if (rawVal.length === 0) {
        return '';
    }
    // Yosys write_json trailing space disambiguation for string attributes matching /^[01xz]* $/i
    if (/^[01xzXZ]* $/.test(rawVal)) {
        return rawVal.slice(0, -1);
    }
    if (/^[01]+$/.test(rawVal)) {
        const big = BigInt(`0b${rawVal}`);
        return big <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(big) : big;
    }
    if (/^[01xzXZ]+$/.test(rawVal)) {
        let value = 0n;
        let xzMask = 0n;
        const len = rawVal.length;
        for (let i = 0; i < len; i++) {
            const ch = rawVal[len - 1 - i].toLowerCase();
            const bit = 1n << BigInt(i);
            if (ch === '1') value |= bit;
            else if (ch === 'x' || ch === 'z') xzMask |= bit;
        }
        return {
            kind: 'four_state',
            width: len,
            raw: rawVal.toLowerCase(),
            value,
            xzMask
        };
    }
    return rawVal;
}

/**
 * Encodes an integer/BigInt or string into Yosys `write_json` binary parameter format.
 */
export function encodeYosysParamBinary(val, width = 32) {
    if (typeof val === 'string') {
        if (/^[01xzXZ]*$/.test(val)) {
            return `${val} `;
        }
        return val;
    }
    const w = Math.max(1, width | 0);
    const mask = (1n << BigInt(w)) - 1n;
    const big = BigInt(val) & mask;
    return big.toString(2).padStart(w, '0');
}

export function decodeYosysParamDict(dict) {
    const out = {};
    if (!dict || typeof dict !== 'object') return out;
    for (const [k, v] of Object.entries(dict)) {
        out[k] = decodeYosysParamValue(v);
    }
    return out;
}

export function normalizeYosysBit(bit) {
    if (typeof bit === 'number' && Number.isInteger(bit) && bit >= 2) {
        return bit;
    }
    if (typeof bit === 'string') {
        const low = bit.toLowerCase();
        if (YOSYS_CONST_BITS.has(low)) return low;
        if (/^\d+$/.test(low)) {
            const parsed = Number(low);
            if (Number.isInteger(parsed) && parsed >= 2) return parsed;
        }
    }
    throw new Error(`Invalid Yosys signal bit '${String(bit)}': expected integer >= 2 or "0"|"1"|"x"|"z"`);
}

export function normalizeYosysBitsArray(bits, context = 'signal') {
    if (!Array.isArray(bits)) {
        throw new Error(`Expected LSB-first array of Yosys bits for ${context}`);
    }
    return bits.map((b) => normalizeYosysBit(b));
}

function asIntParam(params, key, fallback = 0) {
    if (!params || !(key in params)) return fallback;
    const v = params[key];
    if (typeof v === 'number') return v | 0;
    if (typeof v === 'bigint') return Number(v);
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'string' && /^[01]+$/.test(v)) return Number(BigInt(`0b${v}`));
    const n = Number(v);
    return Number.isFinite(n) ? (n | 0) : fallback;
}

function asBoolParam(params, key, fallback = false) {
    if (!params || !(key in params)) return fallback;
    return asIntParam(params, key, fallback ? 1 : 0) !== 0;
}

// ---------------------------------------------------------------------------
// 2. Exact Yosys `write_json` Schema Validator & Parser
// ---------------------------------------------------------------------------

/**
 * Validates an exact Yosys `write_json` object against the official Yosys JSON schema:
 * `{ creator?, modules: { <mod>: { attributes?, parameter_default_values?, ports, cells, memories?, netnames? } }, models?: { ... } }`
 */
export function validateYosysJsonSchema(rawJson) {
    const errors = [];
    const doc = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;

    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
        return { valid: false, errors: ['Top-level Yosys JSON must be an object'] };
    }
    if (doc.creator !== undefined && typeof doc.creator !== 'string') {
        errors.push('Top-level "creator" must be a string when provided');
    }
    if (!doc.modules || typeof doc.modules !== 'object' || Array.isArray(doc.modules)) {
        errors.push('Top-level "modules" dictionary is required');
    } else {
        for (const [modName, mod] of Object.entries(doc.modules)) {
            if (!mod || typeof mod !== 'object') {
                errors.push(`Module '${modName}' must be an object`);
                continue;
            }
            const ports = mod.ports || {};
            if (typeof ports !== 'object' || Array.isArray(ports)) {
                errors.push(`Module '${modName}'.ports must be an object`);
            } else {
                for (const [pName, pDef] of Object.entries(ports)) {
                    if (!pDef || typeof pDef !== 'object') {
                        errors.push(`Port '${modName}.${pName}' must be an object`);
                        continue;
                    }
                    if (!['input', 'output', 'inout'].includes(pDef.direction)) {
                        errors.push(`Port '${modName}.${pName}' has invalid direction '${pDef.direction}'`);
                    }
                    if (!Array.isArray(pDef.bits)) {
                        errors.push(`Port '${modName}.${pName}' missing LSB-first "bits" array`);
                    } else {
                        for (let i = 0; i < pDef.bits.length; i++) {
                            try {
                                normalizeYosysBit(pDef.bits[i]);
                            } catch (e) {
                                errors.push(`Port '${modName}.${pName}'.bits[${i}]: ${e.message}`);
                            }
                        }
                    }
                }
            }

            const cells = mod.cells || {};
            if (typeof cells !== 'object' || Array.isArray(cells)) {
                errors.push(`Module '${modName}'.cells must be an object`);
            } else {
                for (const [cName, cDef] of Object.entries(cells)) {
                    if (!cDef || typeof cDef !== 'object') {
                        errors.push(`Cell '${modName}.${cName}' must be an object`);
                        continue;
                    }
                    if (typeof cDef.type !== 'string' || cDef.type.length === 0) {
                        errors.push(`Cell '${modName}.${cName}' missing string "type"`);
                    }
                    const conns = cDef.connections || {};
                    if (typeof conns !== 'object' || Array.isArray(conns)) {
                        errors.push(`Cell '${modName}.${cName}'.connections must be an object`);
                    } else {
                        for (const [cpName, cpBits] of Object.entries(conns)) {
                            if (!Array.isArray(cpBits)) {
                                errors.push(`Cell '${modName}.${cName}'.connections['${cpName}'] must be an array`);
                            } else {
                                for (let i = 0; i < cpBits.length; i++) {
                                    try {
                                        normalizeYosysBit(cpBits[i]);
                                    } catch (e) {
                                        errors.push(`Cell '${modName}.${cName}'.connections['${cpName}'][${i}]: ${e.message}`);
                                    }
                                }
                            }
                        }
                    }
                    if (cDef.port_directions !== undefined) {
                        if (!cDef.port_directions || typeof cDef.port_directions !== 'object') {
                            errors.push(`Cell '${modName}.${cName}'.port_directions must be an object`);
                        } else {
                            for (const [cpName, dir] of Object.entries(cDef.port_directions)) {
                                if (!['input', 'output', 'inout'].includes(dir)) {
                                    errors.push(`Cell '${modName}.${cName}'.port_directions['${cpName}'] invalid direction '${dir}'`);
                                }
                            }
                        }
                    }
                }
            }

            const netnames = mod.netnames || {};
            if (typeof netnames !== 'object' || Array.isArray(netnames)) {
                errors.push(`Module '${modName}'.netnames must be an object`);
            } else {
                for (const [nName, nDef] of Object.entries(netnames)) {
                    if (!nDef || !Array.isArray(nDef.bits)) {
                        errors.push(`Net '${modName}.${nName}' missing "bits" array`);
                    } else {
                        for (let i = 0; i < nDef.bits.length; i++) {
                            try {
                                normalizeYosysBit(nDef.bits[i]);
                            } catch (e) {
                                errors.push(`Net '${modName}.${nName}'.bits[${i}]: ${e.message}`);
                            }
                        }
                    }
                }
            }
        }
    }

    if (doc.models !== undefined) {
        if (!doc.models || typeof doc.models !== 'object' || Array.isArray(doc.models)) {
            errors.push('Top-level "models" must be a dictionary of AIG node arrays');
        } else {
            for (const [mName, nodes] of Object.entries(doc.models)) {
                if (!Array.isArray(nodes)) {
                    errors.push(`AIG model '${mName}' must be an array of topological nodes`);
                    continue;
                }
                for (let idx = 0; idx < nodes.length; idx++) {
                    const node = nodes[idx];
                    if (!Array.isArray(node) || node.length < 1) {
                        errors.push(`AIG model '${mName}'[${idx}] must be a non-empty array`);
                        continue;
                    }
                    const op = node[0];
                    if (!['port', 'nport', 'and', 'nand', 'true', 'false'].includes(op)) {
                        errors.push(`AIG model '${mName}'[${idx}] has unknown node type '${op}'`);
                        continue;
                    }
                    if (op === 'and' || op === 'nand') {
                        const a = node[1];
                        const b = node[2];
                        if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= idx || b >= idx) {
                            errors.push(
                                `AIG model '${mName}'[${idx}] ('${op}') violates topological ordering: inputs (${a}, ${b}) must be < ${idx}`
                            );
                        }
                        const outErr = validateAigOutList(node, 3);
                        if (outErr) errors.push(`AIG model '${mName}'[${idx}]: ${outErr}`);
                    } else if (op === 'port' || op === 'nport') {
                        if (typeof node[1] !== 'string' || !Number.isInteger(node[2]) || node[2] < 0) {
                            errors.push(`AIG model '${mName}'[${idx}] ('${op}') requires [op, portName, bitIndex, ...outList]`);
                        } else {
                            const outErr = validateAigOutList(node, 3);
                            if (outErr) errors.push(`AIG model '${mName}'[${idx}]: ${outErr}`);
                        }
                    } else {
                        const outErr = validateAigOutList(node, 1);
                        if (outErr) errors.push(`AIG model '${mName}'[${idx}]: ${outErr}`);
                    }
                }
            }
        }
    }

    return {
        valid: errors.length === 0,
        errors
    };
}

function validateAigOutList(node, outStart) {
    let k = outStart;
    while (k < node.length) {
        const item = node[k];
        if (typeof item !== 'string' || item.length === 0) {
            return `out-list entry at index ${k} must be a non-empty port name string`;
        }
        if (k + 1 < node.length && Number.isInteger(node[k + 1])) {
            if (node[k + 1] < 0) {
                return `out-list bit index at ${k + 1} must be >= 0`;
            }
            k += 2;
        } else if (item.includes(':')) {
            const colon = item.lastIndexOf(':');
            const bit = Number(item.slice(colon + 1));
            if (!Number.isInteger(bit) || bit < 0) {
                return `out-list colon entry '${item}' has invalid bit index`;
            }
            k += 1;
        } else {
            return `out-list port '${item}' at index ${k} missing integer bitindex pair`;
        }
    }
    return null;
}

function parseAigOutList(node, outStart) {
    const bindings = [];
    let k = outStart;
    while (k < node.length) {
        const item = node[k];
        if (typeof item === 'string' && k + 1 < node.length && Number.isInteger(node[k + 1])) {
            // Official Yosys write_json AIG out-list pair: ..., "Y", 0, "Y", 1
            bindings.push({ portName: item, bitIndex: node[k + 1] | 0 });
            k += 2;
        } else {
            const colon = String(item).lastIndexOf(':');
            if (colon < 0) {
                bindings.push({ portName: String(item), bitIndex: 0 });
            } else {
                bindings.push({
                    portName: String(item).slice(0, colon),
                    bitIndex: Number(String(item).slice(colon + 1)) | 0
                });
            }
            k += 1;
        }
    }
    return bindings;
}

function inferDefaultPortDirections(cellType, connections) {
    const dirs = {};
    const names = Object.keys(connections || {});
    if (cellType === '$assert' || cellType === '$assume' || cellType === '$cover') {
        for (const k of names) dirs[k] = 'input';
        return dirs;
    }
    for (const k of names) {
        if (k === 'Y' || k === 'Q') dirs[k] = 'output';
        else dirs[k] = 'input';
    }
    return dirs;
}

/**
 * Parses and normalizes an exact Pre-`techmap` Yosys `write_json` design without bit-blasting
 * word-level cells.
 */
export function parseYosysJson(rawJson, { topModule = null } = {}) {
    const doc = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    const check = validateYosysJsonSchema(doc);
    if (!check.valid) {
        throw new Error(`Invalid Yosys write_json schema:\n  - ${check.errors.join('\n  - ')}`);
    }

    const parsedModules = {};
    const moduleNames = Object.keys(doc.modules);

    for (const [modName, rawMod] of Object.entries(doc.modules)) {
        const attributes = decodeYosysParamDict(rawMod.attributes);
        const parameterDefaults = decodeYosysParamDict(rawMod.parameter_default_values);

        const ports = {};
        for (const [pName, pDef] of Object.entries(rawMod.ports || {})) {
            const bits = normalizeYosysBitsArray(pDef.bits, `${modName}.ports.${pName}`);
            ports[pName] = {
                name: pName,
                direction: pDef.direction,
                bits,
                width: bits.length,
                offset: pDef.offset !== undefined ? Number(pDef.offset) : 0,
                upto: Boolean(pDef.upto),
                signed: Boolean(pDef.signed)
            };
        }

        const cells = {};
        for (const [cName, cDef] of Object.entries(rawMod.cells || {})) {
            const params = decodeYosysParamDict(cDef.parameters);
            const rawParams = { ...(cDef.parameters || {}) };
            const cellAttrs = decodeYosysParamDict(cDef.attributes);
            const connections = {};
            for (const [cpName, cpBits] of Object.entries(cDef.connections || {})) {
                connections[cpName] = normalizeYosysBitsArray(cpBits, `${modName}.cells.${cName}.${cpName}`);
            }
            const portDirections = cDef.port_directions
                ? { ...cDef.port_directions }
                : inferDefaultPortDirections(cDef.type, connections);
            const isInternal = cDef.type.startsWith('$');
            const isSubmodule = !isInternal && Boolean(doc.modules[cDef.type]);
            const explicitAigModel = typeof cDef.model === 'string' && doc.models && doc.models[cDef.model]
                ? cDef.model
                : (doc.models && doc.models[cDef.type] ? cDef.type : null);

            cells[cName] = {
                name: cName,
                type: cDef.type,
                model: typeof cDef.model === 'string' ? cDef.model : null,
                hideName: Boolean(cDef.hide_name),
                parameters: params,
                rawParameters: rawParams,
                attributes: cellAttrs,
                portDirections,
                connections,
                isWordLevelInternal: YOSYS_WORD_LEVEL_CELL_TYPES.has(cDef.type),
                isSequential: YOSYS_SEQ_CELL_TYPES.has(cDef.type),
                isFormal: YOSYS_FORMAL_CELL_TYPES.has(cDef.type),
                isSubmodule,
                aigModelName: explicitAigModel
            };
        }

        const memories = {};
        for (const [memName, memDef] of Object.entries(rawMod.memories || {})) {
            memories[memName] = {
                name: memName,
                hideName: Boolean(memDef.hide_name),
                attributes: decodeYosysParamDict(memDef.attributes),
                width: Number(memDef.width ?? 0),
                startOffset: Number(memDef.start_offset ?? 0),
                size: Number(memDef.size ?? 0)
            };
        }

        const netnames = {};
        for (const [nName, nDef] of Object.entries(rawMod.netnames || {})) {
            const bits = normalizeYosysBitsArray(nDef.bits, `${modName}.netnames.${nName}`);
            netnames[nName] = {
                name: nName,
                hideName: Boolean(nDef.hide_name),
                bits,
                width: bits.length,
                offset: nDef.offset !== undefined ? Number(nDef.offset) : 0,
                upto: Boolean(nDef.upto),
                signed: Boolean(nDef.signed),
                attributes: decodeYosysParamDict(nDef.attributes)
            };
        }

        parsedModules[modName] = {
            name: modName,
            attributes,
            parameterDefaults,
            ports,
            cells,
            memories,
            netnames
        };
    }

    // Resolve topModule: explicit option -> `attributes.top == 1` -> unreferenced root module -> last module
    let resolvedTop = topModule;
    if (!resolvedTop || !parsedModules[resolvedTop]) {
        for (const [mName, mod] of Object.entries(parsedModules)) {
            if (asIntParam(mod.attributes, 'top', 0) === 1) {
                resolvedTop = mName;
                break;
            }
        }
    }
    if (!resolvedTop || !parsedModules[resolvedTop]) {
        const instantiated = new Set();
        for (const mod of Object.values(parsedModules)) {
            for (const c of Object.values(mod.cells)) {
                if (parsedModules[c.type]) instantiated.add(c.type);
            }
        }
        const roots = moduleNames.filter((m) => !instantiated.has(m));
        resolvedTop = roots.length > 0 ? roots[roots.length - 1] : (moduleNames[0] || null);
    }

    const models = {};
    for (const [mName, nodes] of Object.entries(doc.models || {})) {
        models[mName] = nodes.map((n) => [...n]);
    }

    return {
        format: YOSYS_FRONTEND_FORMAT,
        creator: doc.creator || 'Yosys',
        topModule: resolvedTop,
        modules: parsedModules,
        models,
        raw: doc
    };
}

// ---------------------------------------------------------------------------
// 3. Exact Yosys Topological AIG `"models"` Evaluator & Gate Lowerer
// ---------------------------------------------------------------------------

function fourStateBitNot(b) {
    if (b === 0 || b === '0') return '1';
    if (b === 1 || b === '1') return '0';
    return 'x';
}

function fourStateBitAnd(a, b) {
    const na = (a === 1 || a === '1') ? '1' : ((a === 0 || a === '0') ? '0' : 'x');
    const nb = (b === 1 || b === '1') ? '1' : ((b === 0 || b === '0') ? '0' : 'x');
    if (na === '0' || nb === '0') return '0';
    if (na === '1' && nb === '1') return '1';
    return 'x';
}

function extractInputBitFromPortValue(portVal, bitIdx) {
    if (Array.isArray(portVal)) {
        const v = bitIdx < portVal.length ? portVal[bitIdx] : '0';
        if (v === 1 || v === '1' || v === true) return '1';
        if (v === 0 || v === '0' || v === false) return '0';
        return 'x';
    }
    if (typeof portVal === 'bigint') {
        return ((portVal >> BigInt(bitIdx)) & 1n) === 1n ? '1' : '0';
    }
    if (typeof portVal === 'number') {
        return ((BigInt(Math.trunc(portVal)) >> BigInt(bitIdx)) & 1n) === 1n ? '1' : '0';
    }
    if (typeof portVal === 'string') {
        if (/^[01xzXZ]+$/.test(portVal)) {
            // MSB-first binary string
            const pos = portVal.length - 1 - bitIdx;
            if (pos < 0) return '0';
            const ch = portVal[pos].toLowerCase();
            return (ch === '0' || ch === '1') ? ch : 'x';
        }
    }
    if (portVal && typeof portVal === 'object' && typeof portVal.value === 'bigint') {
        const mask = portVal.xzMask ?? 0n;
        if (((mask >> BigInt(bitIdx)) & 1n) === 1n) return 'x';
        return ((portVal.value >> BigInt(bitIdx)) & 1n) === 1n ? '1' : '0';
    }
    return '0';
}

/**
 * Evaluates an exact Yosys topological AIG `"models"` entry (`nodes` array):
 *   - `["port", portname, bitindex, ...outList]`
 *   - `["nport", portname, bitindex, ...outList]`
 *   - `["and", nodeIdxA, nodeIdxB, ...outList]`
 *   - `["nand", nodeIdxA, nodeIdxB, ...outList]`
 *   - `["true", ...outList]`
 *   - `["false", ...outList]`
 *
 * Returns `{ nodeBits, outputBits, outputs }` where `outputs[portName]` is an exact BigInt
 * (when 2-state) plus `outputBits[portName]` as an LSB-first `'0'|'1'|'x'` array.
 */
export function evaluateYosysAigModel(aigModelOrDesign, inputsOrModelName, maybeInputs = null) {
    let nodes = aigModelOrDesign;
    let portInputs = inputsOrModelName || {};
    if (!Array.isArray(aigModelOrDesign)) {
        const modelsDict = aigModelOrDesign?.models || aigModelOrDesign;
        nodes = modelsDict?.[inputsOrModelName];
        portInputs = maybeInputs || {};
    }
    if (!Array.isArray(nodes)) {
        throw new Error('evaluateYosysAigModel requires a Yosys AIG node list');
    }

    const nodeBits = new Array(nodes.length);
    const outputBits = {};

    for (let idx = 0; idx < nodes.length; idx++) {
        const node = nodes[idx];
        const op = node[0];
        let val = '0';
        let outStart = 1;

        if (op === 'port' || op === 'nport') {
            const pName = node[1];
            const bitIdx = node[2] | 0;
            const rawBit = extractInputBitFromPortValue(portInputs[pName], bitIdx);
            val = op === 'nport' ? fourStateBitNot(rawBit) : rawBit;
            outStart = 3;
        } else if (op === 'and' || op === 'nand') {
            const idxA = node[1] | 0;
            const idxB = node[2] | 0;
            if (idxA < 0 || idxA >= idx || idxB < 0 || idxB >= idx) {
                throw new Error(`Topological AIG violation at node ${idx}: (${idxA}, ${idxB})`);
            }
            const andBit = fourStateBitAnd(nodeBits[idxA], nodeBits[idxB]);
            val = op === 'nand' ? fourStateBitNot(andBit) : andBit;
            outStart = 3;
        } else if (op === 'true') {
            val = '1';
            outStart = 1;
        } else if (op === 'false') {
            val = '0';
            outStart = 1;
        } else {
            throw new Error(`Unsupported Yosys AIG node type '${op}' at index ${idx}`);
        }

        nodeBits[idx] = val;
        const bindings = parseAigOutList(node, outStart);
        for (const { portName, bitIndex } of bindings) {
            if (!outputBits[portName]) outputBits[portName] = [];
            while (outputBits[portName].length <= bitIndex) {
                outputBits[portName].push('0');
            }
            outputBits[portName][bitIndex] = val;
        }
    }

    const outputs = {};
    for (const [pName, bits] of Object.entries(outputBits)) {
        let big = 0n;
        let hasX = false;
        for (let i = 0; i < bits.length; i++) {
            if (bits[i] === '1') big |= (1n << BigInt(i));
            else if (bits[i] !== '0') hasX = true;
        }
        outputs[pName] = hasX ? bits.slice().reverse().join('') : big;
    }

    return {
        nodeBits,
        outputBits,
        outputs
    };
}

/**
 * Lowers a Yosys topological AIG model into explicit gate equations (`CONST`, `PORT`, `NOT`, `AND`, `NAND`)
 * suitable for `GoldenSolverIR` or symbolic equivalence checking when inspecting an AIG macro.
 */
export function lowerYosysAigModelToGates(aigNodes) {
    if (!Array.isArray(aigNodes)) {
        throw new Error('lowerYosysAigModelToGates requires an AIG node array');
    }
    const gates = [];
    const outputs = {};

    for (let idx = 0; idx < aigNodes.length; idx++) {
        const node = aigNodes[idx];
        const op = node[0];
        const wire = `n${idx}`;
        let outStart = 1;

        if (op === 'port') {
            gates.push({ id: idx, wire, op: 'BUF_PORT', port: node[1], bit: node[2] | 0 });
            outStart = 3;
        } else if (op === 'nport') {
            gates.push({ id: idx, wire, op: 'NOT_PORT', port: node[1], bit: node[2] | 0 });
            outStart = 3;
        } else if (op === 'and') {
            gates.push({ id: idx, wire, op: 'AND', inA: `n${node[1] | 0}`, inB: `n${node[2] | 0}` });
            outStart = 3;
        } else if (op === 'nand') {
            gates.push({ id: idx, wire, op: 'NAND', inA: `n${node[1] | 0}`, inB: `n${node[2] | 0}` });
            outStart = 3;
        } else if (op === 'true') {
            gates.push({ id: idx, wire, op: 'CONST', value: 1 });
            outStart = 1;
        } else if (op === 'false') {
            gates.push({ id: idx, wire, op: 'CONST', value: 0 });
            outStart = 1;
        } else {
            throw new Error(`Unknown AIG op '${op}'`);
        }

        const bindings = parseAigOutList(node, outStart);
        for (const { portName, bitIndex } of bindings) {
            if (!outputs[portName]) outputs[portName] = [];
            outputs[portName][bitIndex] = wire;
        }
    }

    return {
        nodeCount: aigNodes.length,
        gates,
        outputs
    };
}

// ---------------------------------------------------------------------------
// 4. Pure-Integer 4-State Word-Level Bit-Vector Algebra (`{ value, xzMask, width }`)
// ---------------------------------------------------------------------------

function maskOfWidth(w) {
    return w <= 0 ? 0n : ((1n << BigInt(w)) - 1n);
}

function makeWord(value, width, xzMask = 0n) {
    const w = Math.max(0, width | 0);
    const m = maskOfWidth(w);
    return {
        value: BigInt(value) & m,
        xzMask: BigInt(xzMask) & m,
        width: w
    };
}

function extendWord(word, targetWidth, isSigned) {
    const w = Math.max(0, targetWidth | 0);
    if (w === 0) return makeWord(0n, 0, 0n);
    if (w <= word.width) {
        return makeWord(word.value, w, word.xzMask);
    }
    if (!isSigned || word.width === 0) {
        return makeWord(word.value, w, word.xzMask);
    }
    const signBitPos = BigInt(word.width - 1);
    const signIsX = ((word.xzMask >> signBitPos) & 1n) === 1n;
    const extMask = maskOfWidth(w) ^ maskOfWidth(word.width);
    if (signIsX) {
        return makeWord(word.value, w, word.xzMask | extMask);
    }
    const signIsOne = ((word.value >> signBitPos) & 1n) === 1n;
    return makeWord(signIsOne ? (word.value | extMask) : word.value, w, word.xzMask);
}

function wordToSignedBigInt(word) {
    if (word.width <= 0) return 0n;
    const signBit = 1n << BigInt(word.width - 1);
    const m = maskOfWidth(word.width);
    const u = word.value & m;
    return (u & signBit) !== 0n ? (u - (1n << BigInt(word.width))) : u;
}

function allXWord(width) {
    const m = maskOfWidth(width);
    return { value: 0n, xzMask: m, width };
}

/**
 * Evaluates any combinational word-level Yosys internal cell (`$add`, `$mul`, `$mux`, `$pmux`, etc.)
 * directly in pure BigInt word algebra with zero gate blasting.
 */
export function evaluateYosysWordCell(cell, inputWords, models = null) {
    const t = cell.type;
    const p = cell.parameters || {};
    const aSigned = asBoolParam(p, 'A_SIGNED', false);
    const bSigned = asBoolParam(p, 'B_SIGNED', false);
    const A = inputWords.A || makeWord(0n, asIntParam(p, 'A_WIDTH', 0));
    const B = inputWords.B || makeWord(0n, asIntParam(p, 'B_WIDTH', 0));
    const S = inputWords.S || makeWord(0n, asIntParam(p, 'S_WIDTH', 0));
    const yWidth = asIntParam(p, 'Y_WIDTH', cell.connections?.Y?.length ?? A.width);

    const resolvedAigKey = cell.aigModelName || (typeof cell.model === 'string' ? cell.model : null) || t;
    if (models && models[resolvedAigKey]) {
        const aigInputs = {};
        for (const [k, w] of Object.entries(inputWords)) {
            if (w.xzMask === 0n) {
                aigInputs[k] = w.value;
            } else {
                const bits = [];
                for (let i = 0; i < w.width; i++) {
                    const isX = ((w.xzMask >> BigInt(i)) & 1n) === 1n;
                    bits.push(isX ? 'x' : (((w.value >> BigInt(i)) & 1n) === 1n ? '1' : '0'));
                }
                aigInputs[k] = bits;
            }
        }
        const aigRes = evaluateYosysAigModel(models[resolvedAigKey], aigInputs);
        const outWords = {};
        for (const [outPort, bits] of Object.entries(aigRes.outputBits)) {
            let val = 0n;
            let xzm = 0n;
            for (let i = 0; i < bits.length; i++) {
                if (bits[i] === '1') val |= (1n << BigInt(i));
                else if (bits[i] !== '0') xzm |= (1n << BigInt(i));
            }
            outWords[outPort] = makeWord(val, bits.length, xzm);
        }
        return outWords;
    }

    const bothSigned = aSigned && bSigned;

    switch (t) {
        case '$pos': {
            return { Y: extendWord(A, yWidth, aSigned) };
        }
        case '$neg': {
            if (A.xzMask !== 0n) return { Y: allXWord(yWidth) };
            const extA = extendWord(A, yWidth, aSigned);
            return { Y: makeWord(-extA.value, yWidth, 0n) };
        }
        case '$not': {
            const extA = extendWord(A, yWidth, aSigned);
            const m = maskOfWidth(yWidth);
            const inv = (~extA.value) & m & (~extA.xzMask);
            return { Y: makeWord(inv, yWidth, extA.xzMask) };
        }
        case '$add':
        case '$sub':
        case '$mul': {
            const wCalc = Math.max(yWidth, A.width, B.width);
            if (A.xzMask !== 0n || B.xzMask !== 0n) {
                return { Y: allXWord(yWidth) };
            }
            const extA = extendWord(A, wCalc, bothSigned);
            const extB = extendWord(B, wCalc, bothSigned);
            let res = 0n;
            if (t === '$add') res = extA.value + extB.value;
            else if (t === '$sub') res = extA.value - extB.value;
            else {
                const va = bothSigned ? wordToSignedBigInt(extA) : extA.value;
                const vb = bothSigned ? wordToSignedBigInt(extB) : extB.value;
                res = va * vb;
            }
            return { Y: makeWord(res, yWidth, 0n) };
        }
        case '$and': {
            const wCalc = Math.max(yWidth, A.width, B.width);
            const ea = extendWord(A, wCalc, bothSigned);
            const eb = extendWord(B, wCalc, bothSigned);
            // 0 & x === 0 in 4-state Verilog/Yosys
            const knownZeroA = (~ea.value) & (~ea.xzMask) & maskOfWidth(wCalc);
            const knownZeroB = (~eb.value) & (~eb.xzMask) & maskOfWidth(wCalc);
            const outXz = (ea.xzMask | eb.xzMask) & (~knownZeroA) & (~knownZeroB);
            const outVal = (ea.value & eb.value) & (~outXz);
            return { Y: makeWord(outVal, yWidth, outXz) };
        }
        case '$or': {
            const wCalc = Math.max(yWidth, A.width, B.width);
            const ea = extendWord(A, wCalc, bothSigned);
            const eb = extendWord(B, wCalc, bothSigned);
            // 1 | x === 1 in 4-state Verilog/Yosys
            const knownOneA = ea.value & (~ea.xzMask);
            const knownOneB = eb.value & (~eb.xzMask);
            const outXz = (ea.xzMask | eb.xzMask) & (~knownOneA) & (~knownOneB);
            const outVal = (knownOneA | knownOneB) & (~outXz);
            return { Y: makeWord(outVal, yWidth, outXz) };
        }
        case '$xor':
        case '$xnor': {
            const wCalc = Math.max(yWidth, A.width, B.width);
            const ea = extendWord(A, wCalc, bothSigned);
            const eb = extendWord(B, wCalc, bothSigned);
            const outXz = ea.xzMask | eb.xzMask;
            let raw = ea.value ^ eb.value;
            if (t === '$xnor') raw = (~raw) & maskOfWidth(wCalc);
            return { Y: makeWord(raw & (~outXz), yWidth, outXz) };
        }
        case '$shl':
        case '$sshl': {
            if (B.xzMask !== 0n) return { Y: allXWord(yWidth) };
            const ea = extendWord(A, yWidth, aSigned);
            const sh = Number(B.value > 4096n ? 4096n : B.value);
            return {
                Y: makeWord(ea.value << BigInt(sh), yWidth, ea.xzMask << BigInt(sh))
            };
        }
        case '$shr': {
            if (B.xzMask !== 0n) return { Y: allXWord(yWidth) };
            const wCalc = Math.max(yWidth, A.width);
            const ea = extendWord(A, wCalc, aSigned);
            const sh = Number(B.value > 4096n ? 4096n : B.value);
            return {
                Y: makeWord(ea.value >> BigInt(sh), yWidth, ea.xzMask >> BigInt(sh))
            };
        }
        case '$sshr': {
            if (B.xzMask !== 0n) return { Y: allXWord(yWidth) };
            const wCalc = Math.max(yWidth, A.width);
            const ea = extendWord(A, wCalc, aSigned);
            if (ea.xzMask !== 0n) return { Y: allXWord(yWidth) };
            const sh = BigInt(Number(B.value > 4096n ? 4096n : B.value));
            const signedVal = aSigned ? wordToSignedBigInt(ea) : ea.value;
            return { Y: makeWord(signedVal >> sh, yWidth, 0n) };
        }
        case '$eq':
        case '$ne':
        case '$eqx':
        case '$nex': {
            const wCalc = Math.max(A.width, B.width);
            const ea = extendWord(A, wCalc, bothSigned);
            const eb = extendWord(B, wCalc, bothSigned);
            if (t === '$eqx' || t === '$nex') {
                const same = ea.value === eb.value && ea.xzMask === eb.xzMask;
                const bit = (t === '$eqx' ? same : !same) ? 1n : 0n;
                return { Y: makeWord(bit, yWidth, 0n) };
            }
            const knownDiff = ((ea.value ^ eb.value) & (~ea.xzMask) & (~eb.xzMask)) !== 0n;
            if (knownDiff) {
                return { Y: makeWord(t === '$ne' ? 1n : 0n, yWidth, 0n) };
            }
            if (ea.xzMask !== 0n || eb.xzMask !== 0n) {
                return { Y: makeWord(0n, yWidth, 1n) };
            }
            return { Y: makeWord(t === '$eq' ? 1n : 0n, yWidth, 0n) };
        }
        case '$lt':
        case '$le':
        case '$gt':
        case '$ge': {
            if (A.xzMask !== 0n || B.xzMask !== 0n) {
                return { Y: makeWord(0n, yWidth, 1n) };
            }
            const wCalc = Math.max(A.width, B.width);
            const ea = extendWord(A, wCalc, bothSigned);
            const eb = extendWord(B, wCalc, bothSigned);
            const va = bothSigned ? wordToSignedBigInt(ea) : ea.value;
            const vb = bothSigned ? wordToSignedBigInt(eb) : eb.value;
            let cmp = false;
            if (t === '$lt') cmp = va < vb;
            else if (t === '$le') cmp = va <= vb;
            else if (t === '$gt') cmp = va > vb;
            else cmp = va >= vb;
            return { Y: makeWord(cmp ? 1n : 0n, yWidth, 0n) };
        }
        case '$logic_not': {
            const knownOne = (A.value & (~A.xzMask)) !== 0n;
            if (knownOne) return { Y: makeWord(0n, yWidth, 0n) };
            if (A.xzMask !== 0n) return { Y: makeWord(0n, yWidth, 1n) };
            return { Y: makeWord(1n, yWidth, 0n) };
        }
        case '$logic_and': {
            const aKnownZero = A.xzMask === 0n && A.value === 0n;
            const bKnownZero = B.xzMask === 0n && B.value === 0n;
            if (aKnownZero || bKnownZero) return { Y: makeWord(0n, yWidth, 0n) };
            const aKnownOne = (A.value & (~A.xzMask)) !== 0n;
            const bKnownOne = (B.value & (~B.xzMask)) !== 0n;
            if (aKnownOne && bKnownOne) return { Y: makeWord(1n, yWidth, 0n) };
            return { Y: makeWord(0n, yWidth, 1n) };
        }
        case '$logic_or': {
            const aKnownOne = (A.value & (~A.xzMask)) !== 0n;
            const bKnownOne = (B.value & (~B.xzMask)) !== 0n;
            if (aKnownOne || bKnownOne) return { Y: makeWord(1n, yWidth, 0n) };
            if (A.xzMask === 0n && B.xzMask === 0n) return { Y: makeWord(0n, yWidth, 0n) };
            return { Y: makeWord(0n, yWidth, 1n) };
        }
        case '$reduce_and': {
            const m = maskOfWidth(A.width);
            const knownZero = ((~A.value) & (~A.xzMask) & m) !== 0n;
            if (knownZero) return { Y: makeWord(0n, yWidth, 0n) };
            if (A.xzMask !== 0n) return { Y: makeWord(0n, yWidth, 1n) };
            return { Y: makeWord(A.value === m ? 1n : 0n, yWidth, 0n) };
        }
        case '$reduce_or':
        case '$reduce_bool': {
            const knownOne = (A.value & (~A.xzMask)) !== 0n;
            if (knownOne) return { Y: makeWord(1n, yWidth, 0n) };
            if (A.xzMask !== 0n) return { Y: makeWord(0n, yWidth, 1n) };
            return { Y: makeWord(0n, yWidth, 0n) };
        }
        case '$reduce_xor':
        case '$reduce_xnor': {
            if (A.xzMask !== 0n) return { Y: makeWord(0n, yWidth, 1n) };
            let parity = 0n;
            let v = A.value;
            while (v > 0n) {
                parity ^= (v & 1n);
                v >>= 1n;
            }
            if (t === '$reduce_xnor') parity ^= 1n;
            return { Y: makeWord(parity, yWidth, 0n) };
        }
        case '$mux': {
            const w = asIntParam(p, 'WIDTH', yWidth);
            const ea = extendWord(A, w, false);
            const eb = extendWord(B, w, false);
            if ((S.xzMask & 1n) === 1n) {
                // X-optimism/pessimism merge: identical known bits survive, differing bits become X
                const diff = (ea.value ^ eb.value) | ea.xzMask | eb.xzMask;
                return { Y: makeWord(ea.value & (~diff), w, diff) };
            }
            return { Y: (S.value & 1n) === 1n ? eb : ea };
        }
        case '$pmux': {
            const w = asIntParam(p, 'WIDTH', yWidth);
            const sWidth = asIntParam(p, 'S_WIDTH', S.width);
            if (S.xzMask !== 0n) return { Y: allXWord(w) };
            const wm = maskOfWidth(w);
            for (let i = 0; i < sWidth; i++) {
                if (((S.value >> BigInt(i)) & 1n) === 1n) {
                    const sliceShift = BigInt(i * w);
                    return {
                        Y: makeWord((B.value >> sliceShift) & wm, w, (B.xzMask >> sliceShift) & wm)
                    };
                }
            }
            return { Y: extendWord(A, w, false) };
        }
        default:
            throw new Error(`Unsupported Yosys combinational cell type '${t}'`);
    }
}

// ---------------------------------------------------------------------------
// 5. Formal Verilog-2005 / SystemVerilog-2012 -> Pre-`techmap` Yosys JSON Emulator
// ---------------------------------------------------------------------------

function stripVerilogComments(src) {
    let out = '';
    let i = 0;
    const n = src.length;
    let inStr = false;
    while (i < n) {
        const ch = src[i];
        if (inStr) {
            out += ch;
            if (ch === '\\' && i + 1 < n) {
                out += src[i + 1];
                i += 2;
                continue;
            }
            if (ch === '"') inStr = false;
            i++;
            continue;
        }
        if (ch === '"') {
            inStr = true;
            out += ch;
            i++;
            continue;
        }
        if (ch === '/' && src[i + 1] === '/') {
            while (i < n && src[i] !== '\n') i++;
            continue;
        }
        if (ch === '/' && src[i + 1] === '*') {
            i += 2;
            while (i < n - 1 && !(src[i] === '*' && src[i + 1] === '/')) {
                if (src[i] === '\n') out += '\n';
                i++;
            }
            i += 2;
            continue;
        }
        // Strip synthesis attributes `(* ... *)`
        if (ch === '(' && src[i + 1] === '*' && src[i + 2] !== ')') {
            i += 2;
            while (i < n - 1 && !(src[i] === '*' && src[i + 1] === ')')) i++;
            i += 2;
            continue;
        }
        out += ch;
        i++;
    }
    return out;
}

const VERILOG_KEYWORDS = new Set([
    'module', 'endmodule', 'input', 'output', 'inout', 'wire', 'reg', 'logic',
    'signed', 'unsigned', 'parameter', 'localparam', 'integer', 'assign',
    'always', 'always_comb', 'always_ff', 'always_latch', 'begin', 'end',
    'if', 'else', 'case', 'casez', 'casex', 'endcase', 'default',
    'posedge', 'negedge', 'or', 'assert', 'assume', 'cover', 'property',
    'disable', 'iff'
]);

export function tokenizeVerilog(rawSource) {
    const src = stripVerilogComments(String(rawSource || ''));
    const tokens = [];
    let i = 0;
    const n = src.length;
    let line = 1;

    while (i < n) {
        const ch = src[i];
        if (ch === '\n') {
            line++;
            i++;
            continue;
        }
        if (/\s/.test(ch)) {
            i++;
            continue;
        }

        // Unsized fill literals `'0`, `'1`, `'x`, `'z`
        if (ch === '\'' && /^[01xzXZ]/.test(src[i + 1] || '')) {
            tokens.push({ type: 'unsized_fill', value: src[i + 1].toLowerCase(), line });
            i += 2;
            continue;
        }

        // Unsized based literal `'d42`, `'hff`, `'b1010`, `'shff`
        if (ch === '\'' && /^[sS]?[bBdDhHoO]/.test(src.slice(i + 1, i + 4))) {
            const m = src.slice(i).match(/^'([sS])?([bBdDhHoO])\s*([0-9a-fA-F_xzXZ?]+)/);
            if (m) {
                tokens.push({
                    type: 'based_num',
                    size: null,
                    signed: Boolean(m[1]),
                    base: m[2].toLowerCase(),
                    digits: m[3].replace(/_/g, '').toLowerCase(),
                    line
                });
                i += m[0].length;
                continue;
            }
        }

        // Sized based literal (`8'd42`, `4'sb1010`, `16'h9890`) or plain decimal integer
        if (/[0-9]/.test(ch)) {
            const bm = src.slice(i).match(/^([0-9_]+)\s*'([sS])?([bBdDhHoO])\s*([0-9a-fA-F_xzXZ?]+)/);
            if (bm) {
                tokens.push({
                    type: 'based_num',
                    size: parseInt(bm[1].replace(/_/g, ''), 10),
                    signed: Boolean(bm[2]),
                    base: bm[3].toLowerCase(),
                    digits: bm[4].replace(/_/g, '').toLowerCase(),
                    line
                });
                i += bm[0].length;
                continue;
            }
            const dm = src.slice(i).match(/^[0-9_]+/);
            tokens.push({
                type: 'int',
                value: BigInt(dm[0].replace(/_/g, '')),
                line
            });
            i += dm[0].length;
            continue;
        }

        // Escaped Verilog identifier `\foo$bar `
        if (ch === '\\') {
            let j = i + 1;
            while (j < n && !/\s/.test(src[j])) j++;
            tokens.push({ type: 'id', value: src.slice(i + 1, j), line });
            i = j;
            continue;
        }

        // Standard / system identifier
        if (/[A-Za-z_$]/.test(ch)) {
            let j = i + 1;
            while (j < n && /[A-Za-z0-9_$]/.test(src[j])) j++;
            const word = src.slice(i, j);
            if (VERILOG_KEYWORDS.has(word)) {
                tokens.push({ type: 'kw', value: word, line });
            } else {
                tokens.push({ type: 'id', value: word, line });
            }
            i = j;
            continue;
        }

        // String literal
        if (ch === '"') {
            let j = i + 1;
            let s = '';
            while (j < n && src[j] !== '"') {
                if (src[j] === '\\' && j + 1 < n) {
                    s += src[j + 1];
                    j += 2;
                } else {
                    s += src[j++];
                }
            }
            tokens.push({ type: 'str', value: s, line });
            i = j + 1;
            continue;
        }

        // 3-char operators
        const t3 = src.slice(i, i + 3);
        if (['>>>', '<<<', '===', '!==', '|->'].includes(t3)) {
            tokens.push({ type: 'op', value: t3, line });
            i += 3;
            continue;
        }

        // 2-char operators
        const t2 = src.slice(i, i + 2);
        if (['<<', '>>', '<=', '>=', '==', '!=', '&&', '||', '~^', '^~', '~&', '~|', '+:', '-:', '::', '**'].includes(t2)) {
            tokens.push({ type: 'op', value: t2, line });
            i += 2;
            continue;
        }

        // 1-char punctuation / operators
        if ('+-*/%&|^~!?<>()[]{},;:.#@='.includes(ch)) {
            tokens.push({ type: 'op', value: ch, line });
            i++;
            continue;
        }

        throw new SyntaxError(`Unexpected character '${ch}' at Verilog line ${line}`);
    }

    return tokens;
}

function parseBasedLiteralBits(tok) {
    const width = tok.size !== null && tok.size !== undefined ? Math.max(1, tok.size | 0) : 32;
    const base = tok.base;
    const digits = tok.digits.replace(/\?/g, 'z');

    if (base === 'd') {
        if (/^[xz]$/.test(digits)) {
            return { bits: Array(width).fill(digits), signed: Boolean(tok.signed) };
        }
        const val = BigInt(digits);
        const bits = [];
        for (let b = 0; b < width; b++) {
            bits.push(((val >> BigInt(b)) & 1n) === 1n ? '1' : '0');
        }
        return { bits, signed: Boolean(tok.signed) };
    }

    const groupWidth = base === 'h' ? 4 : (base === 'o' ? 3 : 1);
    const expandedLsb = [];
    for (let idx = digits.length - 1; idx >= 0; idx--) {
        const ch = digits[idx];
        if (ch === 'x' || ch === 'z') {
            for (let k = 0; k < groupWidth; k++) expandedLsb.push(ch);
        } else {
            const nib = parseInt(ch, base === 'h' ? 16 : (base === 'o' ? 8 : 2));
            for (let k = 0; k < groupWidth; k++) {
                expandedLsb.push(((nib >> k) & 1) === 1 ? '1' : '0');
            }
        }
    }
    const padBit = (expandedLsb.length > 0 && (expandedLsb[expandedLsb.length - 1] === 'x' || expandedLsb[expandedLsb.length - 1] === 'z'))
        ? expandedLsb[expandedLsb.length - 1]
        : '0';
    while (expandedLsb.length < width) expandedLsb.push(padBit);
    return {
        bits: expandedLsb.slice(0, width),
        signed: Boolean(tok.signed)
    };
}

/**
 * Parses a multi-module Formal Verilog / SystemVerilog source file into a structured module AST.
 */
export function parseVerilogModulesAST(verilogSource) {
    const tokens = tokenizeVerilog(verilogSource);
    let pos = 0;

    const peek = (off = 0) => tokens[pos + off] || null;
    const next = () => tokens[pos++] || null;
    const isKw = (w, off = 0) => {
        const t = peek(off);
        return Boolean(t && t.type === 'kw' && t.value === w);
    };
    const isOp = (v, off = 0) => {
        const t = peek(off);
        return Boolean(t && t.type === 'op' && t.value === v);
    };
    const matchKw = (w) => {
        if (isKw(w)) { pos++; return true; }
        return false;
    };
    const matchOp = (v) => {
        if (isOp(v)) { pos++; return true; }
        return false;
    };
    const expectKw = (w) => {
        const t = next();
        if (!t || t.type !== 'kw' || t.value !== w) {
            throw new SyntaxError(`Expected Verilog keyword '${w}', got '${t ? t.value : 'EOF'}' at line ${t?.line ?? '?'}`);
        }
        return t;
    };
    const expectOp = (v) => {
        const t = next();
        if (!t || t.type !== 'op' || t.value !== v) {
            throw new SyntaxError(`Expected '${v}', got '${t ? t.value : 'EOF'}' at line ${t?.line ?? '?'}`);
        }
        return t;
    };
    const expectId = () => {
        const t = next();
        if (!t || t.type !== 'id') {
            throw new SyntaxError(`Expected identifier, got '${t ? t.value : 'EOF'}' at line ${t?.line ?? '?'}`);
        }
        return t.value;
    };

    // Full precedence-climbing Verilog expression parser
    function parseExpr() {
        return parseTernary();
    }

    function parseTernary() {
        const cond = parseLogOr();
        if (matchOp('?')) {
            const whenTrue = parseExpr();
            expectOp(':');
            const whenFalse = parseTernary();
            return { kind: 'ternary', cond, whenTrue, whenFalse };
        }
        return cond;
    }

    function parseLogOr() {
        let left = parseLogAnd();
        while (matchOp('||')) {
            left = { kind: 'bin', op: '||', left, right: parseLogAnd() };
        }
        return left;
    }

    function parseLogAnd() {
        let left = parseBitOr();
        while (matchOp('&&')) {
            left = { kind: 'bin', op: '&&', left, right: parseBitOr() };
        }
        return left;
    }

    function parseBitOr() {
        let left = parseBitXor();
        while (isOp('|') && !isOp('||') && !isOp('|->')) {
            pos++;
            left = { kind: 'bin', op: '|', left, right: parseBitXor() };
        }
        return left;
    }

    function parseBitXor() {
        let left = parseBitAnd();
        while (isOp('^') || isOp('~^') || isOp('^~')) {
            const op = next().value;
            left = { kind: 'bin', op: op === '^' ? '^' : '~^', left, right: parseBitAnd() };
        }
        return left;
    }

    function parseBitAnd() {
        let left = parseEquality();
        while (isOp('&') && !isOp('&&')) {
            pos++;
            left = { kind: 'bin', op: '&', left, right: parseEquality() };
        }
        return left;
    }

    function parseEquality() {
        let left = parseRelational();
        while (isOp('==') || isOp('!=') || isOp('===') || isOp('!==')) {
            const op = next().value;
            left = { kind: 'bin', op, left, right: parseRelational() };
        }
        return left;
    }

    function parseRelational() {
        let left = parseShift();
        while (isOp('<') || isOp('<=') || isOp('>') || isOp('>=')) {
            const op = next().value;
            left = { kind: 'bin', op, left, right: parseShift() };
        }
        return left;
    }

    function parseShift() {
        let left = parseAdditive();
        while (isOp('<<') || isOp('>>') || isOp('<<<') || isOp('>>>')) {
            const op = next().value;
            left = { kind: 'bin', op, left, right: parseAdditive() };
        }
        return left;
    }

    function parseAdditive() {
        let left = parseMultiplicative();
        while (isOp('+') || isOp('-')) {
            const op = next().value;
            left = { kind: 'bin', op, left, right: parseMultiplicative() };
        }
        return left;
    }

    function parseMultiplicative() {
        let left = parseUnary();
        while (isOp('*')) {
            pos++;
            left = { kind: 'bin', op: '*', left, right: parseUnary() };
        }
        return left;
    }

    function parseUnary() {
        const t = peek();
        if (t && t.type === 'op' && ['+', '-', '!', '~', '&', '|', '^', '~&', '~|', '~^', '^~'].includes(t.value)) {
            pos++;
            return { kind: 'unary', op: t.value, arg: parseUnary() };
        }
        return parsePostfix();
    }

    function parsePostfix() {
        let base = parsePrimary();
        while (isOp('[')) {
            pos++;
            const hi = parseExpr();
            if (matchOp(':')) {
                const lo = parseExpr();
                expectOp(']');
                base = { kind: 'part_select', target: base, msb: hi, lsb: lo };
            } else if (matchOp('+:')) {
                const width = parseExpr();
                expectOp(']');
                base = { kind: 'indexed_part_select', target: base, baseExpr: hi, widthExpr: width, dir: '+:' };
            } else if (matchOp('-:')) {
                const width = parseExpr();
                expectOp(']');
                base = { kind: 'indexed_part_select', target: base, baseExpr: hi, widthExpr: width, dir: '-:' };
            } else {
                expectOp(']');
                base = { kind: 'bit_select', target: base, index: hi };
            }
        }
        return base;
    }

    function parsePrimary() {
        const t = peek();
        if (!t) throw new SyntaxError('Unexpected EOF in Verilog expression');

        if (t.type === 'int') {
            pos++;
            return { kind: 'int', value: t.value };
        }
        if (t.type === 'based_num') {
            pos++;
            return { kind: 'based_num', ...t };
        }
        if (t.type === 'unsized_fill') {
            pos++;
            return { kind: 'unsized_fill', fill: t.value };
        }
        if (matchOp('(')) {
            const inner = parseExpr();
            expectOp(')');
            return inner;
        }
        if (matchOp('{')) {
            const first = parseExpr();
            if (matchOp('{')) {
                // Replication `{count{e1, e2, ...}}`
                const items = [parseExpr()];
                while (matchOp(',')) items.push(parseExpr());
                expectOp('}');
                expectOp('}');
                return { kind: 'replicate', count: first, items };
            }
            const items = [first];
            while (matchOp(',')) items.push(parseExpr());
            expectOp('}');
            return { kind: 'concat', items };
        }
        if (t.type === 'id') {
            pos++;
            if (matchOp('(')) {
                const args = [];
                if (!isOp(')')) {
                    args.push(parseExpr());
                    while (matchOp(',')) args.push(parseExpr());
                }
                expectOp(')');
                return { kind: 'call', fn: t.value, args };
            }
            return { kind: 'id', name: t.value };
        }

        throw new SyntaxError(`Unexpected token '${t.value}' (${t.type}) at line ${t.line}`);
    }

    function parseOptionalRange() {
        if (!isOp('[')) return null;
        pos++;
        const msb = parseExpr();
        expectOp(':');
        const lsb = parseExpr();
        expectOp(']');
        return { msb, lsb };
    }

    function parseLValue() {
        if (matchOp('{')) {
            const items = [parseLValue()];
            while (matchOp(',')) items.push(parseLValue());
            expectOp('}');
            return { kind: 'concat', items };
        }
        const name = expectId();
        let node = { kind: 'id', name };
        if (matchOp('[')) {
            const hi = parseExpr();
            if (matchOp(':')) {
                const lo = parseExpr();
                expectOp(']');
                node = { kind: 'part_select', target: node, msb: hi, lsb: lo };
            } else {
                expectOp(']');
                node = { kind: 'bit_select', target: node, index: hi };
            }
        }
        return node;
    }

    function parseFormalStmt(formalKind) {
        const ln = peek()?.line ?? 1;
        expectKw(formalKind);
        let clock = null;
        let disableCond = null;
        if (matchKw('property')) {
            expectOp('(');
            if (matchOp('@')) {
                expectOp('(');
                const edge = (matchKw('posedge') ? 'posedge' : (matchKw('negedge') ? 'negedge' : 'posedge'));
                const sig = expectId();
                clock = { edge, signal: sig };
                expectOp(')');
            }
            if (matchKw('disable')) {
                expectKw('iff');
                expectOp('(');
                disableCond = parseExpr();
                expectOp(')');
            }
            let propExpr = parseExpr();
            if (matchOp('|->')) {
                const consequent = parseExpr();
                propExpr = {
                    kind: 'bin',
                    op: '||',
                    left: { kind: 'unary', op: '!', arg: propExpr },
                    right: consequent
                };
            }
            expectOp(')');
            matchOp(';');
            return { kind: 'formal', formalKind, expr: propExpr, clock, disableCond, line: ln };
        }
        expectOp('(');
        const expr = parseExpr();
        expectOp(')');
        if (isKw('else')) {
            // Skip optional immediate assertion action block `else ...;`
            pos++;
            while (peek() && !isOp(';')) pos++;
        }
        matchOp(';');
        return { kind: 'formal', formalKind, expr, clock, disableCond, line: ln };
    }

    function parseProceduralStmt() {
        if (matchKw('begin')) {
            if (matchOp(':')) expectId(); // optional block label
            const body = [];
            while (peek() && !isKw('end')) {
                const st = parseProceduralStmt();
                if (st) body.push(st);
            }
            expectKw('end');
            return { kind: 'block', body };
        }
        if (matchKw('if')) {
            expectOp('(');
            const cond = parseExpr();
            expectOp(')');
            const thenStmt = parseProceduralStmt();
            let elseStmt = null;
            if (matchKw('else')) {
                elseStmt = parseProceduralStmt();
            }
            return { kind: 'if', cond, thenStmt, elseStmt };
        }
        if (isKw('case') || isKw('casez') || isKw('casex')) {
            const caseKind = next().value;
            expectOp('(');
            const selector = parseExpr();
            expectOp(')');
            const items = [];
            let defaultStmt = null;
            while (peek() && !isKw('endcase')) {
                if (matchKw('default')) {
                    matchOp(':');
                    defaultStmt = parseProceduralStmt();
                } else {
                    const patterns = [parseExpr()];
                    while (matchOp(',')) patterns.push(parseExpr());
                    expectOp(':');
                    const stmt = parseProceduralStmt();
                    items.push({ patterns, stmt });
                }
            }
            expectKw('endcase');
            return { kind: 'case', caseKind, selector, items, defaultStmt };
        }
        if (isKw('assert') || isKw('assume') || isKw('cover')) {
            return parseFormalStmt(peek().value);
        }
        if (matchOp(';')) {
            return null;
        }
        // Procedural assignment (`=` or `<=`)
        const lhs = parseLValue();
        const opTok = next();
        if (!opTok || opTok.type !== 'op' || (opTok.value !== '=' && opTok.value !== '<=')) {
            throw new SyntaxError(`Expected '=' or '<=' in procedural statement at line ${opTok?.line ?? '?'}`);
        }
        const rhs = parseExpr();
        expectOp(';');
        return {
            kind: 'proc_assign',
            blocking: opTok.value === '=',
            lhs,
            rhs
        };
    }

    function parseModule() {
        expectKw('module');
        const modName = expectId();
        const parameters = [];
        const ports = [];
        const declarations = [];
        const assigns = [];
        const alwaysBlocks = [];
        const instances = [];
        const formals = [];

        // Optional `#(parameter P = 8, ...)`
        if (matchOp('#')) {
            expectOp('(');
            if (!isOp(')')) {
                do {
                    matchKw('parameter') || matchKw('localparam');
                    matchKw('integer');
                    const signed = matchKw('signed');
                    if (!signed) matchKw('unsigned');
                    const range = parseOptionalRange();
                    const pName = expectId();
                    expectOp('=');
                    const pExpr = parseExpr();
                    parameters.push({ name: pName, signed, range, expr: pExpr });
                } while (matchOp(','));
            }
            expectOp(')');
        }

        // ANSI or non-ANSI port list `(...)`
        if (matchOp('(')) {
            let curDir = 'input';
            let curKind = 'wire';
            let curSigned = false;
            let curRange = null;
            if (!isOp(')')) {
                do {
                    let hasExplicitDir = false;
                    if (isKw('input') || isKw('output') || isKw('inout')) {
                        curDir = next().value;
                        hasExplicitDir = true;
                        curKind = 'wire';
                        curSigned = false;
                        curRange = null;
                    }
                    if (isKw('wire') || isKw('reg') || isKw('logic')) {
                        curKind = next().value;
                    }
                    if (matchKw('signed')) curSigned = true;
                    else if (matchKw('unsigned')) curSigned = false;
                    const r = parseOptionalRange();
                    if (r) curRange = r;
                    const pName = expectId();
                    ports.push({
                        name: pName,
                        direction: hasExplicitDir ? curDir : null,
                        netKind: curKind,
                        signed: curSigned,
                        range: curRange
                    });
                } while (matchOp(','));
            }
            expectOp(')');
        }
        expectOp(';');

        // Module items
        while (peek() && !isKw('endmodule')) {
            // Optional label `label_name: assert ...`
            if (peek().type === 'id' && isOp(':', 1) && (isKw('assert', 2) || isKw('assume', 2) || isKw('cover', 2))) {
                const label = expectId();
                expectOp(':');
                const f = parseFormalStmt(peek().value);
                f.label = label;
                formals.push(f);
                continue;
            }

            if (isKw('assert') || isKw('assume') || isKw('cover')) {
                formals.push(parseFormalStmt(peek().value));
                continue;
            }

            if (isKw('parameter') || isKw('localparam')) {
                const pKind = next().value;
                matchKw('integer');
                const signed = matchKw('signed');
                if (!signed) matchKw('unsigned');
                const range = parseOptionalRange();
                do {
                    const pName = expectId();
                    expectOp('=');
                    const expr = parseExpr();
                    parameters.push({ name: pName, kind: pKind, signed, range, expr });
                } while (matchOp(','));
                expectOp(';');
                continue;
            }

            if (isKw('input') || isKw('output') || isKw('inout')) {
                const direction = next().value;
                let netKind = 'wire';
                if (isKw('wire') || isKw('reg') || isKw('logic')) netKind = next().value;
                let signed = false;
                if (matchKw('signed')) signed = true;
                else matchKw('unsigned');
                const range = parseOptionalRange();
                do {
                    const name = expectId();
                    let initExpr = null;
                    if (matchOp('=')) initExpr = parseExpr();
                    declarations.push({ kind: 'port_decl', direction, netKind, signed, range, name, initExpr });
                } while (matchOp(','));
                expectOp(';');
                continue;
            }

            if (isKw('wire') || isKw('reg') || isKw('logic') || isKw('integer')) {
                const kw = next().value;
                let signed = kw === 'integer';
                if (matchKw('signed')) signed = true;
                else if (matchKw('unsigned')) signed = false;
                const range = kw === 'integer'
                    ? { msb: { kind: 'int', value: 31n }, lsb: { kind: 'int', value: 0n } }
                    : parseOptionalRange();
                do {
                    const name = expectId();
                    const arrayDim = parseOptionalRange();
                    let initExpr = null;
                    if (matchOp('=')) initExpr = parseExpr();
                    declarations.push({ kind: 'net_decl', netKind: kw, signed, range, arrayDim, name, initExpr });
                } while (matchOp(','));
                expectOp(';');
                continue;
            }

            if (matchKw('assign')) {
                const lhs = parseLValue();
                expectOp('=');
                const rhs = parseExpr();
                expectOp(';');
                assigns.push({ lhs, rhs });
                continue;
            }

            if (isKw('always') || isKw('always_comb') || isKw('always_ff') || isKw('always_latch')) {
                const kw = next().value;
                let sensitivity = { kind: 'comb', triggers: [] };
                if (kw === 'always_comb') {
                    sensitivity = { kind: 'comb', triggers: [] };
                } else if (matchOp('@')) {
                    if (matchOp('*')) {
                        sensitivity = { kind: 'comb', triggers: [] };
                    } else if (matchOp('(')) {
                        if (matchOp('*')) {
                            expectOp(')');
                            sensitivity = { kind: 'comb', triggers: [] };
                        } else {
                            const triggers = [];
                            let hasEdge = false;
                            do {
                                let edge = 'level';
                                if (matchKw('posedge')) { edge = 'posedge'; hasEdge = true; }
                                else if (matchKw('negedge')) { edge = 'negedge'; hasEdge = true; }
                                const sig = expectId();
                                triggers.push({ edge, signal: sig });
                            } while (matchOp(',') || matchKw('or'));
                            expectOp(')');
                            sensitivity = { kind: hasEdge ? 'seq' : 'comb', triggers };
                        }
                    }
                }
                const body = parseProceduralStmt();
                alwaysBlocks.push({ alwaysKind: kw, sensitivity, body });
                continue;
            }

            // Submodule instantiation: `SubMod #(.W(8)) u_inst (.a(x), .y(w0));`
            if (peek().type === 'id') {
                const subModType = expectId();
                const paramOverrides = [];
                if (matchOp('#')) {
                    expectOp('(');
                    if (!isOp(')')) {
                        let idx = 0;
                        do {
                            if (matchOp('.')) {
                                const pName = expectId();
                                expectOp('(');
                                const pVal = parseExpr();
                                expectOp(')');
                                paramOverrides.push({ name: pName, expr: pVal });
                            } else {
                                paramOverrides.push({ index: idx++, expr: parseExpr() });
                            }
                        } while (matchOp(','));
                    }
                    expectOp(')');
                }
                const instName = expectId();
                expectOp('(');
                const conns = [];
                if (!isOp(')')) {
                    let pIdx = 0;
                    do {
                        if (matchOp('.')) {
                            const portName = expectId();
                            expectOp('(');
                            const expr = isOp(')') ? null : parseExpr();
                            expectOp(')');
                            conns.push({ portName, expr });
                        } else {
                            conns.push({ portIndex: pIdx++, expr: parseExpr() });
                        }
                    } while (matchOp(','));
                }
                expectOp(')');
                expectOp(';');
                instances.push({
                    moduleType: subModType,
                    instanceName: instName,
                    paramOverrides,
                    connections: conns
                });
                continue;
            }

            if (matchOp(';')) continue;
            const bad = peek();
            throw new SyntaxError(`Unexpected module item '${bad.value}' at line ${bad.line} in module '${modName}'`);
        }

        expectKw('endmodule');
        return {
            name: modName,
            parameters,
            ports,
            declarations,
            assigns,
            alwaysBlocks,
            instances,
            formals
        };
    }

    const modules = [];
    while (pos < tokens.length) {
        if (isKw('module')) {
            modules.push(parseModule());
        } else {
            const bad = peek();
            throw new SyntaxError(`Expected 'module', found '${bad.value}' at line ${bad.line}`);
        }
    }
    return modules;
}

function evalConstVerilogExpr(node, paramEnv) {
    if (!node) return 0n;
    switch (node.kind) {
        case 'int':
            return BigInt(node.value);
        case 'based_num': {
            const { bits, signed } = parseBasedLiteralBits(node);
            let v = 0n;
            for (let i = 0; i < bits.length; i++) {
                if (bits[i] === '1') v |= (1n << BigInt(i));
            }
            if (signed && bits.length > 0 && bits[bits.length - 1] === '1') {
                v -= (1n << BigInt(bits.length));
            }
            return v;
        }
        case 'unsized_fill':
            return node.fill === '1' ? -1n : 0n;
        case 'id': {
            if (paramEnv.has(node.name)) return BigInt(paramEnv.get(node.name));
            throw new Error(`Unresolved constant parameter '${node.name}'`);
        }
        case 'unary': {
            const a = evalConstVerilogExpr(node.arg, paramEnv);
            if (node.op === '+') return a;
            if (node.op === '-') return -a;
            if (node.op === '!') return a === 0n ? 1n : 0n;
            if (node.op === '~') return ~a;
            throw new Error(`Unsupported unary op '${node.op}' in constant expression`);
        }
        case 'bin': {
            const l = evalConstVerilogExpr(node.left, paramEnv);
            const r = evalConstVerilogExpr(node.right, paramEnv);
            switch (node.op) {
                case '+': return l + r;
                case '-': return l - r;
                case '*': return l * r;
                case '<<':
                case '<<<': return l << r;
                case '>>':
                case '>>>': return l >> r;
                case '&': return l & r;
                case '|': return l | r;
                case '^': return l ^ r;
                case '==': return l === r ? 1n : 0n;
                case '!=': return l !== r ? 1n : 0n;
                case '<': return l < r ? 1n : 0n;
                case '<=': return l <= r ? 1n : 0n;
                case '>': return l > r ? 1n : 0n;
                case '>=': return l >= r ? 1n : 0n;
                case '&&': return (l !== 0n && r !== 0n) ? 1n : 0n;
                case '||': return (l !== 0n || r !== 0n) ? 1n : 0n;
                default:
                    throw new Error(`Unsupported binary op '${node.op}' in constant expression`);
            }
        }
        case 'ternary': {
            const c = evalConstVerilogExpr(node.cond, paramEnv);
            return c !== 0n
                ? evalConstVerilogExpr(node.whenTrue, paramEnv)
                : evalConstVerilogExpr(node.whenFalse, paramEnv);
        }
        case 'call': {
            if (node.fn === '$clog2') {
                const x = evalConstVerilogExpr(node.args[0], paramEnv);
                if (x <= 1n) return 0n;
                let v = x - 1n;
                let bits = 0n;
                while (v > 0n) { bits++; v >>= 1n; }
                return bits;
            }
            throw new Error(`Unsupported constant function '${node.fn}'`);
        }
        default:
            throw new Error(`Cannot constant-evaluate Verilog AST node '${node.kind}'`);
    }
}

function tryEvalConstExpr(node, paramEnv) {
    try {
        return evalConstVerilogExpr(node, paramEnv);
    } catch {
        return null;
    }
}

/**
 * Emulates `yosys -p "read_verilog -formal -sv; hierarchy -top <top>; proc; opt; write_json"`
 * directly in pure JavaScript, emitting an exact Pre-`techmap` Yosys `write_json` object
 * with intact word-level arithmetic, `$mux` trees, `$dff`/`$adff`/`$sdff`, hierarchical module
 * cells, and `$assert`/`$assume`/`$cover` verification cells.
 */
export function emulateVerilogToYosysJson(verilogSource, { topModule = null } = {}) {
    const modAsts = parseVerilogModulesAST(verilogSource);
    if (modAsts.length === 0) {
        throw new Error('emulateVerilogToYosysJson found zero Verilog modules');
    }
    const astByName = new Map();
    for (const m of modAsts) astByName.set(m.name, m);

    let resolvedTop = topModule;
    if (!resolvedTop || !astByName.has(resolvedTop)) {
        const instantiated = new Set();
        for (const m of modAsts) {
            for (const inst of m.instances) instantiated.add(inst.moduleType);
        }
        const roots = modAsts.filter((m) => !instantiated.has(m.name));
        resolvedTop = roots.length > 0 ? roots[roots.length - 1].name : modAsts[modAsts.length - 1].name;
    }

    const emittedModules = {};

    function elaborateModule(modAst, paramOverrideMap = new Map(), emittedName = modAst.name) {
        if (emittedModules[emittedName]) return emittedModules[emittedName];

        const paramEnv = new Map();
        const paramDefaultsOut = {};
        for (let i = 0; i < modAst.parameters.length; i++) {
            const p = modAst.parameters[i];
            const val = paramOverrideMap.has(p.name)
                ? BigInt(paramOverrideMap.get(p.name))
                : (paramOverrideMap.has(i) ? BigInt(paramOverrideMap.get(i)) : evalConstVerilogExpr(p.expr, paramEnv));
            paramEnv.set(p.name, val);
            if (p.kind !== 'localparam') {
                paramDefaultsOut[p.name] = encodeYosysParamBinary(val, 32);
            }
        }

        let nextBitId = 2;
        const allocBits = (w) => {
            const arr = [];
            for (let k = 0; k < w; k++) arr.push(nextBitId++);
            return arr;
        };

        let autoId = 0;
        const cells = {};
        const portsOut = {};
        const netnamesOut = {};
        const signals = new Map(); // name -> { name, bits, width, offset, upto, signed, direction }

        const resolveRangeSpec = (rangeNode) => {
            if (!rangeNode) return { width: 1, offset: 0, upto: false, msb: 0, lsb: 0 };
            const msb = Number(evalConstVerilogExpr(rangeNode.msb, paramEnv));
            const lsb = Number(evalConstVerilogExpr(rangeNode.lsb, paramEnv));
            const width = Math.abs(msb - lsb) + 1;
            const offset = Math.min(msb, lsb);
            const upto = msb < lsb;
            return { width, offset, upto, msb, lsb };
        };

        const ensureSignal = (name, {
            width = 1,
            offset = 0,
            upto = false,
            signed = false,
            direction = null,
            hideName = false
        } = {}) => {
            if (signals.has(name)) {
                const ex = signals.get(name);
                if (direction && !ex.direction) ex.direction = direction;
                if (signed) ex.signed = true;
                if (width > ex.width) {
                    const extra = allocBits(width - ex.width);
                    ex.bits.push(...extra);
                    ex.width = width;
                    ex.offset = offset;
                    ex.upto = upto;
                }
                return ex;
            }
            const bits = allocBits(width);
            const sig = { name, bits, width, offset, upto, signed, direction, hideName };
            signals.set(name, sig);
            return sig;
        };

        // 1. Register ports & declarations
        for (const p of modAst.ports) {
            const rs = resolveRangeSpec(p.range);
            ensureSignal(p.name, {
                width: rs.width,
                offset: rs.offset,
                upto: rs.upto,
                signed: p.signed,
                direction: p.direction
            });
        }
        const pendingInitAssigns = [];
        for (const d of modAst.declarations) {
            const rs = resolveRangeSpec(d.range);
            const sig = ensureSignal(d.name, {
                width: rs.width,
                offset: rs.offset,
                upto: rs.upto,
                signed: d.signed,
                direction: d.kind === 'port_decl' ? d.direction : null
            });
            if (d.range) {
                sig.offset = rs.offset;
                sig.upto = rs.upto;
            }
            if (d.initExpr && d.netKind === 'wire') {
                pendingInitAssigns.push({ lhs: { kind: 'id', name: d.name }, rhs: d.initExpr });
            }
        }

        const addTempNet = (bits, signed = false, prefix = '$auto$expr') => {
            const tName = `${prefix}$${++autoId}`;
            netnamesOut[tName] = {
                hide_name: 1,
                bits: [...bits],
                attributes: {},
                ...(signed ? { signed: 1 } : {})
            };
            return bits;
        };

        const emitWordCell = (type, params, portDirs, conns, nameHint = null) => {
            const cellName = nameHint || `$auto$proc$${type.slice(1)}$${++autoId}`;
            const encParams = {};
            for (const [pk, pv] of Object.entries(params)) {
                encParams[pk] = encodeYosysParamBinary(pv, 32);
            }
            cells[cellName] = {
                hide_name: nameHint ? 0 : 1,
                type,
                parameters: encParams,
                attributes: {},
                port_directions: portDirs,
                connections: conns
            };
            return cellName;
        };

        // Synthesize expression -> `{ bits: [...], signed: boolean }`
        function synthExpr(node, contextWidth = null) {
            if (!node) return { bits: ['0'], signed: false };
            switch (node.kind) {
                case 'int': {
                    const w = contextWidth !== null ? Math.max(1, contextWidth) : 32;
                    const val = BigInt(node.value);
                    const bits = [];
                    for (let b = 0; b < w; b++) {
                        bits.push(((val >> BigInt(b)) & 1n) === 1n ? '1' : '0');
                    }
                    return { bits, signed: true };
                }
                case 'based_num': {
                    return parseBasedLiteralBits(node);
                }
                case 'unsized_fill': {
                    const w = contextWidth !== null ? Math.max(1, contextWidth) : 1;
                    return { bits: Array(w).fill(node.fill), signed: false };
                }
                case 'id': {
                    if (paramEnv.has(node.name)) {
                        return synthExpr({ kind: 'int', value: paramEnv.get(node.name) }, contextWidth);
                    }
                    const sig = signals.get(node.name) || ensureSignal(node.name, { width: 1 });
                    return { bits: [...sig.bits], signed: Boolean(sig.signed) };
                }
                case 'concat': {
                    // Verilog `{msb_item, ..., lsb_item}` -> Yosys LSB-first `[...lsb_bits, ..., ...msb_bits]`
                    const bits = [];
                    for (let i = node.items.length - 1; i >= 0; i--) {
                        const sub = synthExpr(node.items[i], null);
                        bits.push(...sub.bits);
                    }
                    return { bits, signed: false };
                }
                case 'replicate': {
                    const cnt = Number(evalConstVerilogExpr(node.count, paramEnv));
                    const innerBits = [];
                    for (let i = node.items.length - 1; i >= 0; i--) {
                        innerBits.push(...synthExpr(node.items[i], null).bits);
                    }
                    const bits = [];
                    for (let r = 0; r < cnt; r++) bits.push(...innerBits);
                    return { bits, signed: false };
                }
                case 'bit_select': {
                    const base = synthExpr(node.target, null);
                    const targetSig = node.target.kind === 'id' ? signals.get(node.target.name) : null;
                    const baseOffset = targetSig ? targetSig.offset : 0;
                    const constIdx = tryEvalConstExpr(node.index, paramEnv);
                    if (constIdx !== null) {
                        const bitPos = targetSig?.upto
                            ? (base.bits.length - 1 - (Number(constIdx) - baseOffset))
                            : (Number(constIdx) - baseOffset);
                        const bit = (bitPos >= 0 && bitPos < base.bits.length) ? base.bits[bitPos] : '0';
                        return { bits: [bit], signed: false };
                    }
                    // Dynamic bit select -> `$shr` by `(index - baseOffset)`
                    const idxVec = synthExpr(node.index, null);
                    const yBits = allocBits(1);
                    emitWordCell(
                        '$shr',
                        { A_SIGNED: 0, B_SIGNED: 0, A_WIDTH: base.bits.length, B_WIDTH: idxVec.bits.length, Y_WIDTH: 1 },
                        { A: 'input', B: 'input', Y: 'output' },
                        { A: base.bits, B: idxVec.bits, Y: yBits }
                    );
                    addTempNet(yBits, false);
                    return { bits: yBits, signed: false };
                }
                case 'part_select': {
                    const base = synthExpr(node.target, null);
                    const targetSig = node.target.kind === 'id' ? signals.get(node.target.name) : null;
                    const baseOffset = targetSig ? targetSig.offset : 0;
                    const msb = Number(evalConstVerilogExpr(node.msb, paramEnv));
                    const lsb = Number(evalConstVerilogExpr(node.lsb, paramEnv));
                    const lo = Math.min(msb, lsb) - baseOffset;
                    const hi = Math.max(msb, lsb) - baseOffset;
                    const bits = [];
                    for (let k = lo; k <= hi; k++) {
                        bits.push(k >= 0 && k < base.bits.length ? base.bits[k] : '0');
                    }
                    return { bits, signed: false };
                }
                case 'indexed_part_select': {
                    const base = synthExpr(node.target, null);
                    const width = Number(evalConstVerilogExpr(node.widthExpr, paramEnv));
                    const constBase = tryEvalConstExpr(node.baseExpr, paramEnv);
                    if (constBase !== null) {
                        const targetSig = node.target.kind === 'id' ? signals.get(node.target.name) : null;
                        const baseOffset = targetSig ? targetSig.offset : 0;
                        const start = node.dir === '+:'
                            ? (Number(constBase) - baseOffset)
                            : (Number(constBase) - width + 1 - baseOffset);
                        const bits = [];
                        for (let k = 0; k < width; k++) {
                            const idx = start + k;
                            bits.push(idx >= 0 && idx < base.bits.length ? base.bits[idx] : '0');
                        }
                        return { bits, signed: false };
                    }
                    const shVec = synthExpr(node.baseExpr, null);
                    const yBits = allocBits(width);
                    emitWordCell(
                        '$shr',
                        { A_SIGNED: 0, B_SIGNED: 0, A_WIDTH: base.bits.length, B_WIDTH: shVec.bits.length, Y_WIDTH: width },
                        { A: 'input', B: 'input', Y: 'output' },
                        { A: base.bits, B: shVec.bits, Y: yBits }
                    );
                    addTempNet(yBits, false);
                    return { bits: yBits, signed: false };
                }
                case 'call': {
                    if (node.fn === '$signed') {
                        const inner = synthExpr(node.args[0], contextWidth);
                        return { bits: inner.bits, signed: true };
                    }
                    if (node.fn === '$unsigned') {
                        const inner = synthExpr(node.args[0], contextWidth);
                        return { bits: inner.bits, signed: false };
                    }
                    throw new Error(`Unsupported system/function call '${node.fn}' in Verilog RTL`);
                }
                case 'unary': {
                    const arg = synthExpr(node.arg, contextWidth);
                    if (node.op === '+') return arg;
                    const opMap = {
                        '-': { type: '$neg', width: Math.max(arg.bits.length, contextWidth || 1), signed: arg.signed },
                        '~': { type: '$not', width: Math.max(arg.bits.length, contextWidth || 1), signed: arg.signed },
                        '!': { type: '$logic_not', width: 1, signed: false },
                        '&': { type: '$reduce_and', width: 1, signed: false },
                        '|': { type: '$reduce_or', width: 1, signed: false },
                        '^': { type: '$reduce_xor', width: 1, signed: false },
                        '~^': { type: '$reduce_xnor', width: 1, signed: false },
                        '^~': { type: '$reduce_xnor', width: 1, signed: false }
                    };
                    if (node.op === '~&' || node.op === '~|') {
                        const redBits = allocBits(1);
                        emitWordCell(
                            node.op === '~&' ? '$reduce_and' : '$reduce_or',
                            { A_SIGNED: arg.signed ? 1 : 0, A_WIDTH: arg.bits.length, Y_WIDTH: 1 },
                            { A: 'input', Y: 'output' },
                            { A: arg.bits, Y: redBits }
                        );
                        const invBits = allocBits(1);
                        emitWordCell(
                            '$logic_not',
                            { A_SIGNED: 0, A_WIDTH: 1, Y_WIDTH: 1 },
                            { A: 'input', Y: 'output' },
                            { A: redBits, Y: invBits }
                        );
                        addTempNet(invBits, false);
                        return { bits: invBits, signed: false };
                    }
                    const spec = opMap[node.op];
                    if (!spec) throw new Error(`Unsupported unary Verilog op '${node.op}'`);
                    const yBits = allocBits(spec.width);
                    emitWordCell(
                        spec.type,
                        { A_SIGNED: arg.signed ? 1 : 0, A_WIDTH: arg.bits.length, Y_WIDTH: spec.width },
                        { A: 'input', Y: 'output' },
                        { A: arg.bits, Y: yBits }
                    );
                    addTempNet(yBits, spec.signed);
                    return { bits: yBits, signed: spec.signed };
                }
                case 'bin': {
                    const isCmpOrLog = ['==', '!=', '===', '!==', '<', '<=', '>', '>=', '&&', '||'].includes(node.op);
                    const isShift = ['<<', '>>', '<<<', '>>>'].includes(node.op);

                    let L = synthExpr(node.left, isCmpOrLog || isShift ? null : contextWidth);
                    let R = synthExpr(node.right, isCmpOrLog || isShift ? null : contextWidth);

                    // Match literal bit-widths gracefully in comparisons/arithmetic
                    if (node.left.kind === 'int' && node.right.kind !== 'int' && !isShift) {
                        L = synthExpr(node.left, R.bits.length);
                    } else if (node.right.kind === 'int' && node.left.kind !== 'int' && !isShift) {
                        R = synthExpr(node.right, L.bits.length);
                    }

                    const bothSigned = L.signed && R.signed;
                    const cellTypeMap = {
                        '+': '$add',
                        '-': '$sub',
                        '*': '$mul',
                        '&': '$and',
                        '|': '$or',
                        '^': '$xor',
                        '~^': '$xnor',
                        '<<': '$shl',
                        '<<<': '$sshl',
                        '>>': '$shr',
                        '>>>': '$sshr',
                        '==': '$eq',
                        '!=': '$ne',
                        '===': '$eqx',
                        '!==': '$nex',
                        '<': '$lt',
                        '<=': '$le',
                        '>': '$gt',
                        '>=': '$ge',
                        '&&': '$logic_and',
                        '||': '$logic_or'
                    };
                    const yType = cellTypeMap[node.op];
                    if (!yType) throw new Error(`Unsupported binary Verilog op '${node.op}'`);

                    let yWidth;
                    let outSigned = false;
                    if (isCmpOrLog) {
                        yWidth = 1;
                        outSigned = false;
                    } else if (isShift) {
                        yWidth = Math.max(L.bits.length, contextWidth || 1);
                        outSigned = L.signed;
                    } else if (node.op === '*') {
                        yWidth = contextWidth || Math.max(L.bits.length + R.bits.length, L.bits.length, R.bits.length);
                        outSigned = bothSigned;
                    } else {
                        yWidth = Math.max(L.bits.length, R.bits.length, contextWidth || 1);
                        outSigned = bothSigned;
                    }

                    const aSignedParam = isShift ? (L.signed ? 1 : 0) : (bothSigned ? 1 : 0);
                    const bSignedParam = isShift ? 0 : (bothSigned ? 1 : 0);
                    const yBits = allocBits(yWidth);
                    emitWordCell(
                        yType,
                        {
                            A_SIGNED: aSignedParam,
                            B_SIGNED: bSignedParam,
                            A_WIDTH: L.bits.length,
                            B_WIDTH: R.bits.length,
                            Y_WIDTH: yWidth
                        },
                        { A: 'input', B: 'input', Y: 'output' },
                        { A: L.bits, B: R.bits, Y: yBits }
                    );
                    addTempNet(yBits, outSigned);
                    return { bits: yBits, signed: outSigned };
                }
                case 'ternary': {
                    const condVec = synthExpr(node.cond, 1);
                    let sBit = condVec.bits;
                    if (sBit.length > 1) {
                        const red = allocBits(1);
                        emitWordCell(
                            '$reduce_bool',
                            { A_SIGNED: 0, A_WIDTH: sBit.length, Y_WIDTH: 1 },
                            { A: 'input', Y: 'output' },
                            { A: sBit, Y: red }
                        );
                        sBit = red;
                    }
                    const tVec = synthExpr(node.whenTrue, contextWidth);
                    const fVec = synthExpr(node.whenFalse, contextWidth || tVec.bits.length);
                    const outSigned = tVec.signed && fVec.signed;
                    const w = Math.max(tVec.bits.length, fVec.bits.length, contextWidth || 1);
                    const padVec = (v) => {
                        if (v.bits.length === w) return v.bits;
                        if (v.bits.length > w) return v.bits.slice(0, w);
                        const pad = (outSigned && v.signed && v.bits.length > 0) ? v.bits[v.bits.length - 1] : '0';
                        return [...v.bits, ...Array(w - v.bits.length).fill(pad)];
                    };
                    const bTrue = padVec(tVec);
                    const aFalse = padVec(fVec);
                    const yBits = allocBits(w);
                    emitWordCell(
                        '$mux',
                        { WIDTH: w },
                        { A: 'input', B: 'input', S: 'input', Y: 'output' },
                        { A: aFalse, B: bTrue, S: [sBit[0]], Y: yBits }
                    );
                    addTempNet(yBits, outSigned);
                    return { bits: yBits, signed: outSigned };
                }
                default:
                    throw new Error(`Unsupported Verilog expression AST kind '${node.kind}'`);
            }
        }

        function coerceBitsToWidth(vec, targetWidth) {
            if (vec.bits.length === targetWidth) return [...vec.bits];
            if (vec.bits.length > targetWidth) return vec.bits.slice(0, targetWidth);
            const pad = (vec.signed && vec.bits.length > 0) ? vec.bits[vec.bits.length - 1] : '0';
            return [...vec.bits, ...Array(targetWidth - vec.bits.length).fill(pad)];
        }

        const bitAliasRemap = new Map(); // dstBitId -> srcBitId | '0'|'1'|'x'|'z'
        const aliasTargetToSource = (dstBits, srcBits) => {
            for (let i = 0; i < dstBits.length; i++) {
                const src = i < srcBits.length ? srcBits[i] : '0';
                const dst = dstBits[i];
                if (typeof dst === 'number' && dst !== src) {
                    bitAliasRemap.set(dst, src);
                }
            }
        };

        const resolveLValueBits = (lhs) => {
            if (lhs.kind === 'id') {
                const sig = signals.get(lhs.name) || ensureSignal(lhs.name, { width: 1 });
                return [...sig.bits];
            }
            if (lhs.kind === 'bit_select' && lhs.target.kind === 'id') {
                const sig = signals.get(lhs.target.name);
                const idx = Number(evalConstVerilogExpr(lhs.index, paramEnv)) - sig.offset;
                return [sig.bits[idx]];
            }
            if (lhs.kind === 'part_select' && lhs.target.kind === 'id') {
                const sig = signals.get(lhs.target.name);
                const msb = Number(evalConstVerilogExpr(lhs.msb, paramEnv));
                const lsb = Number(evalConstVerilogExpr(lhs.lsb, paramEnv));
                const lo = Math.min(msb, lsb) - sig.offset;
                const hi = Math.max(msb, lsb) - sig.offset;
                return sig.bits.slice(lo, hi + 1);
            }
            if (lhs.kind === 'concat') {
                const bits = [];
                for (let i = lhs.items.length - 1; i >= 0; i--) {
                    bits.push(...resolveLValueBits(lhs.items[i]));
                }
                return bits;
            }
            throw new Error(`Unsupported LValue kind '${lhs.kind}'`);
        };

        const emitFormalCell = (formalStmt, enableBits = ['1']) => {
            const condVec = synthExpr(formalStmt.expr, 1);
            let aBit = condVec.bits[0];
            if (condVec.bits.length > 1) {
                const red = allocBits(1);
                emitWordCell(
                    '$reduce_bool',
                    { A_SIGNED: 0, A_WIDTH: condVec.bits.length, Y_WIDTH: 1 },
                    { A: 'input', Y: 'output' },
                    { A: condVec.bits, Y: red }
                );
                aBit = red[0];
            }
            let enBit = enableBits[0];
            if (formalStmt.disableCond) {
                const disVec = synthExpr(formalStmt.disableCond, 1);
                const notDis = allocBits(1);
                emitWordCell(
                    '$logic_not',
                    { A_SIGNED: 0, A_WIDTH: disVec.bits.length, Y_WIDTH: 1 },
                    { A: 'input', Y: 'output' },
                    { A: disVec.bits, Y: notDis }
                );
                if (enBit === '1') {
                    enBit = notDis[0];
                } else {
                    const andEn = allocBits(1);
                    emitWordCell(
                        '$and',
                        { A_SIGNED: 0, B_SIGNED: 0, A_WIDTH: 1, B_WIDTH: 1, Y_WIDTH: 1 },
                        { A: 'input', B: 'input', Y: 'output' },
                        { A: [enBit], B: notDis, Y: andEn }
                    );
                    enBit = andEn[0];
                }
            }
            const cType = `$${formalStmt.formalKind}`; // $assert | $assume | $cover
            const nameHint = formalStmt.label ? `${formalStmt.label}` : `$formal$${formalStmt.formalKind}$line${formalStmt.line || 0}$${++autoId}`;
            emitWordCell(
                cType,
                {},
                { A: 'input', EN: 'input' },
                { A: [aBit], EN: [enBit] },
                nameHint
            );
        };

        // 2. Continuous `assign` statements
        for (const asgn of [...pendingInitAssigns, ...modAst.assigns]) {
            const dstBits = resolveLValueBits(asgn.lhs);
            const rhsVec = synthExpr(asgn.rhs, dstBits.length);
            const srcBits = coerceBitsToWidth(rhsVec, dstBits.length);
            aliasTargetToSource(dstBits, srcBits);
        }

        // 3. Top-level formal assertions / assumptions / covers
        for (const f of modAst.formals) {
            emitFormalCell(f, ['1']);
        }

        // Helper for procedural symbolic execution (`proc; opt` mux-tree builder!)
        // Maintains TWO separate environments per IEEE 1800 SystemVerilog:
        //   - `scheduled`: accumulated next-state bit-vectors (`=` and `<=`) for `$dff`/`$mux` merging
        //   - `blocking`:  ONLY in-block blocking `=` updates! Non-blocking `<=` updates NEVER enter `blocking`,
        //                  so subsequent `if`/`case` conditions and `<=` RHS expressions in the same `always_ff`
        //                  block always sample pre-clock-edge register `Q` / wire values!
        function executeProcTree(stmt, curEnv, enableBit = '1', blockingEnv = new Map()) {
            if (!stmt) return { scheduled: curEnv, blocking: blockingEnv };
            if (stmt.kind === 'block') {
                let sEnv = curEnv;
                let bEnv = blockingEnv;
                for (const sub of stmt.body) {
                    const res = executeProcTree(sub, sEnv, enableBit, bEnv);
                    sEnv = res.scheduled;
                    bEnv = res.blocking;
                }
                return { scheduled: sEnv, blocking: bEnv };
            }
            if (stmt.kind === 'formal') {
                emitFormalCell(stmt, [enableBit]);
                return { scheduled: curEnv, blocking: blockingEnv };
            }
            if (stmt.kind === 'proc_assign') {
                const rhsVec = synthExprWithOverrides(stmt.rhs, resolveLValueWidth(stmt.lhs), blockingEnv);
                const nextScheduled = new Map(curEnv);
                applyLValueUpdate(stmt.lhs, rhsVec, nextScheduled);
                let nextBlocking = blockingEnv;
                if (stmt.blocking) {
                    nextBlocking = new Map(blockingEnv);
                    applyLValueUpdate(stmt.lhs, rhsVec, nextBlocking);
                }
                return { scheduled: nextScheduled, blocking: nextBlocking };
            }
            if (stmt.kind === 'if') {
                const condVec = synthExprWithOverrides(stmt.cond, 1, blockingEnv);
                let sBit = condVec.bits[0];
                if (condVec.bits.length > 1) {
                    const red = allocBits(1);
                    emitWordCell(
                        '$reduce_bool',
                        { A_SIGNED: 0, A_WIDTH: condVec.bits.length, Y_WIDTH: 1 },
                        { A: 'input', Y: 'output' },
                        { A: condVec.bits, Y: red }
                    );
                    sBit = red[0];
                }
                const thenEn = combineEnable(enableBit, sBit, false);
                const elseEn = combineEnable(enableBit, sBit, true);
                const thenRes = executeProcTree(stmt.thenStmt, new Map(curEnv), thenEn, new Map(blockingEnv));
                const elseRes = stmt.elseStmt
                    ? executeProcTree(stmt.elseStmt, new Map(curEnv), elseEn, new Map(blockingEnv))
                    : { scheduled: new Map(curEnv), blocking: new Map(blockingEnv) };
                return {
                    scheduled: mergeProcEnvsWithMux(curEnv, thenRes.scheduled, elseRes.scheduled, sBit),
                    blocking: mergeProcEnvsWithMux(blockingEnv, thenRes.blocking, elseRes.blocking, sBit)
                };
            }
            if (stmt.kind === 'case') {
                const selVec = synthExprWithOverrides(stmt.selector, null, blockingEnv);
                // Build right-to-left `$mux` chain matching Verilog priority `case`
                let fallbackRes = stmt.defaultStmt
                    ? executeProcTree(stmt.defaultStmt, new Map(curEnv), enableBit, new Map(blockingEnv))
                    : { scheduled: new Map(curEnv), blocking: new Map(blockingEnv) };
                for (let idx = stmt.items.length - 1; idx >= 0; idx--) {
                    const item = stmt.items[idx];
                    let matchBit = null;
                    for (const pat of item.patterns) {
                        const patVec = synthExprWithOverrides(pat, selVec.bits.length, blockingEnv);
                        const eqBit = allocBits(1);
                        emitWordCell(
                            '$eq',
                            {
                                A_SIGNED: (selVec.signed && patVec.signed) ? 1 : 0,
                                B_SIGNED: (selVec.signed && patVec.signed) ? 1 : 0,
                                A_WIDTH: selVec.bits.length,
                                B_WIDTH: patVec.bits.length,
                                Y_WIDTH: 1
                            },
                            { A: 'input', B: 'input', Y: 'output' },
                            { A: selVec.bits, B: patVec.bits, Y: eqBit }
                        );
                        if (matchBit === null) {
                            matchBit = eqBit[0];
                        } else {
                            const orBit = allocBits(1);
                            emitWordCell(
                                '$or',
                                { A_SIGNED: 0, B_SIGNED: 0, A_WIDTH: 1, B_WIDTH: 1, Y_WIDTH: 1 },
                                { A: 'input', B: 'input', Y: 'output' },
                                { A: [matchBit], B: eqBit, Y: orBit }
                            );
                            matchBit = orBit[0];
                        }
                    }
                    const armEn = combineEnable(enableBit, matchBit, false);
                    const armRes = executeProcTree(item.stmt, new Map(curEnv), armEn, new Map(blockingEnv));
                    fallbackRes = {
                        scheduled: mergeProcEnvsWithMux(curEnv, armRes.scheduled, fallbackRes.scheduled, matchBit),
                        blocking: mergeProcEnvsWithMux(blockingEnv, armRes.blocking, fallbackRes.blocking, matchBit)
                    };
                }
                return fallbackRes;
            }
            throw new Error(`Unsupported procedural statement '${stmt.kind}'`);
        }

        function combineEnable(baseEn, condBit, invertCond) {
            let cBit = condBit;
            if (invertCond) {
                const inv = allocBits(1);
                emitWordCell(
                    '$logic_not',
                    { A_SIGNED: 0, A_WIDTH: 1, Y_WIDTH: 1 },
                    { A: 'input', Y: 'output' },
                    { A: [condBit], Y: inv }
                );
                cBit = inv[0];
            }
            if (baseEn === '1') return cBit;
            const out = allocBits(1);
            emitWordCell(
                '$and',
                { A_SIGNED: 0, B_SIGNED: 0, A_WIDTH: 1, B_WIDTH: 1, Y_WIDTH: 1 },
                { A: 'input', B: 'input', Y: 'output' },
                { A: [baseEn], B: [cBit], Y: out }
            );
            return out[0];
        }

        function resolveLValueWidth(lhs) {
            if (lhs.kind === 'id') {
                return (signals.get(lhs.name) || ensureSignal(lhs.name, { width: 1 })).width;
            }
            if (lhs.kind === 'bit_select') return 1;
            if (lhs.kind === 'part_select') {
                const msb = Number(evalConstVerilogExpr(lhs.msb, paramEnv));
                const lsb = Number(evalConstVerilogExpr(lhs.lsb, paramEnv));
                return Math.abs(msb - lsb) + 1;
            }
            if (lhs.kind === 'concat') {
                return lhs.items.reduce((acc, x) => acc + resolveLValueWidth(x), 0);
            }
            return 1;
        }

        function applyLValueUpdate(lhs, rhsVec, envMap) {
            const w = resolveLValueWidth(lhs);
            const srcBits = coerceBitsToWidth(rhsVec, w);
            if (lhs.kind === 'id') {
                envMap.set(lhs.name, srcBits);
                return;
            }
            if (lhs.kind === 'bit_select' && lhs.target.kind === 'id') {
                const sig = signals.get(lhs.target.name);
                const cur = [...(envMap.get(sig.name) || sig.bits)];
                const idx = Number(evalConstVerilogExpr(lhs.index, paramEnv)) - sig.offset;
                if (idx >= 0 && idx < cur.length) cur[idx] = srcBits[0];
                envMap.set(sig.name, cur);
                return;
            }
            if (lhs.kind === 'part_select' && lhs.target.kind === 'id') {
                const sig = signals.get(lhs.target.name);
                const cur = [...(envMap.get(sig.name) || sig.bits)];
                const msb = Number(evalConstVerilogExpr(lhs.msb, paramEnv));
                const lsb = Number(evalConstVerilogExpr(lhs.lsb, paramEnv));
                const lo = Math.min(msb, lsb) - sig.offset;
                for (let k = 0; k < srcBits.length; k++) {
                    if (lo + k >= 0 && lo + k < cur.length) cur[lo + k] = srcBits[k];
                }
                envMap.set(sig.name, cur);
                return;
            }
            if (lhs.kind === 'concat') {
                let cursor = 0;
                for (let i = lhs.items.length - 1; i >= 0; i--) {
                    const subW = resolveLValueWidth(lhs.items[i]);
                    applyLValueUpdate(lhs.items[i], { bits: srcBits.slice(cursor, cursor + subW), signed: false }, envMap);
                    cursor += subW;
                }
                return;
            }
            throw new Error(`Unsupported procedural LValue '${lhs.kind}'`);
        }

        function synthExprWithOverrides(node, contextWidth, envMap) {
            if (!envMap || envMap.size === 0) return synthExpr(node, contextWidth);
            // Temporarily swap signal bits for overridden procedural variables
            const saved = [];
            for (const [sName, overrideBits] of envMap.entries()) {
                const sig = signals.get(sName);
                if (sig) {
                    saved.push([sig, sig.bits]);
                    sig.bits = overrideBits;
                }
            }
            try {
                return synthExpr(node, contextWidth);
            } finally {
                for (const [sig, origBits] of saved) {
                    sig.bits = origBits;
                }
            }
        }

        function mergeProcEnvsWithMux(baseEnv, thenEnv, elseEnv, sBit) {
            const touched = new Set([...thenEnv.keys(), ...elseEnv.keys()]);
            const merged = new Map(baseEnv);
            for (const sName of touched) {
                const sig = signals.get(sName);
                const defBits = baseEnv.get(sName) || sig.bits;
                const tBits = thenEnv.get(sName) || defBits;
                const fBits = elseEnv.get(sName) || defBits;
                const same = tBits.length === fBits.length && tBits.every((b, idx) => b === fBits[idx]);
                if (same) {
                    merged.set(sName, tBits);
                    continue;
                }
                const yBits = allocBits(sig.width);
                emitWordCell(
                    '$mux',
                    { WIDTH: sig.width },
                    { A: 'input', B: 'input', S: 'input', Y: 'output' },
                    { A: fBits, B: tBits, S: [sBit], Y: yBits }
                );
                addTempNet(yBits, sig.signed);
                merged.set(sName, yBits);
            }
            return merged;
        }

        const isConstBitVector = (bits) => bits.every((b) => typeof b === 'string');
        const bitsToBinaryParam = (bits) => {
            // Yosys ARST_VALUE / SRST_VALUE are MSB-first binary strings
            return bits.slice().reverse().map((b) => (b === '1' ? '1' : '0')).join('');
        };

        // 4. Elaborate `always` / `always_comb` / `always_ff` blocks (`proc; opt`)
        for (const blk of modAst.alwaysBlocks) {
            if (blk.sensitivity.kind === 'comb') {
                const finalEnv = executeProcTree(blk.body, new Map(), '1').scheduled;
                for (const [sName, drivenBits] of finalEnv.entries()) {
                    const sig = signals.get(sName);
                    aliasTargetToSource(sig.bits, drivenBits);
                }
                continue;
            }

            // Sequential `always @(posedge clk [or posedge rst])`
            const triggers = blk.sensitivity.triggers;
            const clkTrig = triggers[0];
            const clkSig = signals.get(clkTrig.signal) || ensureSignal(clkTrig.signal, { width: 1 });
            const clkPol = clkTrig.edge === 'negedge' ? 0 : 1;

            // Detect async or sync reset pattern: `if (rst) ... else ...` or `if (!rst_n) ... else ...`
            const unwrapSingleIf = (st) => {
                if (!st) return null;
                if (st.kind === 'if') return st;
                if (st.kind === 'block' && st.body.length === 1 && st.body[0].kind === 'if') return st.body[0];
                return null;
            };
            const topIf = unwrapSingleIf(blk.body);

            if (triggers.length >= 2 && topIf && topIf.elseStmt) {
                // Async reset `$adff`
                const rstTrig = triggers[1];
                const rstSig = signals.get(rstTrig.signal) || ensureSignal(rstTrig.signal, { width: 1 });
                const arstPol = rstTrig.edge === 'negedge' ? 0 : 1;
                const rstEnv = executeProcTree(topIf.thenStmt, new Map(), '1').scheduled;
                const activeEnv = executeProcTree(topIf.elseStmt, new Map(), '1').scheduled;
                const allRegs = new Set([...rstEnv.keys(), ...activeEnv.keys()]);
                for (const sName of allRegs) {
                    const sig = signals.get(sName);
                    const rBits = rstEnv.get(sName) || Array(sig.width).fill('0');
                    const dBits = activeEnv.get(sName) || sig.bits;
                    if (isConstBitVector(rBits)) {
                        const cName = `$procdff$${sName}$${++autoId}`;
                        cells[cName] = {
                            hide_name: 1,
                            type: '$adff',
                            parameters: {
                                WIDTH: encodeYosysParamBinary(sig.width, 32),
                                CLK_POLARITY: encodeYosysParamBinary(clkPol, 32),
                                ARST_POLARITY: encodeYosysParamBinary(arstPol, 32),
                                ARST_VALUE: bitsToBinaryParam(rBits)
                            },
                            attributes: {},
                            port_directions: { CLK: 'input', ARST: 'input', D: 'input', Q: 'output' },
                            connections: { CLK: [clkSig.bits[0]], ARST: [rstSig.bits[0]], D: dBits, Q: [...sig.bits] }
                        };
                    } else {
                        // Fallback when reset value is dynamic
                        const muxD = allocBits(sig.width);
                        emitWordCell(
                            '$mux',
                            { WIDTH: sig.width },
                            { A: 'input', B: 'input', S: 'input', Y: 'output' },
                            { A: dBits, B: rBits, S: [rstSig.bits[0]], Y: muxD }
                        );
                        emitWordCell(
                            '$dff',
                            { WIDTH: sig.width, CLK_POLARITY: clkPol },
                            { CLK: 'input', D: 'input', Q: 'output' },
                            { CLK: [clkSig.bits[0]], D: muxD, Q: [...sig.bits] },
                            `$procdff$${sName}$${++autoId}`
                        );
                    }
                }
                continue;
            }

            // Check for synchronous constant reset pattern (`if (rst)` or `if (!rst_n)`) -> `$sdff`!
            let emittedSdff = false;
            if (triggers.length === 1 && topIf && topIf.elseStmt) {
                let srstSig = null;
                let srstPol = 1;
                if (topIf.cond.kind === 'id' && signals.has(topIf.cond.name)) {
                    const cand = signals.get(topIf.cond.name);
                    if (cand.width === 1 && /rst|reset|clr/i.test(cand.name)) {
                        srstSig = cand;
                        srstPol = 1;
                    }
                } else if (
                    topIf.cond.kind === 'unary' &&
                    (topIf.cond.op === '!' || topIf.cond.op === '~') &&
                    topIf.cond.arg.kind === 'id' &&
                    signals.has(topIf.cond.arg.name)
                ) {
                    const cand = signals.get(topIf.cond.arg.name);
                    if (cand.width === 1 && /rst|reset|clr/i.test(cand.name)) {
                        srstSig = cand;
                        srstPol = 0;
                    }
                }
                if (srstSig) {
                    const rstEnv = executeProcTree(topIf.thenStmt, new Map(), '1').scheduled;
                    const allConstReset = rstEnv.size > 0 && [...rstEnv.values()].every(isConstBitVector);
                    if (allConstReset) {
                        const activeEnv = executeProcTree(topIf.elseStmt, new Map(), '1').scheduled;
                        const allRegs = new Set([...rstEnv.keys(), ...activeEnv.keys()]);
                        for (const sName of allRegs) {
                            const sig = signals.get(sName);
                            const rBits = rstEnv.get(sName) || Array(sig.width).fill('0');
                            const dBits = activeEnv.get(sName) || sig.bits;
                            const cName = `$procdff$${sName}$${++autoId}`;
                            cells[cName] = {
                                hide_name: 1,
                                type: '$sdff',
                                parameters: {
                                    WIDTH: encodeYosysParamBinary(sig.width, 32),
                                    CLK_POLARITY: encodeYosysParamBinary(clkPol, 32),
                                    SRST_POLARITY: encodeYosysParamBinary(srstPol, 32),
                                    SRST_VALUE: bitsToBinaryParam(rBits)
                                },
                                attributes: {},
                                port_directions: { CLK: 'input', SRST: 'input', D: 'input', Q: 'output' },
                                connections: {
                                    CLK: [clkSig.bits[0]],
                                    SRST: [srstSig.bits[0]],
                                    D: dBits,
                                    Q: [...sig.bits]
                                }
                            };
                        }
                        emittedSdff = true;
                    }
                }
            }

            if (!emittedSdff) {
                const nextEnv = executeProcTree(blk.body, new Map(), '1').scheduled;
                for (const [sName, dBits] of nextEnv.entries()) {
                    const sig = signals.get(sName);
                    emitWordCell(
                        '$dff',
                        { WIDTH: sig.width, CLK_POLARITY: clkPol },
                        { CLK: 'input', D: 'input', Q: 'output' },
                        { CLK: [clkSig.bits[0]], D: dBits, Q: [...sig.bits] },
                        `$procdff$${sName}$${++autoId}`
                    );
                }
            }
        }

        // 5. Hierarchical submodule instances (preserved cleanly as Yosys submodule cells!)
        for (const inst of modAst.instances) {
            const subAst = astByName.get(inst.moduleType);
            let targetModName = inst.moduleType;
            let subModJson = null;

            if (subAst) {
                const subOverrides = new Map();
                const suffixParts = [];
                for (const ov of inst.paramOverrides) {
                    const val = evalConstVerilogExpr(ov.expr, paramEnv);
                    const key = ov.name !== undefined ? ov.name : ov.index;
                    subOverrides.set(key, val);
                    suffixParts.push(`${key}=${val}`);
                }
                if (suffixParts.length > 0) {
                    // Specialize parameterized module variant if overrides differ from defaults
                    const defProbe = elaborateModule(subAst, new Map(), subAst.name);
                    let differs = false;
                    for (const [k, v] of subOverrides.entries()) {
                        const pName = typeof k === 'number' ? subAst.parameters[k]?.name : k;
                        const defRaw = defProbe.parameter_default_values?.[pName];
                        if (defRaw === undefined || BigInt(decodeYosysParamValue(defRaw)) !== v) {
                            differs = true;
                            break;
                        }
                    }
                    if (differs) {
                        targetModName = `$paramod\\${subAst.name}\\${suffixParts.join('\\')}`;
                        subModJson = elaborateModule(subAst, subOverrides, targetModName);
                    } else {
                        subModJson = defProbe;
                    }
                } else {
                    subModJson = elaborateModule(subAst, new Map(), subAst.name);
                }
            }

            const portDirs = {};
            const conns = {};
            const subPortList = subAst ? subAst.ports.map((p) => p.name) : [];

            for (const c of inst.connections) {
                const pName = c.portName || subPortList[c.portIndex];
                const subPortDef = subModJson?.ports?.[pName];
                const pDir = subPortDef?.direction || 'input';
                const pWidth = subPortDef ? subPortDef.bits.length : 1;
                portDirs[pName] = pDir;

                if (!c.expr) {
                    conns[pName] = allocBits(pWidth);
                    continue;
                }
                if (pDir === 'output' || pDir === 'inout') {
                    const lhsBits = resolveLValueBits(c.expr);
                    conns[pName] = lhsBits.length === pWidth
                        ? lhsBits
                        : [...lhsBits, ...allocBits(Math.max(0, pWidth - lhsBits.length))].slice(0, pWidth);
                } else {
                    const rhsVec = synthExpr(c.expr, pWidth);
                    conns[pName] = coerceBitsToWidth(rhsVec, pWidth);
                }
            }

            const encInstParams = {};
            for (const ov of inst.paramOverrides) {
                const pName = ov.name !== undefined ? ov.name : `P${ov.index}`;
                encInstParams[pName] = encodeYosysParamBinary(evalConstVerilogExpr(ov.expr, paramEnv), 32);
            }

            cells[inst.instanceName] = {
                hide_name: 0,
                type: targetModName,
                parameters: encInstParams,
                attributes: {},
                port_directions: portDirs,
                connections: conns
            };
        }

        // 6. Collapse wire aliases cleanly (matching Yosys `opt_clean` wire sharing!)
        const resolveAliasBit = (b) => {
            let cur = b;
            let guard = 0;
            while (typeof cur === 'number' && bitAliasRemap.has(cur) && guard++ < 256) {
                cur = bitAliasRemap.get(cur);
            }
            return cur;
        };

        for (const sig of signals.values()) {
            sig.bits = sig.bits.map(resolveAliasBit);
            if (sig.direction) {
                portsOut[sig.name] = {
                    direction: sig.direction,
                    bits: [...sig.bits],
                    ...(sig.offset !== 0 ? { offset: sig.offset } : {}),
                    ...(sig.upto ? { upto: 1 } : {}),
                    ...(sig.signed ? { signed: 1 } : {})
                };
            }
            netnamesOut[sig.name] = {
                hide_name: sig.hideName ? 1 : 0,
                bits: [...sig.bits],
                attributes: {},
                ...(sig.offset !== 0 ? { offset: sig.offset } : {}),
                ...(sig.upto ? { upto: 1 } : {}),
                ...(sig.signed ? { signed: 1 } : {})
            };
        }
        for (const c of Object.values(cells)) {
            for (const [cp, cpBits] of Object.entries(c.connections)) {
                c.connections[cp] = cpBits.map(resolveAliasBit);
            }
        }
        for (const nn of Object.values(netnamesOut)) {
            nn.bits = nn.bits.map(resolveAliasBit);
        }

        const modObj = {
            attributes: emittedName === resolvedTop ? { top: encodeYosysParamBinary(1, 32) } : {},
            ...(Object.keys(paramDefaultsOut).length > 0 ? { parameter_default_values: paramDefaultsOut } : {}),
            ports: portsOut,
            cells,
            memories: {},
            netnames: netnamesOut
        };
        emittedModules[emittedName] = modObj;
        return modObj;
    }

    elaborateModule(astByName.get(resolvedTop), new Map(), resolvedTop);

    return {
        creator: YOSYS_EMULATOR_CREATOR,
        modules: emittedModules
    };
}

// ---------------------------------------------------------------------------
// 6. Hierarchical Tile Incidence Graph Extractor (`G_T = (V_T, E_T, w)`) & Cutwidth
// ---------------------------------------------------------------------------

/**
 * Computes the exact Seam Cutwidth `cw(pi)` of a `TileGraph` under linear tile order `order`:
 *
 *   `cw(pi) = max_{1 <= k < M} sum_{(u, v) in E_T : pi(u) <= k < pi(v)} w(u, v)`
 */
export function computeSeamCutwidth(tileGraph, order = null) {
    const tiles = tileGraph?.tiles || [];
    const M = tiles.length;
    if (M <= 1) {
        return { cutwidth: 0, maxCutStep: 0, profile: [], order: tiles.map((t) => t.id) };
    }

    const tileIds = order
        ? order.map((item) => (typeof item === 'number' ? tiles[item].id : String(item)))
        : tiles.map((t) => t.id);

    const posById = new Map();
    for (let i = 0; i < tileIds.length; i++) {
        posById.set(tileIds[i], i);
    }

    const diff = new Int32Array(M);
    for (const edge of (tileGraph.edges || [])) {
        const pu = posById.get(edge.u);
        const pv = posById.get(edge.v);
        if (pu === undefined || pv === undefined || pu === pv) continue;
        const lo = Math.min(pu, pv);
        const hi = Math.max(pu, pv);
        const w = edge.weight | 0;
        diff[lo] += w;
        diff[hi] -= w;
    }

    const profile = [];
    let running = 0;
    let maxCw = 0;
    let maxStep = 0;
    for (let k = 0; k < M - 1; k++) {
        running += diff[k];
        profile.push(running);
        if (running > maxCw) {
            maxCw = running;
            maxStep = k + 1;
        }
    }

    return {
        cutwidth: maxCw,
        maxCutStep: maxStep,
        profile,
        order: tileIds
    };
}

function summarizeWordLevelCells(cellList) {
    const counts = {};
    let wordLevelCellCount = 0;
    let bitBlastedPrimitiveGateCount = 0;
    for (const c of cellList) {
        counts[c.type] = (counts[c.type] || 0) + 1;
        if (c.isWordLevelInternal || c.isSubmodule) {
            wordLevelCellCount++;
        } else if (c.type.startsWith('$_')) {
            bitBlastedPrimitiveGateCount++;
        }
    }
    return { counts, wordLevelCellCount, bitBlastedPrimitiveGateCount };
}

/**
 * Extracts a canonical Hierarchical Tile Incidence Graph `G_T = (V_T, E_T, w)` from a parsed or raw
 * Yosys JSON design:
 *   - Submodule cell instances inside `topModule` become sealed hierarchical module tiles
 *     (preserving internal word-level `$mul`, `$add`, `$mux`, `$dff`, `$assert`, `$assume` intact!).
 *   - Top-level datapath cones / sequential stages / formal blocks inside `topModule` are lifted
 *     into typed word-level tiles (either grouped by driven register/output cone or per functional stage).
 *   - Seam edges `(u, v) in E_T` carry exact bit-width weights `w(u, v)` equal to the number of
 *     shared signal bit IDs crossing between tile `u` and tile `v`.
 */
export function extractTileGraphFromYosysJson(yosysJson, {
    topModule = null,
    partitionTopCones = true
} = {}) {
    const parsed = yosysJson?.format === YOSYS_FRONTEND_FORMAT
        ? yosysJson
        : parseYosysJson(yosysJson, { topModule });
    const topName = topModule || parsed.topModule;
    const topMod = parsed.modules[topName];
    if (!topMod) {
        throw new Error(`Top module '${topName}' not found in Yosys JSON`);
    }

    // Map bit IDs in topMod to best human-readable net names + signed metadata
    const netMetaByBitsKey = new Map();
    const bitToNetName = new Map();
    for (const nn of Object.values(topMod.netnames)) {
        const key = nn.bits.join(',');
        if (!netMetaByBitsKey.has(key) || !nn.hideName) {
            netMetaByBitsKey.set(key, nn);
        }
        for (let i = 0; i < nn.bits.length; i++) {
            const b = nn.bits[i];
            if (typeof b === 'number' && (!bitToNetName.has(b) || !nn.hideName)) {
                bitToNetName.set(b, nn.bits.length === 1 ? nn.name : `${nn.name}[${i + nn.offset}]`);
            }
        }
    }

    const tiles = [];

    // 1. Lift every hierarchical submodule instance into a sealed Tile
    const topCells = Object.values(topMod.cells);
    const submoduleCells = topCells.filter((c) => c.isSubmodule);
    const localCells = topCells.filter((c) => !c.isSubmodule);

    function collectRecursiveModuleContents(modName) {
        const mod = parsed.modules[modName];
        if (!mod) return { cells: [], stateRegisters: [], formalObligations: [] };
        const allCells = [];
        const regs = [];
        const formals = [];
        for (const c of Object.values(mod.cells)) {
            allCells.push(c);
            if (c.isSequential) {
                regs.push({
                    name: c.name,
                    type: c.type,
                    width: (c.connections.Q || []).length,
                    qBits: [...(c.connections.Q || [])],
                    dBits: [...(c.connections.D || [])]
                });
            }
            if (c.isFormal) {
                formals.push({
                    name: c.name,
                    kind: c.type,
                    aBits: [...(c.connections.A || [])],
                    enBits: [...(c.connections.EN || [])]
                });
            }
            if (c.isSubmodule) {
                const sub = collectRecursiveModuleContents(c.type);
                allCells.push(...sub.cells);
                regs.push(...sub.stateRegisters);
                formals.push(...sub.formalObligations);
            }
        }
        return { cells: allCells, stateRegisters: regs, formalObligations: formals };
    }

    for (const subCell of submoduleCells) {
        const subMod = parsed.modules[subCell.type];
        const inputs = [];
        const outputs = [];
        for (const [pName, connBits] of Object.entries(subCell.connections)) {
            const dir = subCell.portDirections[pName] || subMod?.ports?.[pName]?.direction || 'input';
            const signed = Boolean(subMod?.ports?.[pName]?.signed);
            const bitIds = connBits.filter((b) => typeof b === 'number');
            const portDesc = {
                name: pName,
                direction: dir,
                width: connBits.length,
                signed,
                bits: [...connBits],
                bitIds
            };
            if (dir === 'output') outputs.push(portDesc);
            else if (dir === 'inout') { inputs.push(portDesc); outputs.push(portDesc); }
            else inputs.push(portDesc);
        }
        const deep = collectRecursiveModuleContents(subCell.type);
        const summary = summarizeWordLevelCells(deep.cells);
        tiles.push({
            id: `tile:${subCell.name}`,
            name: subCell.name,
            kind: 'submodule_tile',
            moduleType: subCell.type,
            instanceName: subCell.name,
            inputs,
            outputs,
            inputBitWidth: inputs.reduce((s, p) => s + p.width, 0),
            outputBitWidth: outputs.reduce((s, p) => s + p.width, 0),
            cells: deep.cells,
            cellTypeCounts: summary.counts,
            wordLevelCellCount: summary.wordLevelCellCount,
            bitBlastedPrimitiveGateCount: summary.bitBlastedPrimitiveGateCount,
            stateRegisters: deep.stateRegisters,
            formalObligations: deep.formalObligations
        });
    }

    // 2. Partition remaining top-level cells into functional cone tiles (or a single top glue tile)
    if (localCells.length > 0) {
        const groups = [];
        if (!partitionTopCones || submoduleCells.length === 0 && localCells.length <= 2) {
            groups.push({ id: `tile:${topName}$core`, name: `${topName}$core`, kind: 'top_datapath_tile', cells: localCells });
        } else {
            // Group combinational cones into their sink sequential register / formal obligation / output port
            const driverOfBit = new Map();
            for (const c of localCells) {
                if (c.isSequential) continue;
                for (const [pName, bits] of Object.entries(c.connections)) {
                    if (c.portDirections[pName] === 'output') {
                        for (const b of bits) {
                            if (typeof b === 'number') driverOfBit.set(b, c);
                        }
                    }
                }
            }

            const assigned = new Set();
            const traceCombCone = (seedBits) => {
                const cone = [];
                const stack = [...seedBits.filter((b) => typeof b === 'number')];
                while (stack.length > 0) {
                    const b = stack.pop();
                    const drv = driverOfBit.get(b);
                    if (drv && !assigned.has(drv.name)) {
                        assigned.add(drv.name);
                        cone.push(drv);
                        for (const [pName, inBits] of Object.entries(drv.connections)) {
                            if (drv.portDirections[pName] !== 'output') {
                                for (const ib of inBits) {
                                    if (typeof ib === 'number') stack.push(ib);
                                }
                            }
                        }
                    }
                }
                return cone;
            };

            // Sequential state register cones
            for (const seqCell of localCells.filter((c) => c.isSequential)) {
                assigned.add(seqCell.name);
                const qBits = seqCell.connections.Q || [];
                const qMeta = netMetaByBitsKey.get(qBits.join(','));
                const regLabel = qMeta ? qMeta.name : seqCell.name;
                const dCone = traceCombCone(seqCell.connections.D || []);
                groups.push({
                    id: `tile:${topName}$reg_${regLabel}`,
                    name: `${topName}$reg_${regLabel}`,
                    kind: 'sequential_cone_tile',
                    cells: [...dCone.reverse(), seqCell]
                });
            }

            // Formal verification obligation tile (`$assert` / `$assume` / `$cover` + exclusive predicate cone)
            const formalCells = localCells.filter((c) => c.isFormal);
            if (formalCells.length > 0) {
                const fSeeds = [];
                for (const fc of formalCells) {
                    assigned.add(fc.name);
                    fSeeds.push(...(fc.connections.A || []), ...(fc.connections.EN || []));
                }
                const fCone = traceCombCone(fSeeds);
                groups.push({
                    id: `tile:${topName}$formal`,
                    name: `${topName}$formal`,
                    kind: 'formal_obligation_tile',
                    cells: [...fCone.reverse(), ...formalCells]
                });
            }

            // Remaining unassigned top-level combinational glue / output muxes
            const leftover = localCells.filter((c) => !assigned.has(c.name));
            if (leftover.length > 0) {
                groups.push({
                    id: `tile:${topName}$comb`,
                    name: `${topName}$comb`,
                    kind: 'combinational_cone_tile',
                    cells: leftover
                });
            }
        }

        for (const grp of groups) {
            const internalOutBits = new Set();
            const internalInBits = new Set();
            for (const c of grp.cells) {
                for (const [pName, bits] of Object.entries(c.connections)) {
                    const dir = c.portDirections[pName] || 'input';
                    for (const b of bits) {
                        if (typeof b !== 'number') continue;
                        if (dir === 'output') internalOutBits.add(b);
                        else internalInBits.add(b);
                    }
                }
            }

            // External inputs to this tile = bits read by cells in grp that are NOT produced inside grp
            // (except sequential feedback where a `$dff` Q feeds its own D cone; those remain internal unless read outside)
            const extInBitSet = new Set();
            for (const b of internalInBits) {
                if (!internalOutBits.has(b)) extInBitSet.add(b);
            }

            // External outputs from this tile = bits produced inside grp that either drive a top output port
            // or are consumed by another tile / cell outside grp
            const topOutputBits = new Set();
            for (const p of Object.values(topMod.ports)) {
                if (p.direction === 'output' || p.direction === 'inout') {
                    for (const b of p.bits) if (typeof b === 'number') topOutputBits.add(b);
                }
            }
            const otherReadBits = new Set();
            for (const c of topCells) {
                if (grp.cells.includes(c)) continue;
                for (const [pName, bits] of Object.entries(c.connections)) {
                    if ((c.portDirections[pName] || 'input') !== 'output') {
                        for (const b of bits) if (typeof b === 'number') otherReadBits.add(b);
                    }
                }
            }
            const extOutBitSet = new Set();
            for (const b of internalOutBits) {
                if (topOutputBits.has(b) || otherReadBits.has(b)) extOutBitSet.add(b);
            }

            const packBitsIntoTypedPorts = (bitSet, direction) => {
                const remaining = new Set(bitSet);
                const ports = [];
                // Group matching full named buses first
                for (const nn of Object.values(topMod.netnames)) {
                    if (nn.hideName || nn.bits.length === 0) continue;
                    const numBits = nn.bits.filter((b) => typeof b === 'number');
                    if (numBits.length > 0 && numBits.every((b) => remaining.has(b))) {
                        numBits.forEach((b) => remaining.delete(b));
                        ports.push({
                            name: nn.name,
                            direction,
                            width: nn.bits.length,
                            signed: Boolean(nn.signed),
                            bits: [...nn.bits],
                            bitIds: numBits
                        });
                    }
                }
                for (const b of [...remaining].sort((x, y) => x - y)) {
                    ports.push({
                        name: bitToNetName.get(b) || `bit_${b}`,
                        direction,
                        width: 1,
                        signed: false,
                        bits: [b],
                        bitIds: [b]
                    });
                }
                return ports;
            };

            const inputs = packBitsIntoTypedPorts(extInBitSet, 'input');
            const outputs = packBitsIntoTypedPorts(extOutBitSet, 'output');
            const stateRegisters = grp.cells.filter((c) => c.isSequential).map((c) => ({
                name: c.name,
                type: c.type,
                width: (c.connections.Q || []).length,
                qBits: [...(c.connections.Q || [])],
                dBits: [...(c.connections.D || [])]
            }));
            const formalObligations = grp.cells.filter((c) => c.isFormal).map((c) => ({
                name: c.name,
                kind: c.type,
                aBits: [...(c.connections.A || [])],
                enBits: [...(c.connections.EN || [])]
            }));
            const summary = summarizeWordLevelCells(grp.cells);

            tiles.push({
                id: grp.id,
                name: grp.name,
                kind: grp.kind,
                moduleType: topName,
                instanceName: grp.name,
                inputs,
                outputs,
                inputBitWidth: inputs.reduce((s, p) => s + p.width, 0),
                outputBitWidth: outputs.reduce((s, p) => s + p.width, 0),
                cells: grp.cells,
                cellTypeCounts: summary.counts,
                wordLevelCellCount: summary.wordLevelCellCount,
                bitBlastedPrimitiveGateCount: summary.bitBlastedPrimitiveGateCount,
                stateRegisters,
                formalObligations
            });
        }
    }

    // 3. Construct Weighted Seam Edges `E_T` from shared wire bit IDs between tiles `u` and `v`
    const tileTouchBits = tiles.map((tile) => {
        const outSet = new Set();
        const inSet = new Set();
        for (const p of tile.outputs) p.bitIds.forEach((b) => outSet.add(b));
        for (const p of tile.inputs) p.bitIds.forEach((b) => inSet.add(b));
        return { outSet, inSet };
    });

    const edges = [];
    for (let i = 0; i < tiles.length; i++) {
        for (let j = i + 1; j < tiles.length; j++) {
            const shared = new Set();
            const dirIJ = [];
            const dirJI = [];
            for (const b of tileTouchBits[i].outSet) {
                if (tileTouchBits[j].inSet.has(b)) {
                    shared.add(b);
                    dirIJ.push(b);
                }
            }
            for (const b of tileTouchBits[j].outSet) {
                if (tileTouchBits[i].inSet.has(b)) {
                    shared.add(b);
                    dirJI.push(b);
                }
            }
            if (shared.size > 0) {
                const sharedBitIds = [...shared].sort((a, b) => a - b);
                edges.push({
                    u: tiles[i].id,
                    v: tiles[j].id,
                    uIndex: i,
                    vIndex: j,
                    weight: sharedBitIds.length,
                    sharedBitIds,
                    sharedNets: [...new Set(sharedBitIds.map((b) => (bitToNetName.get(b) || `bit_${b}`).replace(/\[\d+\]$/, '')))],
                    directedForwardWidth: dirIJ.length,
                    directedBackwardWidth: dirJI.length
                });
            }
        }
    }

    const aggregateCounts = {};
    let totalWordCells = 0;
    let totalBitBlastedGates = 0;
    let totalStateRegisters = 0;
    let totalFormalObligations = 0;

    for (const t of tiles) {
        totalWordCells += t.wordLevelCellCount;
        totalBitBlastedGates += t.bitBlastedPrimitiveGateCount;
        totalStateRegisters += t.stateRegisters.length;
        totalFormalObligations += t.formalObligations.length;
        for (const [k, cnt] of Object.entries(t.cellTypeCounts)) {
            aggregateCounts[k] = (aggregateCounts[k] || 0) + cnt;
        }
    }

    const graph = {
        format: YOSYS_TILE_GRAPH_FORMAT,
        topModule: topName,
        tiles,
        edges,
        stats: {
            tileCount: tiles.length,
            seamEdgeCount: edges.length,
            totalSeamBitWidth: edges.reduce((s, e) => s + e.weight, 0),
            totalWordLevelCells: totalWordCells,
            totalBitBlastedPrimitiveGates: totalBitBlastedGates,
            totalStateRegisters,
            totalFormalObligations,
            cellTypeCounts: aggregateCounts
        }
    };
    graph.naturalCutwidth = computeSeamCutwidth(graph);
    return graph;
}

// ---------------------------------------------------------------------------
// 7. Exact Cycle-Accurate BigInt Word-Level RTL Simulator + `.vcd` Generator
// ---------------------------------------------------------------------------

function wordToBitChars(word) {
    const arr = new Array(word.width);
    for (let i = 0; i < word.width; i++) {
        const bit = 1n << BigInt(i);
        if ((word.xzMask & bit) !== 0n) arr[i] = 'x';
        else arr[i] = (word.value & bit) !== 0n ? '1' : '0';
    }
    return arr;
}

function readWordFromBitMap(bitsSpec, bitMap) {
    let val = 0n;
    let xzm = 0n;
    for (let i = 0; i < bitsSpec.length; i++) {
        const b = bitsSpec[i];
        let ch;
        if (typeof b === 'string') {
            ch = b;
        } else {
            ch = bitMap.get(b) ?? 'x';
        }
        const bit = 1n << BigInt(i);
        if (ch === '1') val |= bit;
        else if (ch !== '0') xzm |= bit;
    }
    return { value: val, xzMask: xzm, width: bitsSpec.length };
}

function writeWordToBitMap(bitsSpec, word, bitMap) {
    let changed = false;
    const chars = wordToBitChars(word);
    for (let i = 0; i < bitsSpec.length; i++) {
        const b = bitsSpec[i];
        if (typeof b !== 'number') continue;
        const nextCh = i < chars.length ? chars[i] : '0';
        if (bitMap.get(b) !== nextCh) {
            bitMap.set(b, nextCh);
            changed = true;
        }
    }
    return changed;
}

function coerceStimulusToWord(rawVal, width) {
    if (rawVal === undefined || rawVal === null) return makeWord(0n, width, 0n);
    if (typeof rawVal === 'bigint') return makeWord(rawVal, width, 0n);
    if (typeof rawVal === 'number') return makeWord(BigInt(Math.trunc(rawVal)), width, 0n);
    if (typeof rawVal === 'boolean') return makeWord(rawVal ? 1n : 0n, width, 0n);
    if (typeof rawVal === 'string') {
        const clean = rawVal.trim().replace(/^0b/i, '').replace(/_/g, '');
        if (/^[01xzXZ]+$/.test(clean)) {
            let val = 0n;
            let xzm = 0n;
            for (let i = 0; i < width; i++) {
                const pos = clean.length - 1 - i;
                const ch = pos >= 0 ? clean[pos].toLowerCase() : '0';
                if (ch === '1') val |= (1n << BigInt(i));
                else if (ch === 'x' || ch === 'z') xzm |= (1n << BigInt(i));
            }
            return makeWord(val, width, xzm);
        }
        return makeWord(BigInt(rawVal), width, 0n);
    }
    if (typeof rawVal === 'object' && typeof rawVal.value === 'bigint') {
        return makeWord(rawVal.value, width, rawVal.xzMask ?? 0n);
    }
    return makeWord(0n, width, 0n);
}

function formatWordResult(word, signed = false) {
    if (word.xzMask !== 0n) {
        const chars = wordToBitChars(word);
        return chars.reverse().join('');
    }
    return signed ? wordToSignedBigInt(word) : word.value;
}

/**
 * Exact cycle-accurate BigInt word-level RTL simulator over a Pre-`techmap` Yosys JSON design.
 *
 * Supports:
 *   - 4-state (`'0'`, `'1'`, `'x'`, `'z'`) and exact arbitrary-width 2-state `BigInt` buses
 *   - Hierarchical submodule instances (with recursive state preservation across cycles)
 *   - Topological AIG `"models"` cells
 *   - Sequential `$dff`, `$adff`, `$sdff`, `$dffsr`, `$dlatch` (both explicit CLK toggle traces and
 *     implicit synchronous clock-tick stimulus cycles where `clk` is auto-pulsed!)
 *   - Formal `$assert`, `$assume`, `$cover` tracking (`assertionsPassed`, `assertionFailures`, `coverHits`)
 *   - Optional IEEE-1364 `.vcd` waveform output (`emitVcd: true`)
 */
export function simulateYosysModuleCycles(yosysJson, stimulusCycles = [], {
    topModule = null,
    initialRegs = {},
    defaultRegInit = 0n,
    autoClock = true,
    clockPort = null,
    emitVcd = false
} = {}) {
    const parsed = yosysJson?.format === YOSYS_FRONTEND_FORMAT
        ? yosysJson
        : parseYosysJson(yosysJson, { topModule });
    const topName = topModule || parsed.topModule;
    const topMod = parsed.modules[topName];
    if (!topMod) {
        throw new Error(`Top module '${topName}' not found in Yosys JSON`);
    }

    // Build recursive instance state tree
    function createInstanceState(modName, instPath) {
        const mod = parsed.modules[modName];
        if (!mod) throw new Error(`Unknown module '${modName}' at '${instPath}'`);
        const bitMap = new Map();
        const regStateByCell = new Map();
        const prevClkByCell = new Map();
        const prevArstByCell = new Map();
        const subInstances = new Map();

        // Map register cells to human-readable net names for `initialRegs` lookup
        const netNameByQKey = new Map();
        for (const nn of Object.values(mod.netnames)) {
            if (!nn.hideName) netNameByQKey.set(nn.bits.join(','), nn.name);
        }

        for (const cell of Object.values(mod.cells)) {
            if (cell.isSequential) {
                const qBits = cell.connections.Q || [];
                const w = qBits.length;
                const qLabel = netNameByQKey.get(qBits.join(',')) || cell.name;
                const pathKey = instPath ? `${instPath}.${qLabel}` : qLabel;
                let initVal = defaultRegInit;
                if (pathKey in initialRegs) initVal = initialRegs[pathKey];
                else if (qLabel in initialRegs) initVal = initialRegs[qLabel];
                else if (cell.name in initialRegs) initVal = initialRegs[cell.name];
                const initWord = initVal === 'x'
                    ? allXWord(w)
                    : coerceStimulusToWord(initVal, w);
                regStateByCell.set(cell.name, initWord);
                prevClkByCell.set(cell.name, '0');
                prevArstByCell.set(cell.name, '0');
            } else if (cell.isSubmodule) {
                const childPath = instPath ? `${instPath}.${cell.name}` : cell.name;
                subInstances.set(cell.name, createInstanceState(cell.type, childPath));
            }
        }

        return {
            modName,
            instPath,
            mod,
            bitMap,
            regStateByCell,
            prevClkByCell,
            prevArstByCell,
            subInstances
        };
    }

    const rootState = createInstanceState(topName, '');

    // Identify clock port if `autoClock` is enabled
    let resolvedClockPort = clockPort;
    if (autoClock && !resolvedClockPort) {
        for (const p of Object.values(topMod.ports)) {
            if (p.direction === 'input' && p.width === 1 && /^(clk|clock|i_clk)$/i.test(p.name)) {
                resolvedClockPort = p.name;
                break;
            }
        }
    }

    // Converge combinational logic + async resets across module hierarchy
    function settleCombinational(instState, externalPortInputs = null) {
        const { mod, bitMap, regStateByCell, subInstances } = instState;

        if (externalPortInputs) {
            for (const [pName, pDef] of Object.entries(mod.ports)) {
                if (pDef.direction === 'input' || pDef.direction === 'inout') {
                    if (pName in externalPortInputs) {
                        const w = coerceStimulusToWord(externalPortInputs[pName], pDef.width);
                        writeWordToBitMap(pDef.bits, w, bitMap);
                    } else {
                        for (const b of pDef.bits) {
                            if (typeof b === 'number' && !bitMap.has(b)) bitMap.set(b, '0');
                        }
                    }
                }
            }
        }

        // Drive current register `Q` outputs (handling async reset level if active!)
        for (const cell of Object.values(mod.cells)) {
            if (!cell.isSequential) continue;
            let qWord = regStateByCell.get(cell.name);
            if (cell.type === '$adff') {
                const arstPol = asIntParam(cell.parameters, 'ARST_POLARITY', 1) !== 0 ? '1' : '0';
                const arstWord = readWordFromBitMap(cell.connections.ARST || [], bitMap);
                const arstCh = wordToBitChars(arstWord)[0] || '0';
                if (arstCh === arstPol) {
                    const arstVal = decodeYosysParamValue(cell.rawParameters?.ARST_VALUE ?? '0');
                    qWord = coerceStimulusToWord(arstVal, (cell.connections.Q || []).length);
                    regStateByCell.set(cell.name, qWord);
                }
            }
            writeWordToBitMap(cell.connections.Q || [], qWord, bitMap);
        }

        // Fixed-point relaxation over combinational cells and submodules
        const combCells = Object.values(mod.cells).filter((c) => !c.isSequential && !c.isFormal);
        const maxIters = Math.max(16, combCells.length * 4 + 8);
        for (let iter = 0; iter < maxIters; iter++) {
            let changed = false;
            for (const cell of combCells) {
                if (cell.isSubmodule) {
                    const child = subInstances.get(cell.name);
                    const childMod = child.mod;
                    for (const [cpName, cpBits] of Object.entries(cell.connections)) {
                        const dir = cell.portDirections[cpName] || childMod.ports[cpName]?.direction || 'input';
                        if (dir === 'input' || dir === 'inout') {
                            const w = readWordFromBitMap(cpBits, bitMap);
                            if (writeWordToBitMap(childMod.ports[cpName].bits, w, child.bitMap)) {
                                changed = true;
                            }
                        }
                    }
                    settleCombinational(child, null);
                    for (const [cpName, cpBits] of Object.entries(cell.connections)) {
                        const dir = cell.portDirections[cpName] || childMod.ports[cpName]?.direction || 'input';
                        if (dir === 'output' || dir === 'inout') {
                            const outW = readWordFromBitMap(childMod.ports[cpName].bits, child.bitMap);
                            if (writeWordToBitMap(cpBits, outW, bitMap)) {
                                changed = true;
                            }
                        }
                    }
                } else {
                    const inWords = {};
                    for (const [cpName, cpBits] of Object.entries(cell.connections)) {
                        if ((cell.portDirections[cpName] || 'input') !== 'output') {
                            inWords[cpName] = readWordFromBitMap(cpBits, bitMap);
                        }
                    }
                    const outWords = evaluateYosysWordCell(cell, inWords, parsed.models);
                    for (const [outPort, outW] of Object.entries(outWords)) {
                        if (cell.connections[outPort]) {
                            if (writeWordToBitMap(cell.connections[outPort], outW, bitMap)) {
                                changed = true;
                            }
                        }
                    }
                }
            }

            // Re-check async resets if an internal combinational wire drives ARST or DLATCH EN
            for (const cell of Object.values(mod.cells)) {
                if (cell.type === '$adff') {
                    const arstPol = asIntParam(cell.parameters, 'ARST_POLARITY', 1) !== 0 ? '1' : '0';
                    const arstCh = wordToBitChars(readWordFromBitMap(cell.connections.ARST || [], bitMap))[0] || '0';
                    if (arstCh === arstPol) {
                        const arstVal = decodeYosysParamValue(cell.rawParameters?.ARST_VALUE ?? '0');
                        const qWord = coerceStimulusToWord(arstVal, (cell.connections.Q || []).length);
                        regStateByCell.set(cell.name, qWord);
                        if (writeWordToBitMap(cell.connections.Q || [], qWord, bitMap)) changed = true;
                    }
                } else if (cell.type === '$dlatch') {
                    const enPol = asIntParam(cell.parameters, 'EN_POLARITY', 1) !== 0 ? '1' : '0';
                    const enCh = wordToBitChars(readWordFromBitMap(cell.connections.EN || [], bitMap))[0] || '0';
                    if (enCh === enPol) {
                        const dWord = readWordFromBitMap(cell.connections.D || [], bitMap);
                        regStateByCell.set(cell.name, dWord);
                        if (writeWordToBitMap(cell.connections.Q || [], dWord, bitMap)) changed = true;
                    }
                }
            }

            if (!changed) break;
        }
    }

    // Two-phase sequential clock commit: sample all next-states BEFORE mutating Q!
    function sampleClockEdgeCommits(instState, forceActiveEdge = false) {
        const { mod, bitMap, regStateByCell, prevClkByCell, subInstances } = instState;
        const commits = [];

        for (const cell of Object.values(mod.cells)) {
            if (cell.isSubmodule) {
                commits.push(...sampleClockEdgeCommits(subInstances.get(cell.name), forceActiveEdge));
                continue;
            }
            if (!cell.isSequential || cell.type === '$dlatch') continue;

            const clkPol = asIntParam(cell.parameters, 'CLK_POLARITY', 1) !== 0 ? '1' : '0';
            const clkCh = wordToBitChars(readWordFromBitMap(cell.connections.CLK || [], bitMap))[0] || '0';
            const prevCh = prevClkByCell.get(cell.name) ?? '0';
            prevClkByCell.set(cell.name, clkCh);

            const edgeTriggered = forceActiveEdge || (prevCh !== clkPol && clkCh === clkPol);
            if (!edgeTriggered) continue;

            const w = (cell.connections.Q || []).length;
            if (cell.type === '$adff') {
                const arstPol = asIntParam(cell.parameters, 'ARST_POLARITY', 1) !== 0 ? '1' : '0';
                const arstCh = wordToBitChars(readWordFromBitMap(cell.connections.ARST || [], bitMap))[0] || '0';
                if (arstCh === arstPol) {
                    const arstVal = decodeYosysParamValue(cell.rawParameters?.ARST_VALUE ?? '0');
                    commits.push({ regStateByCell, cellName: cell.name, nextWord: coerceStimulusToWord(arstVal, w) });
                    continue;
                }
            }
            if (cell.type === '$sdff') {
                const srstPol = asIntParam(cell.parameters, 'SRST_POLARITY', 1) !== 0 ? '1' : '0';
                const srstCh = wordToBitChars(readWordFromBitMap(cell.connections.SRST || [], bitMap))[0] || '0';
                if (srstCh === srstPol) {
                    const srstVal = decodeYosysParamValue(cell.rawParameters?.SRST_VALUE ?? '0');
                    commits.push({ regStateByCell, cellName: cell.name, nextWord: coerceStimulusToWord(srstVal, w) });
                    continue;
                }
            }
            const dWord = readWordFromBitMap(cell.connections.D || [], bitMap);
            commits.push({ regStateByCell, cellName: cell.name, nextWord: dWord });
        }

        return commits;
    }

    function evaluateFormalCells(instState, cycleIdx, formalSummary) {
        const { mod, bitMap, instPath, subInstances } = instState;
        const cycleEvents = [];

        for (const cell of Object.values(mod.cells)) {
            if (cell.isSubmodule) {
                cycleEvents.push(...evaluateFormalCells(subInstances.get(cell.name), cycleIdx, formalSummary));
                continue;
            }
            if (!cell.isFormal) continue;
            const aCh = wordToBitChars(readWordFromBitMap(cell.connections.A || ['1'], bitMap))[0] || '0';
            const enCh = wordToBitChars(readWordFromBitMap(cell.connections.EN || ['1'], bitMap))[0] || '0';
            const enabled = enCh === '1';
            const fullName = instPath ? `${instPath}.${cell.name}` : cell.name;

            if (!enabled) {
                cycleEvents.push({ cycle: cycleIdx, cell: fullName, kind: cell.type, enabled: false, status: 'DISABLED' });
                continue;
            }

            if (cell.type === '$assert') {
                const passed = aCh === '1';
                if (!passed) {
                    formalSummary.assertionsPassed = false;
                    formalSummary.assertionFailures.push({ cycle: cycleIdx, cell: fullName, value: aCh });
                } else {
                    formalSummary.assertionPassCount++;
                }
                cycleEvents.push({ cycle: cycleIdx, cell: fullName, kind: '$assert', enabled: true, status: passed ? 'PASS' : 'FAIL', value: aCh });
            } else if (cell.type === '$assume') {
                const passed = aCh === '1';
                if (!passed) {
                    formalSummary.assumptionsHeld = false;
                    formalSummary.assumptionViolations.push({ cycle: cycleIdx, cell: fullName, value: aCh });
                }
                cycleEvents.push({ cycle: cycleIdx, cell: fullName, kind: '$assume', enabled: true, status: passed ? 'HELD' : 'VIOLATED', value: aCh });
            } else if (cell.type === '$cover') {
                if (aCh === '1') {
                    formalSummary.coverHits.push({ cycle: cycleIdx, cell: fullName });
                }
                cycleEvents.push({ cycle: cycleIdx, cell: fullName, kind: '$cover', enabled: true, status: aCh === '1' ? 'HIT' : 'MISS', value: aCh });
            }
        }
        return cycleEvents;
    }

    function snapshotSignals(instState) {
        const ports = {};
        const nets = {};
        for (const [pName, pDef] of Object.entries(instState.mod.ports)) {
            const w = readWordFromBitMap(pDef.bits, instState.bitMap);
            ports[pName] = formatWordResult(w, pDef.signed);
        }
        for (const [nName, nDef] of Object.entries(instState.mod.netnames)) {
            if (nDef.hideName) continue;
            const w = readWordFromBitMap(nDef.bits, instState.bitMap);
            nets[nName] = formatWordResult(w, nDef.signed);
        }
        return { ports, nets };
    }

    const cycleTraces = [];
    const formalSummary = {
        assertionsPassed: true,
        assertionPassCount: 0,
        assertionFailures: [],
        assumptionsHeld: true,
        assumptionViolations: [],
        coverHits: []
    };

    const cyclesToRun = stimulusCycles.length > 0 ? stimulusCycles : [{}];

    for (let cyc = 0; cyc < cyclesToRun.length; cyc++) {
        const stim = cyclesToRun[cyc] || {};
        const explicitClockProvided = resolvedClockPort && (resolvedClockPort in stim);

        if (autoClock && resolvedClockPort && !explicitClockProvided) {
            // Standard synchronous RTL cycle step:
            //   1. Drive stimulus with clk=0 & settle combinational logic before clock edge
            //   2. Evaluate formal `$assert` / `$assume` / `$cover` right before the active clock edge
            //      (matching SystemVerilog clocked property sampling of pre-edge state & inputs!)
            //   3. Trigger active clock edge -> commit all sequential `$dff`/`$adff`/`$sdff` next states
            //   4. Settle post-edge combinational outputs so cycle snapshot shows updated outputs
            settleCombinational(rootState, { ...stim, [resolvedClockPort]: 0n });
            const formalEvents = evaluateFormalCells(rootState, cyc, formalSummary);
            const commits = sampleClockEdgeCommits(rootState, true);
            for (const c of commits) {
                c.regStateByCell.set(c.cellName, c.nextWord);
            }
            settleCombinational(rootState, { ...stim, [resolvedClockPort]: 1n });
            const snap = snapshotSignals(rootState);
            cycleTraces.push({
                cycle: cyc,
                ports: snap.ports,
                nets: snap.nets,
                formal: formalEvents
            });
        } else {
            // Explicit signal/clock stepping (or purely combinational module)
            settleCombinational(rootState, stim);
            const commits = sampleClockEdgeCommits(rootState, false);
            if (commits.length > 0) {
                for (const c of commits) {
                    c.regStateByCell.set(c.cellName, c.nextWord);
                }
                settleCombinational(rootState, null);
            }
            const formalEvents = evaluateFormalCells(rootState, cyc, formalSummary);
            const snap = snapshotSignals(rootState);
            cycleTraces.push({
                cycle: cyc,
                ports: snap.ports,
                nets: snap.nets,
                formal: formalEvents
            });
        }
    }

    let vcd = null;
    if (emitVcd) {
        vcd = renderSimulationTraceToVcd(topMod, cycleTraces);
    }

    return {
        topModule: topName,
        cycleCount: cycleTraces.length,
        cycles: cycleTraces,
        finalPorts: cycleTraces[cycleTraces.length - 1]?.ports || {},
        finalNets: cycleTraces[cycleTraces.length - 1]?.nets || {},
        formal: formalSummary,
        vcd
    };
}

function renderSimulationTraceToVcd(topMod, cycleTraces) {
    const visibleNets = Object.values(topMod.netnames).filter((n) => !n.hideName && n.width > 0);
    const idChars = [];
    for (let c = 33; c <= 126; c++) idChars.push(String.fromCharCode(c));
    const makeVcdId = (idx) => {
        let n = idx;
        let s = '';
        do {
            s = idChars[n % idChars.length] + s;
            n = Math.floor(n / idChars.length) - 1;
        } while (n >= 0);
        return s;
    };

    const lines = [
        '$date today $end',
        `$version ${YOSYS_EMULATOR_CREATOR} $end`,
        '$timescale 1ns $end',
        `$scope module ${topMod.name} $end`
    ];
    const netEntries = visibleNets.map((nn, idx) => {
        const code = makeVcdId(idx);
        lines.push(`$var wire ${nn.width} ${code} ${nn.name} $end`);
        return { name: nn.name, width: nn.width, code };
    });
    lines.push('$upscope $end', '$enddefinitions $end');

    for (const tr of cycleTraces) {
        lines.push(`#${tr.cycle * 10}`);
        for (const ne of netEntries) {
            const val = tr.nets[ne.name];
            let binStr;
            if (typeof val === 'string') {
                binStr = val.padStart(ne.width, '0');
            } else {
                const big = BigInt(val ?? 0n) & maskOfWidth(ne.width);
                binStr = big.toString(2).padStart(ne.width, '0');
            }
            if (ne.width === 1) {
                lines.push(`${binStr}${ne.code}`);
            } else {
                lines.push(`b${binStr} ${ne.code}`);
            }
        }
    }
    return `${lines.join('\n')}\n`;
}
