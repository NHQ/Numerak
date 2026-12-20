/**
 * FheCompiler.js — Role 1: Ahead-of-Time Typed FHE Program & Data-I/O Compiler.
 *
 * Developers author standard typed numerical expressions and Data I/O pipelines without
 * referencing RNS limbs, NTTs, Galois generators, relinearization keys, or internal backends.
 * Compiles into a portable, content-addressed `ProgramBundle` (`manifest` + 5-pass optimized `plan`).
 *
 * Strictly zero WGSL, zero evaluator code, and zero `node:*` imports.
 */

import { goldenSpongeHash } from '../GoldenRandom.js';
import {
  SDK_RING_N_128,
  getSdkRingN,
  getSdkSimdPlainMod,
  sdkSimdGaloisElementForStep,
  sdkSimdEncode,
  bytesToHex
} from './FheClientCore.js';
import { FheType, quantizeValueModT, serializeProgramBundle } from './FheSchemaAndCodec.js';

export const FHE_NOISE_STATUS = Object.freeze({
  SAFE: 'TRUE',
  TIGHT: 'UNKNOWN',
  OVERFLOW: 'FALSE'
});

function decomposeRotationStepsPow2(step, halfN) {
  const s = ((step % halfN) + halfN) % halfN;
  if (s === 0) return [];
  const steps = [];
  if (s <= (halfN >>> 1)) {
    for (let bit = 1; bit < halfN; bit <<= 1) {
      if (s & bit) steps.push(bit);
    }
  } else {
    const neg = halfN - s;
    for (let bit = 1; bit < halfN; bit <<= 1) {
      if (neg & bit) steps.push(-bit);
    }
  }
  return steps;
}

function encodeHaleviShoupDiagonals(weightMatrix, d, tMod, ringN, scale = 1) {
  const halfN = ringN >>> 1;
  if ((halfN % d) !== 0) {
    throw new RangeError(`matmul dimension d=${d} must divide halfN=${halfN}`);
  }
  const quant = (v) => {
    const r = Math.round(Number(v) * scale);
    return ((r % tMod) + tMod) % tMod;
  };
  const diags = [];
  {
    const slots = new Uint32Array(ringN);
    for (let j = 0; j < halfN; j++) {
      const r = j % d;
      const w = quant(weightMatrix[r][r]);
      slots[j] = w;
      slots[halfN + j] = w;
    }
    diags.push({ rotStep: 0, poly: sdkSimdEncode(slots, ringN, tMod) });
  }
  for (let k = 1; k < d; k++) {
    const upSlots = new Uint32Array(ringN);
    let anyUp = false;
    for (let j = 0; j < halfN; j++) {
      const r = j % d;
      if (r + k < d) {
        const w = quant(weightMatrix[r][r + k]);
        if (w !== 0) anyUp = true;
        upSlots[j] = w;
        upSlots[halfN + j] = w;
      }
    }
    if (anyUp) diags.push({ rotStep: k, poly: sdkSimdEncode(upSlots, ringN, tMod) });

    const loSlots = new Uint32Array(ringN);
    let anyLo = false;
    for (let j = 0; j < halfN; j++) {
      const r = j % d;
      if (r >= k) {
        const w = quant(weightMatrix[r][r - k]);
        if (w !== 0) anyLo = true;
        loSlots[j] = w;
        loSlots[halfN + j] = w;
      }
    }
    if (anyLo) diags.push({ rotStep: -k, poly: sdkSimdEncode(loSlots, ringN, tMod) });
  }
  return diags;
}

// ============================================================================
// 1. Typed FHE Expression Handle (`FheExpr`)
// ============================================================================

export class FheExpr {
  constructor(ctx, nodeId, meta) {
    this._ctx = ctx;
    this.id = nodeId;
    this.kind = meta.kind || 'vec';
    this.elem = meta.elem || 'int';
    this.scale = meta.scale || 1;
    this.signed = meta.signed !== false;
    this.length = meta.length ?? null;
  }

  _wrap(nodeId, overrides = {}) {
    return new FheExpr(this._ctx, nodeId, {
      kind: overrides.kind ?? this.kind,
      elem: overrides.elem ?? this.elem,
      scale: overrides.scale ?? this.scale,
      signed: overrides.signed ?? this.signed,
      length: overrides.length !== undefined ? overrides.length : this.length
    });
  }

  _alignWith(other) {
    if (!(other instanceof FheExpr)) {
      throw new TypeError('Expected an FheExpr operand');
    }
    let a = this;
    let b = other;
    if (a.scale !== b.scale) {
      if (a.scale > b.scale && a.scale % b.scale === 0) {
        const scaled = b.mulConst(a.scale / b.scale);
        b = scaled._wrap(scaled.id, { scale: a.scale, elem: 'fixed' });
      } else if (b.scale > a.scale && b.scale % a.scale === 0) {
        const scaled = a.mulConst(b.scale / a.scale);
        a = scaled._wrap(scaled.id, { scale: b.scale, elem: 'fixed' });
      } else {
        throw new RangeError(`Incompatible fixed-point scales (${a.scale} vs ${b.scale}); scales must divide evenly`);
      }
    }
    const kind = a.kind === 'vec' || b.kind === 'vec' ? 'vec' : 'scalar';
    const length = a.length ?? b.length ?? null;
    const elem = a.scale > 1 ? 'fixed' : (a.elem === 'bool' && b.elem === 'bool' ? 'int' : a.elem);
    return { a, b, scale: a.scale, kind, length, elem, signed: a.signed || b.signed };
  }

  add(other) {
    if (typeof other === 'number') return this.addConst(other);
    const { a, b, scale, kind, length, elem, signed } = this._alignWith(other);
    return this._wrap(this._ctx._addNode('add', [a.id, b.id]), { scale, kind, length, elem, signed });
  }

  sub(other) {
    if (typeof other === 'number') return this.addConst(-other);
    const { a, b, scale, kind, length, elem } = this._alignWith(other);
    return this._wrap(this._ctx._addNode('sub', [a.id, b.id]), { scale, kind, length, elem, signed: true });
  }

  neg() {
    return this._wrap(this._ctx._addNode('neg', [this.id]), { signed: true });
  }

  mul(other) {
    if (typeof other === 'number') return this.mulConst(other);
    if (!(other instanceof FheExpr)) throw new TypeError('Expected an FheExpr or number');
    const outScale = this.scale * other.scale;
    const kind = this.kind === 'vec' || other.kind === 'vec' ? 'vec' : 'scalar';
    const length = this.length ?? other.length ?? null;
    const elem = outScale > 1 ? 'fixed' : (this.elem === 'bool' && other.elem === 'bool' ? 'bool' : 'int');
    return this._wrap(this._ctx._addNode('mul', [this.id, other.id]), {
      scale: outScale,
      kind,
      length,
      elem,
      signed: this.signed || other.signed
    });
  }

  square() {
    const outScale = this.scale * this.scale;
    return this._wrap(this._ctx._addNode('square', [this.id]), {
      scale: outScale,
      elem: outScale > 1 ? 'fixed' : this.elem
    });
  }

  addConst(value) {
    const q = quantizeValueModT(value, { elem: this.scale > 1 ? 'fixed' : 'int', scale: this.scale, signed: true }, this._ctx.tMod);
    if (q === 0) return this;
    const pName = this._ctx._internConstScalarPoly(q);
    return this._wrap(this._ctx._addNode('addPlainPoly', [this.id], { plainName: pName }), { signed: true });
  }

  subFromConst(value) {
    return this.neg().addConst(value);
  }

  mulConst(value, { scale = 1 } = {}) {
    const intFactor = Math.round(Number(value) * scale);
    const tMod = this._ctx.tMod;
    const modVal = ((intFactor % tMod) + tMod) % tMod;
    const outScale = this.scale * scale;
    return this._wrap(this._ctx._addNode('mulPlainScalar', [this.id], { scalar: modVal }), {
      scale: outScale,
      elem: outScale > 1 ? 'fixed' : this.elem,
      signed: this.signed || intFactor < 0
    });
  }

  /**
   * Multiplies encrypted value by a runtime host plaintext parameter (`ctx.plain(...)`).
   */
  mulPlain(plainRef) {
    const meta = this._ctx._resolvePlainParam(plainRef);
    const outScale = this.scale * (meta.scale || 1);
    const kind = this.kind === 'vec' || meta.kind === 'vec' ? 'vec' : 'scalar';
    return this._wrap(this._ctx._addNode('mulPlain', [this.id], { plainName: meta.name, runtimePlain: true }), {
      scale: outScale,
      kind,
      elem: outScale > 1 ? 'fixed' : 'int',
      signed: this.signed || meta.signed
    });
  }

  /**
   * Adds a runtime host plaintext parameter (`ctx.plain(...)`) to an encrypted value.
   */
  addPlain(plainRef) {
    const meta = this._ctx._resolvePlainParam(plainRef);
    let lhs = this;
    if (lhs.scale !== meta.scale) {
      if (meta.scale > lhs.scale && meta.scale % lhs.scale === 0) {
        lhs = lhs.mulConst(meta.scale / lhs.scale);
      } else {
        throw new RangeError(`addPlain scale mismatch: expr scale ${lhs.scale} vs plain "${meta.name}" scale ${meta.scale}`);
      }
    }
    const kind = lhs.kind === 'vec' || meta.kind === 'vec' ? 'vec' : 'scalar';
    return this._wrap(this._ctx._addNode('addPlainPoly', [lhs.id], { plainName: meta.name, runtimePlain: true }), {
      scale: meta.scale,
      kind,
      elem: meta.scale > 1 ? 'fixed' : 'int',
      signed: lhs.signed || meta.signed
    });
  }

  // --- Branchless Boolean & Conditional Multiplexing ---

  not() {
    const oneName = this._ctx._internConstScalarPoly(1);
    return this._wrap(this._ctx._addNode('addPlainPoly', [this._ctx._addNode('neg', [this.id])], { plainName: oneName }), {
      elem: 'bool',
      scale: 1,
      signed: false
    });
  }

  and(other) {
    return this.mul(other)._wrapWithElem('bool');
  }

  or(other) {
    // a + b - a*b
    return this.add(other).sub(this.mul(other))._wrapWithElem('bool');
  }

  xor(other) {
    // a + b - 2*a*b
    const ab = this.mul(other);
    return this.add(other).sub(ab.add(ab))._wrapWithElem('bool');
  }

  _wrapWithElem(elem) {
    return this._wrap(this.id, { elem, signed: elem !== 'bool' });
  }

  /**
   * Branchless oblivious conditional: `cond ? onTrue : onFalse` (`cond in {0, 1}`).
   * Compiles to `cond * onTrue + (1 - cond) * onFalse` (or depth-0 `cond * (onTrue - onFalse) + onFalse`
   * when both branches are public constants).
   */
  static select(cond, onTrue, onFalse) {
    if (!(cond instanceof FheExpr)) throw new TypeError('select condition must be an encrypted FheExpr in {0, 1}');
    if (typeof onTrue === 'number' && typeof onFalse === 'number') {
      const diff = onTrue - onFalse;
      return cond.mulConst(diff).addConst(onFalse);
    }
    const ctx = cond._ctx;
    const tExpr = onTrue instanceof FheExpr ? onTrue : ctx._constExpr(onTrue, onFalse.scale || 1);
    const fExpr = onFalse instanceof FheExpr ? onFalse : ctx._constExpr(onFalse, tExpr.scale || 1);
    const { a: aT, b: bF, scale, kind, length, elem, signed } = tExpr._alignWith(fExpr);
    // cond * (aT - bF) + bF uses only ONE ciphertext multiplication instead of two
    const delta = aT.sub(bF);
    const chosen = cond.mul(delta).add(bF);
    return chosen._wrap(chosen.id, { scale, kind, length, elem, signed });
  }

  // --- SIMD Slot Rotations, Reductions & Linear Algebra ---

  rotate(step) {
    const halfN = this._ctx.halfN;
    const s = ((step % halfN) + halfN) % halfN;
    if (s === 0) return this;
    return this._wrap(this._ctx._addNode('rotate', [this.id], { step: s }));
  }

  swapHalves() {
    return this._wrap(this._ctx._addNode('chiralSwap', [this.id]));
  }

  /**
   * Logarithmic SIMD slot sum across `span` lanes (power of 2 in `[1, ringN]`).
   * Result is replicated in slot 0 (and across the block).
   */
  sum({ span = null } = {}) {
    const effSpan = span ?? this._ctx.ringN;
    if (effSpan < 1 || (effSpan & (effSpan - 1)) !== 0 || effSpan > this._ctx.ringN) {
      throw new RangeError(`sum span must be a power of 2 in [1, ${this._ctx.ringN}], got ${effSpan}`);
    }
    let cur = this;
    const rowSpan = Math.min(effSpan, this._ctx.halfN);
    for (let step = 1; step < rowSpan; step <<= 1) {
      cur = cur.add(cur.rotate(step));
    }
    if (effSpan === this._ctx.ringN) {
      cur = cur.add(cur.swapHalves());
    }
    return cur._wrap(cur.id, { kind: 'scalar', length: 1 });
  }

  /**
   * Encrypted inner product `sum_i (this[i] * other[i])`.
   */
  dot(other, { span = null } = {}) {
    return this.mul(other).sum({ span });
  }

  /**
   * Balanced depth-minimal polynomial evaluation `c_0 + c_1 x + c_2 x^2 + ...`.
   * Automatically aligns fixed-point powers when `this.scale > 1` or `coeffScale > 1`.
   */
  poly(coeffs, { coeffScale = 1 } = {}) {
    if (!Array.isArray(coeffs) || coeffs.length === 0) {
      throw new RangeError('poly requires a non-empty coefficient array [c0, c1, ...]');
    }
    const deg = coeffs.length - 1;
    const powers = new Array(deg + 1).fill(null);
    powers[1] = this;
    for (let p = 2; p <= deg; p++) {
      if ((p & 1) === 0) powers[p] = powers[p >>> 1].square();
      else powers[p] = powers[p >>> 1].mul(powers[p - (p >>> 1)]);
    }
    const targetScale = coeffScale * Math.pow(this.scale, Math.max(1, deg));
    let acc = null;
    for (let p = 1; p <= deg; p++) {
      if (coeffs[p] === 0) continue;
      const scaleAlign = targetScale / Math.pow(this.scale, p);
      const factor = Math.round(coeffs[p] * scaleAlign);
      if (factor === 0) continue;
      const term = factor === 1 ? powers[p] : powers[p].mulConst(factor);
      const alignedTerm = term._wrap(term.id, { scale: targetScale, elem: targetScale > 1 ? 'fixed' : 'int' });
      acc = acc ? acc.add(alignedTerm) : alignedTerm;
    }
    if (!acc) throw new RangeError('poly requires at least one non-zero non-constant term');
    if (coeffs[0] !== 0) {
      acc = acc.addConst(coeffs[0]);
    }
    return acc;
  }

  /**
   * Depth-0 Encrypted Matrix-Vector Multiplication `W * x + b` via Halevi-Shoup diagonals.
   */
  matmul(weightMatrix, biasVec = null, { weightScale = 1 } = {}) {
    const d = weightMatrix.length;
    const ctx = this._ctx;
    const diags = encodeHaleviShoupDiagonals(weightMatrix, d, ctx.tMod, ctx.ringN, weightScale);
    const prefix = `mm_${ctx._nodes.length}`;
    let acc = null;
    for (let idx = 0; idx < diags.length; idx++) {
      const { rotStep, poly } = diags[idx];
      const pName = `${prefix}_d${idx}`;
      ctx._plainPolys.set(pName, poly);
      const xRot = rotStep === 0 ? this : this.rotate(rotStep);
      const prod = xRot._wrap(ctx._addNode('mulPlain', [xRot.id], { plainName: pName }), {
        scale: this.scale * weightScale,
        elem: this.scale * weightScale > 1 ? 'fixed' : 'int'
      });
      acc = acc ? acc.add(prod) : prod;
    }
    if (biasVec) {
      const outScale = this.scale * weightScale;
      const bSlots = new Uint32Array(ctx.ringN);
      for (let j = 0; j < ctx.halfN; j++) {
        const bv = quantizeValueModT(biasVec[j % d], { elem: outScale > 1 ? 'fixed' : 'int', scale: outScale, signed: true }, ctx.tMod);
        bSlots[j] = bv;
        bSlots[ctx.halfN + j] = bv;
      }
      const bName = `${prefix}_bias`;
      ctx._plainPolys.set(bName, sdkSimdEncode(bSlots, ctx.ringN, ctx.tMod));
      acc = acc._wrap(ctx._addNode('addPlainPoly', [acc.id], { plainName: bName }), {
        scale: outScale,
        elem: outScale > 1 ? 'fixed' : 'int'
      });
    }
    return acc;
  }
}

// ============================================================================
// 2. Program Context & 5-Pass Optimizing DAG Compiler
// ============================================================================

export class FheProgramContext {
  constructor(name, { securityBits = 128, ringN = null, tMod = null } = {}) {
    this.name = name;
    this.ringN = ringN ?? getSdkRingN(securityBits);
    this.securityBits = Math.max(securityBits, this.ringN > SDK_RING_N_128 ? 256 : 128);
    this.halfN = this.ringN >>> 1;
    this.tMod = tMod ?? getSdkSimdPlainMod(this.ringN);

    this._nodes = [];
    this._inputsSchema = {};
    this._plainSchema = {};
    this._outputsSchema = {};
    this._outputs = new Map();
    this._plainPolys = new Map();
    this._wireInputs = new Map();
  }

  _addNode(op, deps = [], params = {}) {
    const id = this._nodes.length;
    this._nodes.push({ id, op, deps: deps.slice(), params });
    return id;
  }

  _internConstScalarPoly(modVal) {
    const name = `__const_${modVal}`;
    if (!this._plainPolys.has(name)) {
      const slots = new Uint32Array(this.ringN).fill(modVal);
      this._plainPolys.set(name, sdkSimdEncode(slots, this.ringN, this.tMod));
    }
    return name;
  }

  _constExpr(value, scale = 1) {
    // Only used when materializing a constant inside select; requires at least one encrypted input
    const firstInput = this._wireInputs.values().next().value;
    if (!firstInput) throw new Error('Cannot construct constant FheExpr before declaring at least one input');
    return firstInput.mulConst(0)._wrap(firstInput.mulConst(0).id, { scale }).addConst(value);
  }

  _resolvePlainParam(ref) {
    const name = typeof ref === 'string' ? ref : ref?.name;
    const schema = this._plainSchema[name];
    if (!schema) throw new Error(`Undeclared runtime plain parameter "${name}"`);
    return { name, ...schema };
  }

  /**
   * Declares an encrypted client input (scalar, arbitrary-length vector, or columnar table).
   */
  input(name, typeSchema) {
    if (this._inputsSchema[name]) {
      throw new Error(`Duplicate input "${name}"`);
    }
    this._inputsSchema[name] = typeSchema;

    if (typeSchema.kind === 'table') {
      const cols = {};
      for (const [colName, colSchema] of Object.entries(typeSchema.columns)) {
        const wireName = `${name}.${colName}`;
        const id = this._addNode('input', [], { name: wireName });
        const expr = new FheExpr(this, id, colSchema);
        this._wireInputs.set(wireName, expr);
        cols[colName] = expr;
      }
      return Object.freeze(cols);
    }

    const id = this._addNode('input', [], { name });
    const expr = new FheExpr(this, id, typeSchema);
    this._wireInputs.set(name, expr);
    return expr;
  }

  /**
   * Declares a runtime public host parameter (scalar or vector/table column supplied by the compute host).
   */
  plain(name, typeSchema) {
    if (this._plainSchema[name]) {
      throw new Error(`Duplicate plain parameter "${name}"`);
    }
    this._plainSchema[name] = typeSchema;
    return Object.freeze({ kind: 'plainRef', name, schema: typeSchema });
  }

  /**
   * Oblivious conditional multiplexer (`cond ? onTrue : onFalse`).
   */
  select(cond, onTrue, onFalse) {
    return FheExpr.select(cond, onTrue, onFalse);
  }

  /**
   * Private Information Retrieval (PIR) lookup: selects one row from a public host column
   * using an encrypted one-hot selector vector (`0/1` mask) in depth-0 `mulPlain + sum`.
   */
  pirSelect(oneHotMaskExpr, plainTableColRef, { span = null } = {}) {
    return oneHotMaskExpr.mulPlain(plainTableColRef).sum({ span });
  }

  /**
   * Registers a named encrypted program output.
   * Pass `{ reduceChunks: 'sum' }` for automatic homomorphic cross-chunk summation when
   * streaming or operating on vectors/tables larger than `ringN`.
   */
  output(name, expr, { reduceChunks = null } = {}) {
    if (!(expr instanceof FheExpr)) {
      throw new TypeError(`Output "${name}" must be an FheExpr`);
    }
    this._outputs.set(name, expr.id);
    this._outputsSchema[name] = Object.freeze({
      kind: reduceChunks === 'sum' ? 'scalar' : expr.kind,
      elem: expr.elem,
      scale: expr.scale,
      signed: expr.signed,
      length: reduceChunks === 'sum' ? 1 : expr.length,
      reduceChunks
    });
    return this;
  }
}

function optimizeAndSchedule(ctx, { maxNoiseBudgetBits = null } = {}) {
  const ringN = ctx.ringN;
  const halfN = ctx.halfN;
  const chiralSwapG = (ringN << 1) - 1;
  const effectiveBudgetBits = maxNoiseBudgetBits ?? (ringN > SDK_RING_N_128 ? 70 : 72);

  const stats = {
    originalNodes: ctx._nodes.length,
    squaresStrengthReduced: 0,
    rotationsFused: 0,
    chiralPairsCancelled: 0,
    mulTreesBalanced: 0,
    cseEliminated: 0,
    dceEliminated: 0
  };

  let nodes = ctx._nodes.map((n) => ({ id: n.id, op: n.op, deps: n.deps.slice(), params: { ...n.params } }));
  const remap = new Map();
  const resolve = (id) => {
    let cur = id;
    while (remap.has(cur)) cur = remap.get(cur);
    return cur;
  };

  // PASS 1: Algebraic & Dihedral Galois Simplification
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    n.deps = n.deps.map(resolve);
    if (n.op === 'neg') {
      const child = nodes[n.deps[0]];
      if (child && child.op === 'neg') {
        remap.set(n.id, child.deps[0]);
        continue;
      }
    } else if (n.op === 'chiralSwap') {
      const child = nodes[n.deps[0]];
      if (child && child.op === 'chiralSwap') {
        remap.set(n.id, child.deps[0]);
        stats.chiralPairsCancelled++;
        continue;
      }
    } else if (n.op === 'rotate') {
      let step = ((n.params.step % halfN) + halfN) % halfN;
      let src = n.deps[0];
      const child = nodes[src];
      if (child && child.op === 'rotate') {
        step = (step + child.params.step) % halfN;
        src = child.deps[0];
        stats.rotationsFused++;
      }
      if (step === 0) {
        remap.set(n.id, src);
        continue;
      }
      n.deps = [src];
      n.params.step = step;
    } else if (n.op === 'mul') {
      if (n.deps[0] === n.deps[1]) {
        n.op = 'square';
        n.deps = [n.deps[0]];
        stats.squaresStrengthReduced++;
      } else if (n.deps[0] > n.deps[1]) {
        n.deps = [n.deps[1], n.deps[0]];
      }
    } else if (n.op === 'add') {
      if (n.deps[0] > n.deps[1]) {
        n.deps = [n.deps[1], n.deps[0]];
      }
    }
  }

  const outputs = new Map();
  for (const [k, v] of ctx._outputs.entries()) outputs.set(k, resolve(v));

  // PASS 2: Associative Multiplication-Tree Depth Balancing
  const useCount = new Uint32Array(nodes.length);
  for (const n of nodes) {
    if (remap.has(n.id)) continue;
    for (const d of n.deps) useCount[d]++;
  }
  for (const outId of outputs.values()) useCount[outId]++;

  const computeMulDepths = (arr) => {
    const dArr = new Int32Array(arr.length);
    for (let i = 0; i < arr.length; i++) {
      const n = arr[i];
      if (!n || remap.has(n.id)) continue;
      let maxD = 0;
      for (const dep of n.deps) if (dArr[dep] > maxD) maxD = dArr[dep];
      dArr[i] = maxD + (n.op === 'mul' || n.op === 'square' ? 1 : 0);
    }
    return dArr;
  };
  const mulDepthArr = computeMulDepths(nodes);

  const collectMulLeaves = (nodeId, isRoot = false) => {
    const n = nodes[nodeId];
    if (!n || n.op !== 'mul' || (!isRoot && useCount[nodeId] > 1)) return [nodeId];
    return [...collectMulLeaves(n.deps[0], false), ...collectMulLeaves(n.deps[1], false)];
  };

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (remap.has(n.id) || n.op !== 'mul') continue;
    const leaves = collectMulLeaves(n.id, true);
    if (leaves.length < 3) continue;
    const minPossibleDepth = Math.ceil(Math.log2(leaves.length)) + Math.min(...leaves.map((l) => mulDepthArr[l]));
    if (mulDepthArr[n.id] <= minPossibleDepth) continue;

    let queue = leaves.map((id) => ({ id, depth: mulDepthArr[id] }));
    while (queue.length > 1) {
      queue.sort((x, y) => x.depth - y.depth || x.id - y.id);
      const a = queue.shift();
      const b = queue.shift();
      const newId = nodes.length;
      if (a.id === b.id) {
        nodes.push({ id: newId, op: 'square', deps: [a.id], params: {} });
        stats.squaresStrengthReduced++;
      } else {
        const d0 = Math.min(a.id, b.id);
        const d1 = Math.max(a.id, b.id);
        nodes.push({ id: newId, op: 'mul', deps: [d0, d1], params: {} });
      }
      queue.push({ id: newId, depth: Math.max(a.depth, b.depth) + 1 });
    }
    remap.set(n.id, queue[0].id);
    stats.mulTreesBalanced++;
  }

  for (const n of nodes) n.deps = n.deps.map(resolve);
  for (const [k, v] of outputs.entries()) outputs.set(k, resolve(v));

  // PASS 3: Common Subexpression Elimination & Dead-Code Elimination
  const exprKeyMap = new Map();
  const cseRemap = new Map();
  const resolveCse = (id) => {
    let cur = id;
    while (cseRemap.has(cur)) cur = cseRemap.get(cur);
    return cur;
  };
  for (const n of nodes) {
    if (remap.has(n.id)) continue;
    n.deps = n.deps.map(resolveCse);
    if (n.op === 'add' || n.op === 'mul') {
      if (n.deps[0] > n.deps[1]) n.deps = [n.deps[1], n.deps[0]];
    }
    const key = `${n.op}|${n.deps.join(',')}|${JSON.stringify(n.params)}`;
    if (exprKeyMap.has(key)) {
      cseRemap.set(n.id, exprKeyMap.get(key));
      stats.cseEliminated++;
    } else {
      exprKeyMap.set(key, n.id);
    }
  }
  for (const [k, v] of outputs.entries()) outputs.set(k, resolveCse(v));

  const live = new Set();
  const stack = Array.from(outputs.values());
  while (stack.length > 0) {
    const id = stack.pop();
    if (live.has(id)) continue;
    live.add(id);
    const n = nodes[id];
    if (n) for (const d of n.deps) if (!live.has(d)) stack.push(d);
  }
  stats.dceEliminated = nodes.length - live.size;

  // PASS 4: Minimal Power-of-2 Galois Decomposition & Compaction
  const expandedNodes = [];
  const oldToNew = new Map();
  const requiredGaloisSet = new Set();
  let needsRelinKey = false;

  const liveSorted = Array.from(live).sort((a, b) => a - b);
  for (const oldId of liveSorted) {
    const n = nodes[oldId];
    const mappedDeps = n.deps.map((d) => oldToNew.get(d));
    if (n.op === 'rotate') {
      const steps = decomposeRotationStepsPow2(n.params.step, halfN);
      let curRef = mappedDeps[0];
      for (const s of steps) {
        const g = sdkSimdGaloisElementForStep(s, ringN);
        requiredGaloisSet.add(g);
        const nid = expandedNodes.length;
        expandedNodes.push({ id: nid, op: 'galois', deps: [curRef], params: { g, step: s } });
        curRef = nid;
      }
      oldToNew.set(oldId, curRef);
    } else if (n.op === 'chiralSwap') {
      requiredGaloisSet.add(chiralSwapG);
      const nid = expandedNodes.length;
      expandedNodes.push({ id: nid, op: 'galois', deps: mappedDeps, params: { g: chiralSwapG, isChiralSwap: true } });
      oldToNew.set(oldId, nid);
    } else {
      if (n.op === 'mul' || n.op === 'square') needsRelinKey = true;
      const nid = expandedNodes.length;
      expandedNodes.push({ id: nid, op: n.op, deps: mappedDeps, params: { ...n.params } });
      oldToNew.set(oldId, nid);
    }
  }

  const finalOutputs = {};
  for (const [k, v] of outputs.entries()) finalOutputs[k] = oldToNew.get(v);

  // PASS 5: Level Wave Scheduling & Coherent l_infinity Static Noise Pre-Flight
  // Tracks the worst-case constant-term e_0 doubling under Galois slot-sums (sigma_g(1) = 1).
  const levels = new Int32Array(expandedNodes.length);
  const mulDepth = new Int32Array(expandedNodes.length);
  const noiseBits = new Float64Array(expandedNodes.length);
  const mulNoiseStep = ringN > SDK_RING_N_128 ? 27.5 : 25.5;
  const galoisAdditiveNoiseBits = ringN > SDK_RING_N_128 ? 24.5 : 23.5;
  const combineCoherentBits = (aBits, bBits) => {
    const hi = Math.max(aBits, bBits);
    const lo = Math.min(aBits, bBits);
    const diff = hi - lo;
    if (diff > 24) return hi;
    return hi + Math.log2(1 + Math.pow(2, -diff));
  };
  let maxLevel = 0;
  let maxMulDepth = 0;
  let maxEstNoiseBits = 10.5;

  for (let i = 0; i < expandedNodes.length; i++) {
    const n = expandedNodes[i];
    if (n.op === 'input') {
      levels[i] = 0;
      mulDepth[i] = 0;
      noiseBits[i] = 10.5;
      continue;
    }
    let lv = 0;
    let md = 0;
    let nb = 0;
    for (const d of n.deps) {
      if (levels[d] > lv) lv = levels[d];
      if (mulDepth[d] > md) md = mulDepth[d];
      if (noiseBits[d] > nb) nb = noiseBits[d];
    }
    levels[i] = lv + 1;
    if (levels[i] > maxLevel) maxLevel = levels[i];

    if (n.op === 'mul' || n.op === 'square') {
      mulDepth[i] = md + 1;
      noiseBits[i] = nb + mulNoiseStep;
    } else if (n.op === 'mulPlain') {
      mulDepth[i] = md;
      noiseBits[i] = nb + (ringN > SDK_RING_N_128 ? 13.0 : 11.5);
    } else if (n.op === 'galois') {
      mulDepth[i] = md;
      noiseBits[i] = combineCoherentBits(nb, galoisAdditiveNoiseBits);
    } else if (n.op === 'mulPlainScalar') {
      mulDepth[i] = md;
      const sv = n.params.scalar > (ctx.tMod >>> 1) ? ctx.tMod - n.params.scalar : n.params.scalar;
      noiseBits[i] = nb + Math.log2(Math.max(1, Math.abs(sv)));
    } else if ((n.op === 'add' || n.op === 'sub') && n.deps.length === 2) {
      mulDepth[i] = md;
      noiseBits[i] = combineCoherentBits(noiseBits[n.deps[0]], noiseBits[n.deps[1]]);
    } else {
      mulDepth[i] = md;
      noiseBits[i] = nb;
    }
    if (mulDepth[i] > maxMulDepth) maxMulDepth = mulDepth[i];
    if (noiseBits[i] > maxEstNoiseBits) maxEstNoiseBits = noiseBits[i];
  }

  const waves = [];
  const LINEAR_OPS = new Set(['add', 'sub', 'neg', 'addPlainConst', 'subFromConst', 'mulPlainScalar', 'addPlainPoly']);
  for (let lv = 1; lv <= maxLevel; lv++) {
    const linear = [];
    const muls = [];
    const squares = [];
    const mulPlains = [];
    const galoisByG = new Map();
    for (let i = 0; i < expandedNodes.length; i++) {
      if (levels[i] !== lv) continue;
      const n = expandedNodes[i];
      if (LINEAR_OPS.has(n.op)) linear.push(n);
      else if (n.op === 'mul') muls.push(n);
      else if (n.op === 'square') squares.push(n);
      else if (n.op === 'mulPlain') mulPlains.push(n);
      else if (n.op === 'galois') {
        const g = n.params.g;
        if (!galoisByG.has(g)) galoisByG.set(g, []);
        galoisByG.get(g).push(n);
      }
    }
    if (linear.length) waves.push({ level: lv, kind: 'linearBatch', nodes: linear });
    if (mulPlains.length) waves.push({ level: lv, kind: 'mulPlainBatch', nodes: mulPlains });
    for (const [g, gNodes] of galoisByG.entries()) waves.push({ level: lv, kind: 'galoisBatch', g, nodes: gNodes });
    if (squares.length) waves.push({ level: lv, kind: 'squareBatch', nodes: squares });
    if (muls.length) waves.push({ level: lv, kind: 'mulBatch', nodes: muls });
  }

  const estRemainingBits = effectiveBudgetBits - maxEstNoiseBits;
  let kleeneStatus = FHE_NOISE_STATUS.SAFE;
  if (estRemainingBits < 0) kleeneStatus = FHE_NOISE_STATUS.OVERFLOW;
  else if (estRemainingBits < 12) kleeneStatus = FHE_NOISE_STATUS.TIGHT;

  const inputSlots = {};
  for (const n of expandedNodes) {
    if (n.op === 'input') inputSlots[n.params.name] = n.id;
  }

  const irCanonical = JSON.stringify({
    name: ctx.name,
    ringN,
    tMod: ctx.tMod,
    inputsSchema: ctx._inputsSchema,
    plainSchema: ctx._plainSchema,
    outputsSchema: ctx._outputsSchema,
    nodes: expandedNodes.map((n) => [n.id, n.op, n.deps, n.params]),
    outputs: finalOutputs
  });
  const programDigest32 = goldenSpongeHash(['numerak-fhe-sdk-program-v1', irCanonical], 32);
  const programDigestHex = bytesToHex(programDigest32);
  const requiredGaloisElements = Array.from(requiredGaloisSet).sort((a, b) => a - b);

  const manifest = Object.freeze({
    format: 'numerak-fhe-manifest-v1',
    name: ctx.name,
    securityBits: ctx.securityBits,
    ringN,
    tMod: ctx.tMod,
    programDigest32,
    programDigestHex,
    needsRelinKey,
    requiredGaloisElements,
    inputsSchema: Object.freeze({ ...ctx._inputsSchema }),
    plainSchema: Object.freeze({ ...ctx._plainSchema }),
    outputsSchema: Object.freeze({ ...ctx._outputsSchema }),
    maxMulDepth,
    maxLevel,
    waveCount: waves.length,
    estNoiseBits: maxEstNoiseBits,
    estRemainingBits,
    kleeneStatus
  });

  const plan = Object.freeze({
    format: 'numerak-golden-fhe-plan-v1',
    name: ctx.name,
    ringN,
    tMod: ctx.tMod,
    nodes: expandedNodes,
    inputSlots,
    outputSlots: finalOutputs,
    plainPolys: new Map(ctx._plainPolys),
    waves,
    requiredGaloisElements,
    needsRelinKey,
    totalArenaSlots: expandedNodes.length,
    maxMulDepth,
    maxLevel,
    estNoiseBits: maxEstNoiseBits,
    estRemainingBits,
    kleeneStatus,
    circuitDigest32: programDigest32,
    circuitDigestHex: programDigestHex,
    compilerStats: Object.freeze({ ...stats, compiledNodes: expandedNodes.length, waveCount: waves.length })
  });

  const bundle = Object.freeze({
    format: 'numerak-fhe-program-bundle-v1',
    manifest,
    plan,
    toBytes: () => serializeProgramBundle({ manifest, plan })
  });
  return bundle;
}

/**
 * Defines and ahead-of-time compiles a typed FHE numerical / Data I/O program.
 *
 * Example:
 * ```js
 * const prog = defineFheProgram('portfolio_eval', {
 *   securityBits: 128,
 *   inputs: { weights: FheType.vec(FheType.fixed({ scale: 10 }), 64), prices: FheType.vec(FheType.fixed({ scale: 10 }), 64) },
 *   body: (ctx, { weights, prices }) => {
 *     ctx.output('total', weights.dot(prices, { span: 64 }), { reduceChunks: 'sum' });
 *   }
 * });
 * ```
 */
export function defineFheProgram(name, {
  securityBits = 128,
  ringN = null,
  tMod = null,
  inputs = {},
  plainParams = {},
  maxNoiseBudgetBits = null,
  body
} = {}) {
  if (typeof body !== 'function') {
    throw new TypeError('defineFheProgram requires a body(ctx, inputs, plains) builder function');
  }
  const ctx = new FheProgramContext(name, { securityBits, ringN, tMod });
  const inputHandles = {};
  for (const [k, schema] of Object.entries(inputs)) {
    inputHandles[k] = ctx.input(k, schema);
  }
  const plainHandles = {};
  for (const [k, schema] of Object.entries(plainParams)) {
    plainHandles[k] = ctx.plain(k, schema);
  }
  const returned = body(ctx, inputHandles, plainHandles);
  if (returned && typeof returned === 'object' && !(returned instanceof FheExpr) && ctx._outputs.size === 0) {
    for (const [outName, expr] of Object.entries(returned)) {
      ctx.output(outName, expr);
    }
  }
  if (ctx._outputs.size === 0) {
    throw new Error(`Program "${name}" declared zero outputs`);
  }
  return optimizeAndSchedule(ctx, { maxNoiseBudgetBits });
}

export { FheType };
