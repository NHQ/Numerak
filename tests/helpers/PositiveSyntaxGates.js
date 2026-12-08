import assert from 'node:assert/strict';

/**
 * PositiveSyntaxGates.js — DSL v3 Stage-1 Positive Syntactic & Structural Validation Contracts (PG-1..PG-5).
 *
 * Replaces negative regex/substring ban lists with positive grammar, lexer, schema,
 * TypedArray allowlist, and headless ESM contract verification.
 */

export const PURE_INT_WGSL_SCALARS = Object.freeze(['u32', 'i32', 'bool']);
export const GRAPHICS_WGSL_SCALARS = Object.freeze(['f32', 'u32', 'i32', 'bool']);

export const WGSL_BUILTIN_TYPE_CONSTRUCTORS = new Set([
  'bool', 'f16', 'f32', 'i32', 'u32',
  'vec2', 'vec3', 'vec4',
  'vec2i', 'vec3i', 'vec4i', 'vec2u', 'vec3u', 'vec4u', 'vec2f', 'vec3f', 'vec4f', 'vec2h', 'vec3h', 'vec4h',
  'mat2x2', 'mat2x3', 'mat2x4', 'mat3x2', 'mat3x3', 'mat3x4', 'mat4x2', 'mat4x3', 'mat4x4',
  'mat2x2f', 'mat3x3f', 'mat4x4f',
  'array', 'atomic', 'ptr', 'sampler', 'sampler_comparison',
  'texture_1d', 'texture_2d', 'texture_3d', 'texture_cube', 'texture_storage_2d'
]);

export const WGSL_DECL_AND_STMT_KEYWORDS = new Set([
  'alias', 'break', 'case', 'const', 'const_assert', 'continue', 'continuing',
  'default', 'diagnostic', 'discard', 'else', 'enable', 'false', 'fn', 'for',
  'if', 'let', 'loop', 'override', 'requires', 'return', 'struct', 'switch',
  'true', 'var', 'while'
]);

export const WGSL_RESERVED_IDENTIFIERS = new Set([
  'NULL', 'Self', 'abstract', 'active', 'alignas', 'alignof', 'as', 'asm',
  'asm_fragment', 'async', 'attribute', 'auto', 'await', 'become', 'binding_array',
  'cast', 'catch', 'class', 'co_await', 'co_return', 'co_yield', 'coherent',
  'column_major', 'common', 'compile', 'compile_fragment', 'concept', 'const_cast',
  'consteval', 'constexpr', 'constinit', 'crate', 'debugger', 'decltype', 'delete',
  'demote', 'demote_to_helper', 'do', 'dynamic_cast', 'enum', 'explicit', 'export',
  'extends', 'extern', 'external', 'fallthrough', 'filter', 'final', 'finally',
  'friend', 'from', 'fxgroup', 'get', 'goto', 'groupshared', 'highp', 'impl',
  'implements', 'import', 'inline', 'instanceof', 'interface', 'layout', 'linear',
  'lowp', 'macro', 'macro_rules', 'match', 'mediump', 'meta', 'mod', 'module',
  'move', 'mut', 'mutable', 'namespace', 'new', 'nil', 'noexcept', 'noinline',
  'nointerpolation', 'noperspective', 'null', 'nullptr', 'of', 'operator',
  'package', 'packoffset', 'partition', 'pass', 'patch', 'pixelfragment',
  'precise', 'precision', 'premerge', 'priv', 'protected', 'pub', 'public',
  'readonly', 'ref', 'regardless', 'register', 'reinterpret_cast', 'require',
  'resource', 'restrict', 'sample', 'self', 'set', 'shared', 'sizeof', 'smooth',
  'snorm', 'static', 'static_assert', 'static_cast', 'std', 'subroutine', 'super',
  'target', 'template', 'this', 'thread_local', 'throw', 'trait', 'try', 'type',
  'typedef', 'typeid', 'typename', 'typeof', 'union', 'unless', 'unorm', 'unsafe',
  'unsized', 'use', 'using', 'varying', 'virtual', 'volatile', 'wgsl', 'where',
  'with', 'writeonly', 'yield'
]);

export const POSITIVE_INT_TYPED_ARRAYS = Object.freeze([
  'Array',
  'Uint8Array',
  'Int8Array',
  'Uint8ClampedArray',
  'Uint16Array',
  'Int16Array',
  'Uint32Array',
  'Int32Array',
  'BigUint64Array',
  'BigInt64Array'
]);

export const POSITIVE_INT_DATAVIEW_METHODS = Object.freeze([
  'getInt8', 'setInt8',
  'getUint8', 'setUint8',
  'getInt16', 'setInt16',
  'getUint16', 'setUint16',
  'getInt32', 'setInt32',
  'getUint32', 'setUint32',
  'getBigInt64', 'setBigInt64',
  'getBigUint64', 'setBigUint64'
]);

export const NODE_HEADLESS_BUILTIN_IMPORTS = Object.freeze([
  'node:assert',
  'node:assert/strict',
  'node:child_process',
  'node:crypto',
  'node:fs',
  'node:fs/promises',
  'node:os',
  'node:path',
  'node:test',
  'node:url',
  'node:util',
  'node:worker_threads',
  'node:zlib'
]);

export const NODE_HEADLESS_GLOBAL_ALLOWLIST = new Set([
  'globalThis', 'undefined', 'NaN', 'Infinity', 'Math', 'Number', 'BigInt',
  'String', 'Boolean', 'Symbol', 'Object', 'Array', 'Function', 'Promise',
  'Proxy', 'Reflect', 'Date', 'RegExp', 'Error', 'RangeError', 'TypeError',
  'SyntaxError', 'ReferenceError', 'Map', 'Set', 'WeakMap', 'WeakSet',
  'ArrayBuffer', 'SharedArrayBuffer', 'DataView', 'Buffer',
  'Uint8Array', 'Int8Array', 'Uint8ClampedArray', 'Uint16Array', 'Int16Array',
  'Uint32Array', 'Int32Array', 'BigUint64Array', 'BigInt64Array',
  'Float32Array', 'Float64Array',
  'JSON', 'URL', 'URLSearchParams', 'TextEncoder', 'TextDecoder',
  'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'queueMicrotask',
  'structuredClone', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
  'console', 'process', 'navigator', 'performance', 'GPUBufferUsage', 'GPUMapMode',
  'GPUShaderStage'
]);

function isIdentStart(ch) {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
}

function isIdentCont(ch) {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9');
}

/**
 * Tokenize WGSL source positively (stripping comments cleanly) into lexer tokens.
 */
export function tokenizeWgslPositive(source) {
  const tokens = [];
  let line = 1;
  let i = 0;
  const n = source.length;
  while (i < n) {
    const ch = source[i];
    if (ch === '\n') {
      line += 1;
      i += 1;
      continue;
    }
    if (ch <= ' ') {
      i += 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '/') {
      i += 2;
      while (i < n && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      i += 2;
      let depth = 1;
      while (i < n && depth > 0) {
        if (source[i] === '\n') line += 1;
        if (source[i] === '/' && source[i + 1] === '*') {
          depth += 1;
          i += 2;
        } else if (source[i] === '*' && source[i + 1] === '/') {
          depth -= 1;
          i += 2;
        } else {
          i += 1;
        }
      }
      continue;
    }
    if (isIdentStart(ch)) {
      const start = i;
      i += 1;
      while (i < n && isIdentCont(source[i])) i += 1;
      const value = source.slice(start, i);
      tokens.push({ type: 'ident', value, line });
      continue;
    }
    if ((ch >= '0' && ch <= '9') || (ch === '.' && source[i + 1] >= '0' && source[i + 1] <= '9')) {
      const start = i;
      if (ch === '0' && (source[i + 1] === 'x' || source[i + 1] === 'X')) {
        i += 2;
        while (i < n && /[0-9a-fA-F]/.test(source[i])) i += 1;
        if (i < n && (source[i] === 'u' || source[i] === 'i')) i += 1;
      } else {
        while (i < n && /[0-9]/.test(source[i])) i += 1;
        if (i < n && source[i] === '.' && source[i + 1] !== '.') {
          i += 1;
          while (i < n && /[0-9]/.test(source[i])) i += 1;
        }
        if (i < n && (source[i] === 'e' || source[i] === 'E')) {
          i += 1;
          if (i < n && (source[i] === '+' || source[i] === '-')) i += 1;
          while (i < n && /[0-9]/.test(source[i])) i += 1;
        }
        if (i < n && (source[i] === 'u' || source[i] === 'i' || source[i] === 'f' || source[i] === 'h')) i += 1;
      }
      tokens.push({ type: 'number', value: source.slice(start, i), line });
      continue;
    }
    const two = source.slice(i, i + 2);
    if (two === '->' || two === '<=' || two === '>=' || two === '==' || two === '!=' || two === '&&' || two === '||') {
      tokens.push({ type: 'punct', value: two, line });
      i += 2;
      continue;
    }
    tokens.push({ type: 'punct', value: ch, line });
    i += 1;
  }
  return tokens;
}

function isValidWgslUserIdentifier(name) {
  if (!name || name === '_') return false;
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return false;
  if (WGSL_DECL_AND_STMT_KEYWORDS.has(name)) return false;
  if (WGSL_RESERVED_IDENTIFIERS.has(name)) return false;
  return true;
}

function validateWgslTypeSpec(tokens, idx, structs, allowedScalars, label) {
  const tok = tokens[idx];
  assert.ok(tok && tok.type === 'ident', `${label}:${tok?.line ?? '?'}: expected WGSL type identifier`);
  const base = tok.value;

  const shortVecScalar = {
    vec2f: 'f32', vec3f: 'f32', vec4f: 'f32',
    vec2i: 'i32', vec3i: 'i32', vec4i: 'i32',
    vec2u: 'u32', vec3u: 'u32', vec4u: 'u32',
    vec2h: 'f16', vec3h: 'f16', vec4h: 'f16',
    mat2x2f: 'f32', mat3x3f: 'f32', mat4x4f: 'f32'
  };

  if (shortVecScalar[base]) {
    assert.ok(
      allowedScalars.has(shortVecScalar[base]),
      `${label}:${tok.line}: type ${base} uses scalar ${shortVecScalar[base]} outside allowed set [${Array.from(allowedScalars).join(', ')}]`
    );
    return idx + 1;
  }

  if (base === 'u32' || base === 'i32' || base === 'f32' || base === 'f16' || base === 'bool') {
    assert.ok(
      allowedScalars.has(base),
      `${label}:${tok.line}: scalar type ${base} outside allowed set [${Array.from(allowedScalars).join(', ')}]`
    );
    return idx + 1;
  }

  if (structs.has(base)) {
    return idx + 1;
  }

  const genericContainers = new Set([
    'vec2', 'vec3', 'vec4', 'array', 'atomic', 'ptr',
    'mat2x2', 'mat2x3', 'mat2x4', 'mat3x2', 'mat3x3', 'mat3x4', 'mat4x2', 'mat4x3', 'mat4x4'
  ]);
  if (genericContainers.has(base)) {
    if (tokens[idx + 1]?.value !== '<') {
      return idx + 1;
    }
    let cur = idx + 2;
    if (base === 'ptr') {
      // ptr<address_space, T [, access_mode]>
      cur += 1;
      if (tokens[cur]?.value === ',') cur += 1;
    }
    cur = validateWgslTypeSpec(tokens, cur, structs, allowedScalars, label);
    while (cur < tokens.length && tokens[cur].value !== '>') {
      // Handles `, N` constant array extent or access mode
      if (tokens[cur].value === '<') {
        let depth = 1;
        cur += 1;
        while (cur < tokens.length && depth > 0) {
          if (tokens[cur].value === '<') depth += 1;
          else if (tokens[cur].value === '>') depth -= 1;
          cur += 1;
        }
        continue;
      }
      cur += 1;
    }
    assert.equal(tokens[cur]?.value, '>', `${label}:${tok.line}: expected closing '>' in generic type ${base}<...>`);
    return cur + 1;
  }

  assert.fail(`${label}:${tok.line}: unrecognized WGSL type '${base}'`);
}

function skipBalanced(tokens, idx, openTok, closeTok) {
  let depth = 0;
  let cur = idx;
  while (cur < tokens.length) {
    if (tokens[cur].value === openTok) depth += 1;
    else if (tokens[cur].value === closeTok) {
      depth -= 1;
      if (depth === 0) return cur + 1;
    }
    cur += 1;
  }
  return cur;
}

/**
 * PG-1 & PG-5: Parse WGSL declarations positively, validating:
 *  - Every user identifier belongs to positive WGSL USER_IDENTIFIER grammar (zero reserved words)
 *  - Every type specifier reduces positively to allowedScalarTypes or declared structs
 *  - Expected structs/bindings are declared cleanly
 */
export function assertPositiveWgslContracts(wgslSource, opts = {}) {
  const {
    label = 'shader.wgsl',
    allowedScalarTypes = GRAPHICS_WGSL_SCALARS,
    expectedStructs = [],
    expectedBindings = [],
    expectedFunctions = []
  } = opts;

  assert.equal(typeof wgslSource, 'string', `${label}: WGSL source must be a non-empty string`);
  assert.ok(wgslSource.length > 0, `${label}: WGSL source must not be empty`);

  const tokens = tokenizeWgslPositive(wgslSource);
  assert.ok(tokens.length > 0, `${label}: tokenized WGSL stream must be non-empty`);

  const allowedScalars = new Set(allowedScalarTypes);
  const structs = new Map();
  const functions = new Set();
  const bindings = new Set();
  const declaredIdents = [];

  const checkUserIdent = (tok, context) => {
    assert.ok(tok && tok.type === 'ident', `${label}:${tok?.line ?? '?'}: expected identifier for ${context}`);
    assert.ok(
      isValidWgslUserIdentifier(tok.value),
      `${label}:${tok.line}: invalid or reserved WGSL identifier '${tok.value}' in ${context}`
    );
    declaredIdents.push(tok.value);
  };

  let i = 0;
  while (i < tokens.length) {
    // Skip attributes @...
    while (i < tokens.length && tokens[i].value === '@') {
      i += 1;
      if (i < tokens.length && tokens[i].type === 'ident') i += 1;
      if (i < tokens.length && tokens[i].value === '(') i = skipBalanced(tokens, i, '(', ')');
    }
    if (i >= tokens.length) break;

    const kw = tokens[i];
    if (kw.type === 'ident' && kw.value === 'struct') {
      const nameTok = tokens[i + 1];
      checkUserIdent(nameTok, 'struct name');
      assert.equal(tokens[i + 2]?.value, '{', `${label}:${nameTok.line}: expected '{' after struct ${nameTok.value}`);
      const fields = [];
      let cur = i + 3;
      while (cur < tokens.length && tokens[cur].value !== '}') {
        if (tokens[cur].value === '@') {
          cur += 1;
          if (tokens[cur]?.type === 'ident') cur += 1;
          if (tokens[cur]?.value === '(') cur = skipBalanced(tokens, cur, '(', ')');
          continue;
        }
        const fTok = tokens[cur];
        checkUserIdent(fTok, `struct ${nameTok.value} field`);
        assert.equal(tokens[cur + 1]?.value, ':', `${label}:${fTok.line}: expected ':' after field ${fTok.value}`);
        cur = validateWgslTypeSpec(tokens, cur + 2, structs, allowedScalars, label);
        fields.push(fTok.value);
        if (tokens[cur]?.value === ',') cur += 1;
      }
      assert.equal(tokens[cur]?.value, '}', `${label}:${nameTok.line}: unclosed struct ${nameTok.value}`);
      structs.set(nameTok.value, fields);
      i = cur + 1;
      if (tokens[i]?.value === ';') i += 1;
      continue;
    }

    if (kw.type === 'ident' && kw.value === 'var') {
      let cur = i + 1;
      if (tokens[cur]?.value === '<') {
        let depth = 1;
        cur += 1;
        while (cur < tokens.length && depth > 0) {
          if (tokens[cur].value === '<') depth += 1;
          else if (tokens[cur].value === '>') depth -= 1;
          cur += 1;
        }
      }
      const varTok = tokens[cur];
      checkUserIdent(varTok, 'module var');
      bindings.add(varTok.value);
      cur += 1;
      if (tokens[cur]?.value === ':') {
        cur = validateWgslTypeSpec(tokens, cur + 1, structs, allowedScalars, label);
      }
      while (cur < tokens.length && tokens[cur].value !== ';') cur += 1;
      i = cur + 1;
      continue;
    }

    if (kw.type === 'ident' && kw.value === 'const') {
      const constTok = tokens[i + 1];
      checkUserIdent(constTok, 'module const');
      let cur = i + 2;
      if (tokens[cur]?.value === ':') {
        cur = validateWgslTypeSpec(tokens, cur + 1, structs, allowedScalars, label);
      }
      while (cur < tokens.length && tokens[cur].value !== ';') cur += 1;
      i = cur + 1;
      continue;
    }

    if (kw.type === 'ident' && kw.value === 'fn') {
      const fnTok = tokens[i + 1];
      checkUserIdent(fnTok, 'function name');
      functions.add(fnTok.value);
      assert.equal(tokens[i + 2]?.value, '(', `${label}:${fnTok.line}: expected '(' after fn ${fnTok.value}`);
      let cur = i + 3;
      while (cur < tokens.length && tokens[cur].value !== ')') {
        if (tokens[cur].value === '@') {
          cur += 1;
          if (tokens[cur]?.type === 'ident') cur += 1;
          if (tokens[cur]?.value === '(') cur = skipBalanced(tokens, cur, '(', ')');
          continue;
        }
        const pTok = tokens[cur];
        checkUserIdent(pTok, `fn ${fnTok.value} parameter`);
        assert.equal(tokens[cur + 1]?.value, ':', `${label}:${pTok.line}: expected ':' after param ${pTok.value}`);
        cur = validateWgslTypeSpec(tokens, cur + 2, structs, allowedScalars, label);
        if (tokens[cur]?.value === ',') cur += 1;
      }
      cur += 1; // skip ')'
      if (tokens[cur]?.value === '->') {
        cur += 1;
        while (tokens[cur]?.value === '@') {
          cur += 1;
          if (tokens[cur]?.type === 'ident') cur += 1;
          if (tokens[cur]?.value === '(') cur = skipBalanced(tokens, cur, '(', ')');
        }
        cur = validateWgslTypeSpec(tokens, cur, structs, allowedScalars, label);
      }
      assert.equal(tokens[cur]?.value, '{', `${label}:${fnTok.line}: expected '{' starting body of fn ${fnTok.value}`);
      const bodyEnd = skipBalanced(tokens, cur, '{', '}');
      for (let b = cur + 1; b < bodyEnd - 1; b++) {
        const bt = tokens[b];
        if (bt.type === 'ident' && (bt.value === 'let' || bt.value === 'var' || bt.value === 'const')) {
          let vc = b + 1;
          if (bt.value === 'var' && tokens[vc]?.value === '<') {
            vc = skipBalanced(tokens, vc, '<', '>');
          }
          const localTok = tokens[vc];
          checkUserIdent(localTok, `${fnTok.value} local ${bt.value}`);
          if (tokens[vc + 1]?.value === ':') {
            validateWgslTypeSpec(tokens, vc + 2, structs, allowedScalars, label);
          }
        }
      }
      i = bodyEnd;
      continue;
    }

    i += 1;
  }

  for (const s of expectedStructs) {
    assert.ok(structs.has(s), `${label}: missing expected WGSL struct '${s}'`);
  }
  for (const b of expectedBindings) {
    assert.ok(bindings.has(b), `${label}: missing expected WGSL binding '${b}'`);
  }
  for (const f of expectedFunctions) {
    assert.ok(functions.has(f), `${label}: missing expected WGSL function '${f}'`);
  }

  return {
    structs,
    functions,
    bindings,
    declaredIdentifierCount: declaredIdents.length,
    tokenCount: tokens.length
  };
}

function assertValidTorusChart(chart, ctx) {
  assert.ok(chart && typeof chart === 'object', `${ctx}: missing torus chart object`);
  assert.ok(Array.isArray(chart.center) && chart.center.length === 3, `${ctx}: center must be 3-tuple`);
  for (const c of chart.center) {
    assert.ok(Number.isFinite(c), `${ctx}: center coordinate must be finite`);
  }
  const quat = chart.rotorQuat ?? chart.quat;
  assert.ok(Array.isArray(quat) && quat.length === 4, `${ctx}: rotorQuat must be 4-tuple`);
  let q2 = 0;
  for (const q of quat) {
    assert.ok(Number.isFinite(q), `${ctx}: quaternion component must be finite`);
    q2 += q * q;
  }
  assert.ok(Math.abs(q2 - 1) < 1e-3, `${ctx}: quaternion norm^2 (${q2}) must equal 1`);
  assert.ok(Number.isFinite(chart.majorR) && chart.majorR > 0, `${ctx}: majorR must be > 0`);
  assert.ok(Number.isFinite(chart.minorR) && chart.minorR > 0, `${ctx}: minorR must be > 0`);
}

/**
 * PG-2: Positive Toroidal $T^2$ Manifold Schema Validation.
 * Verifies that every node/layer in a scene conforms strictly to the T^2 torus chart contract.
 */
export function assertPositiveToroidalManifoldSchema(scene, opts = {}) {
  const { mode = 'crossing', label = 'toroidal_scene' } = opts;
  assert.ok(scene && typeof scene === 'object', `${label}: scene must be an object`);

  if (mode === 'crossing') {
    assert.ok(Array.isArray(scene.nodes) && scene.nodes.length >= 1, `${label}: nodes array required`);
    for (let i = 0; i < scene.nodes.length; i++) {
      const node = scene.nodes[i];
      const ctx = `${label}.nodes[${i}]`;
      assert.ok(Number.isInteger(node.role) && node.role >= 0, `${ctx}: integer organ role required`);
      assert.ok(Number.isInteger(node.chamberMode) && node.chamberMode >= 0 && node.chamberMode <= 3, `${ctx}: 2-bit chamberMode required`);
      assertValidTorusChart(node.torusA, `${ctx}.torusA`);
      if (node.torusB) {
        assertValidTorusChart(node.torusB, `${ctx}.torusB`);
      }
    }
    return { entityCount: scene.nodes.length };
  }

  if (mode === 'nested') {
    assert.ok(Array.isArray(scene.layers) && scene.layers.length >= 2, `${label}: layers array (>= 2) required`);
    for (let i = 0; i < scene.layers.length; i++) {
      const layer = scene.layers[i];
      const ctx = `${label}.layers[${i}]`;
      assertValidTorusChart(layer, ctx);
      assert.ok(Number.isFinite(layer.minorB) && layer.minorB > 0, `${ctx}: minorB must be > 0`);
      assert.ok(layer.shellPolarity === 1 || layer.shellPolarity === -1, `${ctx}: shellPolarity must be +1 or -1`);
    }
    return { entityCount: scene.layers.length };
  }

  throw new RangeError(`Unknown toroidal schema mode '${mode}'`);
}

/**
 * Tokenize JS/ESM positively (stripping comments cleanly) so string literals and
 * code tokens are cleanly separated.
 */
export function tokenizeJsPositive(source) {
  const tokens = [];
  let line = 1;
  let i = 0;
  const n = source.length;
  while (i < n) {
    const ch = source[i];
    if (ch === '\n') {
      line += 1;
      i += 1;
      continue;
    }
    if (ch <= ' ') {
      i += 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '/') {
      i += 2;
      while (i < n && source[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') line += 1;
        i += 1;
      }
      i += 2;
      continue;
    }
    if (ch === '\'' || ch === '"') {
      const quote = ch;
      const startLine = line;
      i += 1;
      let val = '';
      while (i < n && source[i] !== quote) {
        if (source[i] === '\\') {
          val += source[i] + (source[i + 1] ?? '');
          if (source[i + 1] === '\n') line += 1;
          i += 2;
        } else {
          if (source[i] === '\n') line += 1;
          val += source[i];
          i += 1;
        }
      }
      i += 1;
      tokens.push({ type: 'string', value: val, line: startLine });
      continue;
    }
    if (ch === '`') {
      const startLine = line;
      i += 1;
      while (i < n && source[i] !== '`') {
        if (source[i] === '\\') {
          if (source[i + 1] === '\n') line += 1;
          i += 2;
        } else {
          if (source[i] === '\n') line += 1;
          i += 1;
        }
      }
      i += 1;
      tokens.push({ type: 'template', value: '`...`', line: startLine });
      continue;
    }
    if (isIdentStart(ch) || ch === '$') {
      const start = i;
      i += 1;
      while (i < n && (isIdentCont(source[i]) || source[i] === '$')) i += 1;
      tokens.push({ type: 'ident', value: source.slice(start, i), line });
      continue;
    }
    if (ch >= '0' && ch <= '9') {
      const start = i;
      if (ch === '0' && (source[i + 1] === 'x' || source[i + 1] === 'X' || source[i + 1] === 'b' || source[i + 1] === 'o')) {
        i += 2;
        while (i < n && /[0-9a-fA-F_]/.test(source[i])) i += 1;
      } else {
        while (i < n && /[0-9_]/.test(source[i])) i += 1;
        if (i < n && source[i] === '.' && source[i + 1] !== '.') {
          i += 1;
          while (i < n && /[0-9_]/.test(source[i])) i += 1;
        }
      }
      if (i < n && source[i] === 'n') i += 1;
      tokens.push({ type: 'number', value: source.slice(start, i), line });
      continue;
    }
    const three = source.slice(i, i + 3);
    if (three === '>>>' || three === '===' || three === '!==' || three === '...') {
      tokens.push({ type: 'punct', value: three, line });
      i += 3;
      continue;
    }
    const two = source.slice(i, i + 2);
    if (two === '>>' || two === '<<' || two === '=>' || two === '<=' || two === '>=' || two === '==' || two === '!=' || two === '</' || two === '/>' || two === '<>' || two === '&&' || two === '||') {
      tokens.push({ type: 'punct', value: two, line });
      i += 2;
      continue;
    }
    tokens.push({ type: 'punct', value: ch, line });
    i += 1;
  }
  return tokens;
}

/**
 * PG-3 & PG-4: Positive JS/ESM Wire & Headless Module Contract Verification.
 *  - Validates all static/dynamic imports belong strictly to relative .js/.mjs paths or Node headless built-ins
 *  - Validates pure ECMAScript token stream (no JSX operators)
 *  - When checkTypedArrays=true: every *Array constructor & DataView get/set belongs to positive integer set
 *  - Validates literal 32-bit bitshifts (>> / >>> k) have k <= maxRightShift
 */
export function assertPositiveJsModuleContracts(jsSource, opts = {}) {
  const {
    label = 'module.js',
    checkTypedArrays = false,
    checkRightShifts = false,
    requireHeadlessGlobalsOnly = false,
    maxRightShift = 31,
    allowedTypedArrays = POSITIVE_INT_TYPED_ARRAYS,
    allowedDataViewMethods = POSITIVE_INT_DATAVIEW_METHODS,
    allowedBuiltinImports = NODE_HEADLESS_BUILTIN_IMPORTS
  } = opts;

  assert.equal(typeof jsSource, 'string', `${label}: JS source must be a non-empty string`);
  assert.ok(jsSource.length > 0, `${label}: JS source must not be empty`);

  const tokens = tokenizeJsPositive(jsSource);
  const typedArrayAllowSet = new Set(allowedTypedArrays);
  const dataViewAllowSet = new Set(allowedDataViewMethods);
  const builtinAllowSet = new Set(allowedBuiltinImports);

  const importSpecifiers = [];
  const typedArraysSeen = new Set();
  const dataViewMethodsSeen = new Set();

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];

    // Check positive import specifier contract (PG-4)
    if (t.type === 'ident' && t.value === 'import') {
      if (tokens[i + 1]?.value === '(' && tokens[i + 2]?.type === 'string') {
        importSpecifiers.push({ spec: tokens[i + 2].value, line: tokens[i + 2].line });
      } else {
        let cur = i + 1;
        if (tokens[cur]?.type === 'string') {
          importSpecifiers.push({ spec: tokens[cur].value, line: tokens[cur].line });
        } else {
          while (cur < tokens.length && tokens[cur].value !== ';' && tokens[cur].line <= t.line + 25) {
            if (tokens[cur].type === 'ident' && tokens[cur].value === 'from' && tokens[cur + 1]?.type === 'string') {
              importSpecifiers.push({ spec: tokens[cur + 1].value, line: tokens[cur + 1].line });
              break;
            }
            cur += 1;
          }
        }
      }
    }

    // Standard JS grammar check (no JSX delimiters)
    if (t.type === 'punct' && (t.value === '</' || t.value === '<>' || t.value === '/>')) {
      assert.fail(`${label}:${t.line}: unexpected JSX delimiter '${t.value}' in pure headless ECMAScript module`);
    }

    if (requireHeadlessGlobalsOnly && t.type === 'ident') {
      const prev = tokens[i - 1];
      const next = tokens[i + 1];
      const isPropertyOrDecl = prev?.value === '.' || prev?.value === 'const' || prev?.value === 'let' || prev?.value === 'var' || prev?.value === 'function' || next?.value === ':';
      if (!isPropertyOrDecl && (t.value === 'window' || t.value === 'document' || t.value === 'HTMLCanvasElement' || t.value === 'React' || t.value === 'ReactDOM')) {
        assert.fail(`${label}:${t.line}: non-headless identifier '${t.value}' outside Node host global allowlist`);
      }
    }

    // PG-3 positive TypedArray & DataView integer allowlist
    if (checkTypedArrays && t.type === 'ident') {
      if (tokens[i - 1]?.value === 'new' && /Array$/.test(t.value)) {
        assert.ok(
          typedArrayAllowSet.has(t.value),
          `${label}:${t.line}: TypedArray '${t.value}' is not in positive integer TypedArray allowlist`
        );
        typedArraysSeen.add(t.value);
      }
      if (tokens[i - 1]?.value === '.' && /^(get|set)(Int|Uint|Float|BigInt|BigUint)(8|16|32|64)$/.test(t.value)) {
        assert.ok(
          dataViewAllowSet.has(t.value),
          `${label}:${t.line}: DataView accessor '${t.value}' is not in positive integer DataView allowlist`
        );
        dataViewMethodsSeen.add(t.value);
      }
    }

    // Structural literal shift bound check (for i32 JS shifts)
    if (checkRightShifts && t.type === 'punct' && (t.value === '>>' || t.value === '>>>')) {
      const rhs = tokens[i + 1];
      if (rhs && rhs.type === 'number' && !rhs.value.endsWith('n')) {
        const shiftAmt = Number(rhs.value);
        if (Number.isInteger(shiftAmt)) {
          assert.ok(
            shiftAmt >= 0 && shiftAmt <= maxRightShift,
            `${label}:${t.line}: bitshift ${t.value} ${shiftAmt} exceeds 32-bit bound [0, ${maxRightShift}]`
          );
        }
      }
    }
  }

  for (const { spec, line } of importSpecifiers) {
    const isLocalEsm = /^\.\.?\/.*\.m?js$/.test(spec);
    const isNodeBuiltin = builtinAllowSet.has(spec);
    assert.ok(
      isLocalEsm || isNodeBuiltin,
      `${label}:${line}: import '${spec}' is not a relative .js module or approved Node built-in`
    );
  }

  return {
    importSpecifiers: importSpecifiers.map((x) => x.spec),
    typedArraysSeen: Array.from(typedArraysSeen),
    dataViewMethodsSeen: Array.from(dataViewMethodsSeen),
    tokenCount: tokens.length
  };
}
