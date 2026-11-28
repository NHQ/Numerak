/**
 * GoGTPClient: Zero-Dependency Go Text Protocol (GTP v2) Subprocess Adapter.
 *
 * Allows any GTP v2 engine (Pachi, GNU Go, KataGo, Leela Zero, or a custom GTP agent)
 * to join Numerak's Model-vs-Model Battle Arena as an optional challenger.
 * Completely non-fatal when no external binary is installed.
 */

import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { formatGoCoord, parseGoCoord } from './GoEngineNxN.js';

export const DEFAULT_PACHI_PATHS = [
    '/opt/homebrew/bin/pachi',
    '/usr/local/bin/pachi',
    '/usr/bin/pachi',
    'pachi'
];

/**
 * Probes standard Homebrew and PATH locations for an installed GTP binary (default: pachi).
 * Returns the resolved executable path or `null` if unavailable.
 */
export function findExternalGtpBinary(candidates = DEFAULT_PACHI_PATHS) {
    const pathDirs = (process.env.PATH || '').split(':').filter(Boolean);
    for (const cand of candidates) {
        if (!cand) continue;
        if (cand.includes('/')) {
            try {
                fs.accessSync(cand, fs.constants.X_OK);
                return cand;
            } catch {
                // Continue probing
            }
        } else {
            for (const dir of pathDirs) {
                const full = `${dir}/${cand}`;
                try {
                    fs.accessSync(full, fs.constants.X_OK);
                    return full;
                } catch {
                    // Continue probing
                }
            }
        }
    }
    return null;
}

/**
 * Parses a shell-style command string such as `"pachi --noponder -t =2000"` into `{ bin, args }`.
 */
export function parseGtpCommandSpec(cmdSpec) {
    if (!cmdSpec) return null;
    if (typeof cmdSpec === 'object' && cmdSpec.bin) {
        return { bin: cmdSpec.bin, args: Array.isArray(cmdSpec.args) ? cmdSpec.args : [] };
    }
    const parts = String(cmdSpec).trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return null;
    return { bin: parts[0], args: parts.slice(1) };
}

export class GoGTPClient {
    constructor(bin, args = [], { timeoutMs = 60000, cwd = undefined } = {}) {
        this.bin = bin;
        this.args = args;
        this.timeoutMs = timeoutMs;
        this.cwd = cwd;
        this._proc = null;
        this._buffer = '';
        this._pending = [];
        this._closed = false;
        this._stderrTail = [];
        this.engineName = bin;
        this.engineVersion = '';
    }

    async start() {
        if (this._proc) return this;
        this._closed = false;
        this._buffer = '';
        this._pending = [];

        this._proc = spawn(this.bin, this.args, {
            cwd: this.cwd,
            stdio: ['pipe', 'pipe', 'pipe']
        });

        this._proc.stdout.setEncoding('utf8');
        this._proc.stdout.on('data', (chunk) => this._onStdout(chunk));
        this._proc.stderr.setEncoding('utf8');
        this._proc.stderr.on('data', (chunk) => {
            const lines = String(chunk).split('\n').filter(Boolean);
            for (const ln of lines) {
                this._stderrTail.push(ln);
                if (this._stderrTail.length > 20) this._stderrTail.shift();
            }
        });
        this._proc.on('error', (err) => this._rejectAll(err));
        this._proc.on('exit', (code, sig) => {
            this._closed = true;
            this._rejectAll(new Error(`GTP process exited (code=${code}, sig=${sig})`));
        });

        // Handshake
        this.engineName = (await this.send('name')).trim() || this.bin;
        try {
            this.engineVersion = (await this.send('version')).trim();
        } catch {
            this.engineVersion = '';
        }
        return this;
    }

    _rejectAll(err) {
        while (this._pending.length > 0) {
            const p = this._pending.shift();
            if (p.timer) clearTimeout(p.timer);
            p.reject(err);
        }
    }

    _onStdout(chunk) {
        this._buffer += String(chunk).replace(/\r\n/g, '\n');
        while (true) {
            const sep = this._buffer.indexOf('\n\n');
            if (sep < 0) break;
            const raw = this._buffer.slice(0, sep);
            this._buffer = this._buffer.slice(sep + 2);
            const item = this._pending.shift();
            if (!item) continue;
            if (item.timer) clearTimeout(item.timer);
            const trimmed = raw.trim();
            if (trimmed.startsWith('=')) {
                item.resolve(trimmed.slice(1).trim());
            } else if (trimmed.startsWith('?')) {
                item.reject(new Error(`GTP error for "${item.cmd}": ${trimmed.slice(1).trim()}`));
            } else {
                item.resolve(trimmed);
            }
        }
    }

    send(cmd) {
        if (!this._proc || this._closed) {
            return Promise.reject(new Error(`GTP process not running for "${cmd}"`));
        }
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                const idx = this._pending.findIndex((p) => p.cmd === cmd && p.resolve === resolve);
                if (idx >= 0) this._pending.splice(idx, 1);
                reject(new Error(`GTP command timeout (${this.timeoutMs} ms): ${cmd}`));
            }, this.timeoutMs);
            this._pending.push({ cmd, resolve, reject, timer });
            this._proc.stdin.write(`${cmd}\n`);
        });
    }

    async newGame(boardSize, komiHalfPts = 15) {
        await this.send(`boardsize ${boardSize}`);
        await this.send('clear_board');
        await this.send(`komi ${(komiHalfPts / 2).toFixed(1)}`);
    }

    async playMove(color, moveIdx, boardSize) {
        const gtpColor = color === 1 || color === 'B' || color === 'black' ? 'B' : 'W';
        const coord = moveIdx === boardSize * boardSize ? 'pass' : formatGoCoord(moveIdx, boardSize);
        await this.send(`play ${gtpColor} ${coord}`);
    }

    async genMove(color, boardSize) {
        const gtpColor = color === 1 || color === 'B' || color === 'black' ? 'B' : 'W';
        const reply = (await this.send(`genmove ${gtpColor}`)).trim();
        const low = reply.toLowerCase();
        if (low === 'resign') {
            return { resign: true, pass: false, moveIdx: boardSize * boardSize, coord: 'RESIGN' };
        }
        if (low === 'pass') {
            return { resign: false, pass: true, moveIdx: boardSize * boardSize, coord: 'PASS' };
        }
        const moveIdx = parseGoCoord(reply, boardSize);
        if (moveIdx < 0) {
            throw new Error(`Unrecognized GTP genmove coordinate "${reply}" for ${boardSize}x${boardSize}`);
        }
        return { resign: false, pass: false, moveIdx, coord: reply.toUpperCase() };
    }

    async quit() {
        if (!this._proc || this._closed) return;
        try {
            await Promise.race([
                this.send('quit'),
                new Promise((r) => setTimeout(r, 1500))
            ]);
        } catch {
            // Ignore shutdown errors
        }
        if (this._proc && !this._closed) {
            try { this._proc.kill('SIGTERM'); } catch { /* ignore */ }
        }
        this._proc = null;
        this._closed = true;
    }
}

/**
 * Attempts to launch an optional external GTP engine (e.g. Pachi).
 * Returns `{ ok: true, client }` or `{ ok: false, reason }` without throwing.
 */
export async function tryCreateOptionalGtpChallenger({
    cmdSpec = null,
    pachiPlayouts = 1200,
    timeoutMs = 60000
} = {}) {
    let bin = null;
    let args = [];

    if (cmdSpec) {
        const parsed = parseGtpCommandSpec(cmdSpec);
        if (!parsed) return { ok: false, reason: 'Empty GTP command spec' };
        bin = findExternalGtpBinary([parsed.bin]) || parsed.bin;
        args = parsed.args;
    } else {
        bin = findExternalGtpBinary(DEFAULT_PACHI_PATHS);
        if (!bin) {
            return {
                ok: false,
                reason: 'Pachi binary not found yet in PATH or Homebrew (/opt/homebrew/bin/pachi)'
            };
        }
        // Deterministic, crisp, non-pondering Pachi configuration for fast reproducible arena games
        args = ['--noponder', '-t', `=${Math.max(100, pachiPlayouts | 0)}`];
    }

    const client = new GoGTPClient(bin, args, { timeoutMs });
    try {
        await client.start();
        return { ok: true, client, bin, args };
    } catch (err) {
        await client.quit().catch(() => {});
        return { ok: false, reason: err?.message || String(err), bin, args };
    }
}
