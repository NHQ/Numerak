/**
 * GoldenFortranSatBackend.js — Native Modern Fortran 2018 (`gfortran -O3`) Bridge
 * for Pure-Integer `BandCDCL_Gloat252` (`engine/fortran/golden_band_cdcl.f90`)
 * and Live `gfortran` Counterexample Verification Harness.
 *
 * Guarantees:
 *   - Zero IEEE floating-point types or intrinsics in `golden_band_cdcl.f90` (audited statically).
 *   - Content-hashed binary caching in `os.tmpdir()/numerak_fortran_cache`.
 *   - Supports both single-shot binary stdio (`solveCnfWithFortranBandCDCL`) and persistent
 *     pipelined binary daemon (`FortranBandCdclDaemon`) for multi-cycle BMC & neural AST miter loops.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { reindexCnfByPureIntVIG } from '../../deep_learning/GoldenBooleanLogic.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const FORTRAN_CDCL_SOURCE_PATH = path.join(__dirname, 'golden_band_cdcl.f90');
export const FORTRAN_MAGIC_HEADER = 15972584;
export const FORTRAN_STATUS = Object.freeze({
    UNKNOWN: 0,
    SAT: 1,
    UNSAT: 2
});

let cachedGfortranBin = undefined;
let cachedCdclBinaryInfo = null;

/**
 * Resolves the local `gfortran` compiler binary path, or `null` if unavailable.
 */
export function resolveGfortranCompiler() {
    if (cachedGfortranBin !== undefined) return cachedGfortranBin;
    const candidates = [
        process.env.GFORTRAN,
        '/opt/homebrew/bin/gfortran',
        '/usr/local/bin/gfortran',
        '/usr/bin/gfortran',
        'gfortran'
    ].filter(Boolean);

    for (const bin of candidates) {
        const probe = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 5000 });
        if (probe.status === 0) {
            cachedGfortranBin = bin;
            return bin;
        }
    }
    cachedGfortranBin = null;
    return null;
}

/**
 * Audits non-comment lines of a Fortran `.f90` source file to verify strictly zero
 * IEEE floating-point declarations, literals, or intrinsics.
 */
export function auditFortranZeroFloats(sourcePath = FORTRAN_CDCL_SOURCE_PATH) {
    const raw = fs.readFileSync(sourcePath, 'utf8');
    const lines = raw.split(/\r?\n/);
    const violations = [];
    const forbiddenRe = /\b(real|double\s+precision|complex|float|dble|sngl|cpu_time|ieee_arithmetic)\b/i;
    const floatLitRe = /(?:^|[^A-Za-z0-9_])(\d+\.\d+|\d+[eEdD][+-]?\d+)(?:$|[^A-Za-z0-9_])/;

    for (let i = 0; i < lines.length; i++) {
        const rawLine = lines[i];
        const bangIdx = rawLine.indexOf(String.fromCharCode(33));
        const codeOnly = (bangIdx >= 0 ? rawLine.slice(0, bangIdx) : rawLine)
            .replace(/'[^']*'/g, "''")
            .replace(/"[^"]*"/g, '""');
        if (!codeOnly.trim()) continue;
        const mKw = codeOnly.match(forbiddenRe);
        if (mKw) {
            violations.push({ line: i + 1, token: mKw[1], code: codeOnly.trim() });
        }
        const mLit = codeOnly.match(floatLitRe);
        if (mLit) {
            violations.push({ line: i + 1, token: mLit[1], code: codeOnly.trim() });
        }
    }
    return {
        ok: violations.length === 0,
        floatOps: violations.length,
        checkedLines: lines.length,
        violations
    };
}

/**
 * Compiles `engine/fortran/golden_band_cdcl.f90` once (content-hashed) with `gfortran -O3 -std=f2018`.
 */
export function ensureFortranBandCdclBinary({ forceRebuild = false } = {}) {
    if (!forceRebuild && cachedCdclBinaryInfo && fs.existsSync(cachedCdclBinaryInfo.binaryPath)) {
        return cachedCdclBinaryInfo;
    }
    const gfortran = resolveGfortranCompiler();
    if (!gfortran) {
        throw new Error('gfortran compiler not found on system');
    }
    const audit = auditFortranZeroFloats(FORTRAN_CDCL_SOURCE_PATH);
    if (!audit.ok) {
        throw new Error(`Fortran zero-float audit failed on golden_band_cdcl.f90: ${JSON.stringify(audit.violations[0])}`);
    }

    const srcBytes = fs.readFileSync(FORTRAN_CDCL_SOURCE_PATH);
    const hash = createHash('sha256').update(srcBytes).digest('hex').slice(0, 16);
    const cacheDir = path.join(os.tmpdir(), 'numerak_fortran_cache');
    fs.mkdirSync(cacheDir, { recursive: true });
    const modDir = path.join(cacheDir, `mod_${hash}`);
    fs.mkdirSync(modDir, { recursive: true });
    const binaryPath = path.join(cacheDir, `golden_band_cdcl_${hash}`);

    if (forceRebuild || !fs.existsSync(binaryPath)) {
        const tmpBin = `${binaryPath}.tmp_${process.pid}`;
        const cpuFlag = process.arch === 'arm64' ? '-mcpu=native' : '-march=native';
        const compileRes = spawnSync(
            gfortran,
            ['-O3', cpuFlag, '-std=f2018', `-J${modDir}`, FORTRAN_CDCL_SOURCE_PATH, '-o', tmpBin],
            { encoding: 'utf8', timeout: 30000 }
        );
        if (compileRes.status !== 0) {
            throw new Error(`gfortran failed compiling golden_band_cdcl.f90: ${compileRes.stderr || compileRes.stdout}`);
        }
        fs.renameSync(tmpBin, binaryPath);
    }

    cachedCdclBinaryInfo = {
        gfortran,
        binaryPath,
        sourceHash: hash,
        zeroFloatAudit: audit
    };
    return cachedCdclBinaryInfo;
}

/**
 * Encodes a CNF problem instance + solver parameters into the binary `Int32Array` packet
 * consumed by `golden_band_cdcl` (`--binary-stdio` and `--daemon`).
 */
export function encodeFortranCdclPacket(instance, {
    maxConflicts = 40000,
    maxWallMs = 1000,
    seed = 1,
    enablePrefixCheck = true,
    initialPhase = null,
    assumptions = null
} = {}) {
    const numVars = instance.numVars | 0;
    const clauses = instance.clauses || [];
    const numClauses = clauses.length | 0;
    let totalLits = 0;
    for (let i = 0; i < numClauses; i++) totalLits += clauses[i].length;

    const hasPhase = Boolean(initialPhase && initialPhase.length >= numVars && numVars > 0);
    const hasAssumps = Boolean(Array.isArray(assumptions) && assumptions.length > 0);
    const flags = (enablePrefixCheck ? 1 : 0) | (hasPhase ? 2 : 0) | (hasAssumps ? 4 : 0);

    const totalWords = 8 + numClauses + totalLits +
        (hasPhase ? numVars : 0) +
        (hasAssumps ? 1 + assumptions.length : 0);

    const words = new Int32Array(totalWords);
    words[0] = FORTRAN_MAGIC_HEADER;
    words[1] = numVars;
    words[2] = numClauses;
    words[3] = totalLits;
    words[4] = Math.max(1, maxConflicts | 0);
    words[5] = Math.max(10, maxWallMs | 0);
    words[6] = (seed | 0) || 1;
    words[7] = flags;

    let p = 8;
    for (let i = 0; i < numClauses; i++) {
        words[p++] = clauses[i].length | 0;
    }
    for (let i = 0; i < numClauses; i++) {
        const cl = clauses[i];
        for (let k = 0; k < cl.length; k++) {
            words[p++] = cl[k] | 0;
        }
    }
    if (hasPhase) {
        for (let v = 0; v < numVars; v++) {
            words[p++] = initialPhase[v] ? 1 : 0;
        }
    }
    if (hasAssumps) {
        words[p++] = assumptions.length | 0;
        for (let a = 0; a < assumptions.length; a++) {
            words[p++] = assumptions[a] | 0;
        }
    }
    return Buffer.from(words.buffer, words.byteOffset, words.byteLength);
}

/**
 * Decodes the binary `Int32Array` response packet returned by `golden_band_cdcl`.
 */
export function decodeFortranCdclResponse(buf) {
    if (!buf || buf.byteLength < 32) {
        throw new Error(`Truncated Fortran BandCDCL response (${buf ? buf.byteLength : 0} bytes)`);
    }
    const hdr = new Int32Array(buf.buffer, buf.byteOffset, 8);
    const stCode = hdr[0];
    const conflicts = hdr[1];
    const propagations = hdr[2];
    const deletedLearnts = hdr[3];
    const prunedAtBand = hdr[4] >= 0 ? hdr[4] : null;
    const elapsedUs = hdr[5];
    const integerOps = hdr[6];
    const nvOut = hdr[7];

    const status = stCode === FORTRAN_STATUS.SAT
        ? 'SAT'
        : stCode === FORTRAN_STATUS.UNSAT
            ? 'UNSAT'
            : 'UNKNOWN';

    let assignment = null;
    if (status === 'SAT') {
        if (buf.byteLength < 32 + nvOut * 4) {
            throw new Error(`Truncated Fortran SAT assignment payload: expected ${32 + nvOut * 4} bytes, got ${buf.byteLength}`);
        }
        const rawAssign = new Int32Array(buf.buffer, buf.byteOffset + 32, nvOut);
        assignment = new Uint8Array(nvOut);
        for (let i = 0; i < nvOut; i++) assignment[i] = rawAssign[i] === 1 ? 1 : 0;
    }

    return {
        status,
        solved: status === 'SAT' || status === 'UNSAT',
        assignment,
        conflicts,
        propagations,
        deletedLearnts,
        prunedAtBand,
        integerOps,
        floatOps: 0,
        nativeElapsedUs: elapsedUs,
        wallMs: +(elapsedUs / 1000).toFixed(3)
    };
}

/**
 * Persistent pipelined `golden_band_cdcl --daemon` worker avoiding process-spawn overhead
 * across high-frequency SAT / BMC / neural-miter verification queries.
 */
export class FortranBandCdclDaemon {
    constructor() {
        const info = ensureFortranBandCdclBinary();
        this.binaryPath = info.binaryPath;
        this.child = spawn(this.binaryPath, ['--daemon'], {
            stdio: ['pipe', 'pipe', 'pipe']
        });
        this.child.unref();
        if (this.child.stdin.unref) this.child.stdin.unref();
        if (this.child.stdout.unref) this.child.stdout.unref();
        if (this.child.stderr.unref) this.child.stderr.unref();

        this._chunks = [];
        this._bufferedBytes = 0;
        this._waiters = [];
        this._closed = false;

        this.child.stdout.on('data', (chunk) => {
            this._chunks.push(chunk);
            this._bufferedBytes += chunk.length;
            this._drain();
        });
        this.child.on('close', () => {
            this._closed = true;
            while (this._waiters.length > 0) {
                const w = this._waiters.shift();
                w.reject(new Error('FortranBandCdclDaemon closed unexpectedly'));
            }
        });
    }

    _consumeBytes(n) {
        const out = Buffer.allocUnsafe(n);
        let copied = 0;
        while (copied < n && this._chunks.length > 0) {
            const head = this._chunks[0];
            const take = Math.min(head.length, n - copied);
            head.copy(out, copied, 0, take);
            copied += take;
            if (take === head.length) this._chunks.shift();
            else this._chunks[0] = head.subarray(take);
        }
        this._bufferedBytes -= copied;
        return out;
    }

    _peekHeader() {
        if (this._bufferedBytes < 32) return null;
        if (this._chunks[0].length >= 32) {
            return new Int32Array(
                this._chunks[0].buffer,
                this._chunks[0].byteOffset,
                8
            );
        }
        const flat = Buffer.concat(this._chunks, this._bufferedBytes);
        this._chunks = [flat];
        return new Int32Array(flat.buffer, flat.byteOffset, 8);
    }

    _drain() {
        while (this._waiters.length > 0) {
            const hdr = this._peekHeader();
            if (!hdr) break;
            const stCode = hdr[0];
            const nvOut = stCode === FORTRAN_STATUS.SAT ? Math.max(0, hdr[7]) : 0;
            const totalNeeded = 32 + nvOut * 4;
            if (this._bufferedBytes < totalNeeded) break;
            const packet = this._consumeBytes(totalNeeded);
            const waiter = this._waiters.shift();
            try {
                waiter.resolve(decodeFortranCdclResponse(packet));
            } catch (err) {
                waiter.reject(err);
            }
        }
    }

    solve(instance, options = {}) {
        if (this._closed) {
            throw new Error('FortranBandCdclDaemon is already closed');
        }
        const reqBuf = encodeFortranCdclPacket(instance, options);
        if (this.child.stdout.ref) this.child.stdout.ref();
        return new Promise((resolve, reject) => {
            this._waiters.push({
                resolve: (res) => {
                    if (this._waiters.length === 0 && this.child.stdout.unref) {
                        this.child.stdout.unref();
                    }
                    resolve(res);
                },
                reject: (err) => {
                    if (this._waiters.length === 0 && this.child.stdout.unref) {
                        this.child.stdout.unref();
                    }
                    reject(err);
                }
            });
            this.child.stdin.write(reqBuf);
        });
    }

    close() {
        if (this._closed) return;
        this._closed = true;
        try {
            this.child.stdin.end();
            this.child.kill();
        } catch {
            // Ignore shutdown races
        }
    }
}

let sharedDaemon = null;

export function getSharedFortranBandCdclDaemon() {
    if (!sharedDaemon || sharedDaemon._closed) {
        sharedDaemon = new FortranBandCdclDaemon();
    }
    return sharedDaemon;
}

export function closeSharedFortranBandCdclDaemon() {
    if (sharedDaemon) {
        sharedDaemon.close();
        sharedDaemon = null;
    }
}

/**
 * Solves a CNF instance `{ numVars, clauses }` with the compiled pure-integer Fortran 2018
 * `BandCDCL_Gloat252` engine. Supports optional VIG variable reindexing, initial polarity priors,
 * unit assumptions, and either persistent daemon IPC (`useDaemon: true`, default for async)
 * or synchronous binary stdio (`solveCnfWithFortranBandCDCLSync`).
 */
export function solveCnfWithFortranBandCDCLSync(instance, {
    maxConflicts = 40000,
    maxWallMs = 1000,
    seed = 1,
    enablePrefixCheck = true,
    useVIGReindex = false,
    initialPhase = null,
    assumptions = null
} = {}) {
    const t0 = performance.now();
    const info = ensureFortranBandCdclBinary();

    let workInst = instance;
    let newToOld = null;
    let oldToNew = null;
    let mappedPhase = initialPhase;
    let mappedAssumps = assumptions;
    let vigReindexMs = 0;

    if (useVIGReindex && instance.numVars > 8 && instance.clauses.length >= 8) {
        const vig = reindexCnfByPureIntVIG(instance);
        workInst = vig.reindexed;
        newToOld = vig.newToOld;
        oldToNew = vig.oldToNew;
        vigReindexMs = vig.reindexMs;
        if (initialPhase && initialPhase.length >= instance.numVars) {
            mappedPhase = new Uint8Array(instance.numVars);
            for (let nv = 1; nv <= instance.numVars; nv++) {
                mappedPhase[nv - 1] = initialPhase[newToOld[nv] - 1];
            }
        }
        if (Array.isArray(assumptions) && assumptions.length > 0 && oldToNew) {
            mappedAssumps = assumptions.map((lit) => {
                const v = Math.abs(lit);
                const nv = oldToNew[v];
                return lit > 0 ? nv : -nv;
            });
        }
    }

    const reqBuf = encodeFortranCdclPacket(workInst, {
        maxConflicts,
        maxWallMs,
        seed,
        enablePrefixCheck,
        initialPhase: mappedPhase,
        assumptions: mappedAssumps
    });

    const proc = spawnSync(info.binaryPath, ['--binary-stdio'], {
        input: reqBuf,
        maxBuffer: Math.max(1024 * 1024, workInst.numVars * 16 + 4096),
        timeout: Math.max(5000, maxWallMs + 3000)
    });
    if (proc.status !== 0) {
        throw new Error(`golden_band_cdcl exited with status ${proc.status}: ${proc.stderr?.toString('utf8') || ''}`);
    }

    const decoded = decodeFortranCdclResponse(proc.stdout);
    let finalAssignment = decoded.assignment;
    if (decoded.status === 'SAT' && newToOld && decoded.assignment) {
        finalAssignment = new Uint8Array(instance.numVars);
        for (let nv = 1; nv <= instance.numVars; nv++) {
            finalAssignment[newToOld[nv] - 1] = decoded.assignment[nv - 1];
        }
    }

    return {
        ...decoded,
        ...(finalAssignment ? { assignment: finalAssignment } : {}),
        ...(useVIGReindex ? { vigReindexMs } : {}),
        totalBridgeWallMs: +(performance.now() - t0).toFixed(3),
        sourceHash: info.sourceHash
    };
}

/**
 * Async solver entrypoint using the persistent `FortranBandCdclDaemon` by default
 * (zero per-call process-spawn latency).
 */
export async function solveCnfWithFortranBandCDCL(instance, options = {}) {
    if (options.useDaemon === false) {
        return solveCnfWithFortranBandCDCLSync(instance, options);
    }
    const t0 = performance.now();
    let workInst = instance;
    let newToOld = null;
    let oldToNew = null;
    let mappedPhase = options.initialPhase ?? null;
    let mappedAssumps = options.assumptions ?? null;
    let vigReindexMs = 0;

    if (options.useVIGReindex && instance.numVars > 8 && instance.clauses.length >= 8) {
        const vig = reindexCnfByPureIntVIG(instance);
        workInst = vig.reindexed;
        newToOld = vig.newToOld;
        oldToNew = vig.oldToNew;
        vigReindexMs = vig.reindexMs;
        if (mappedPhase && mappedPhase.length >= instance.numVars) {
            const mp = new Uint8Array(instance.numVars);
            for (let nv = 1; nv <= instance.numVars; nv++) {
                mp[nv - 1] = mappedPhase[newToOld[nv] - 1];
            }
            mappedPhase = mp;
        }
        if (Array.isArray(mappedAssumps) && mappedAssumps.length > 0 && oldToNew) {
            mappedAssumps = mappedAssumps.map((lit) => {
                const v = Math.abs(lit);
                const nv = oldToNew[v];
                return lit > 0 ? nv : -nv;
            });
        }
    }

    const daemon = getSharedFortranBandCdclDaemon();
    const decoded = await daemon.solve(workInst, {
        ...options,
        initialPhase: mappedPhase,
        assumptions: mappedAssumps
    });

    let finalAssignment = decoded.assignment;
    if (decoded.status === 'SAT' && newToOld && decoded.assignment) {
        finalAssignment = new Uint8Array(instance.numVars);
        for (let nv = 1; nv <= instance.numVars; nv++) {
            finalAssignment[newToOld[nv] - 1] = decoded.assignment[nv - 1];
        }
    }

    return {
        ...decoded,
        ...(finalAssignment ? { assignment: finalAssignment } : {}),
        ...(options.useVIGReindex ? { vigReindexMs } : {}),
        totalBridgeWallMs: +(performance.now() - t0).toFixed(3)
    };
}

/**
 * Compiles and executes a standalone Fortran 90 program snippet using `gfortran`
 * to confirm SAT-discovered bug counterexamples directly on native compiled Fortran binaries.
 */
export function compileAndRunFortranDriver(fortranProgramSource, { timeoutMs = 10000 } = {}) {
    const gfortran = resolveGfortranCompiler();
    if (!gfortran) {
        throw new Error('gfortran compiler not available for native harness execution');
    }
    const digest = createHash('sha256').update(fortranProgramSource).digest('hex').slice(0, 16);
    const workDir = path.join(os.tmpdir(), 'numerak_fortran_cache', `harness_${digest}_${process.pid}`);
    fs.mkdirSync(workDir, { recursive: true });
    const srcPath = path.join(workDir, 'driver.f90');
    const binPath = path.join(workDir, 'driver_bin');

    try {
        fs.writeFileSync(srcPath, fortranProgramSource, 'utf8');
        const comp = spawnSync(gfortran, ['-O2', `-J${workDir}`, srcPath, '-o', binPath], {
            encoding: 'utf8',
            timeout: timeoutMs
        });
        if (comp.status !== 0) {
            return {
                compiled: false,
                exitCode: comp.status,
                stdout: comp.stdout || '',
                stderr: comp.stderr || ''
            };
        }
        const run = spawnSync(binPath, [], { encoding: 'utf8', timeout: timeoutMs });
        return {
            compiled: true,
            exitCode: run.status ?? -1,
            stdout: (run.stdout || '').trim(),
            stderr: (run.stderr || '').trim()
        };
    } finally {
        try {
            fs.rmSync(workDir, { recursive: true, force: true });
        } catch {
            // Ignore cleanup errors
        }
    }
}
