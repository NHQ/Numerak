// Browser/Vite client stub for Node-only imports in runtime_init.js, wgsl_stdlib.js, and GoldenFortranSatBackend.js
export const globals = {};

export function create() {
  return null;
}

export async function readFile() {
  return '';
}

export function readFileSync() {
  return '';
}

export function writeFileSync() {}

export function mkdirSync() {}

export function existsSync() {
  return false;
}

export function unlinkSync() {}

export function chmodSync() {}

export function fileURLToPath(u) {
  return String(u || '');
}

export function dirname(p = '') {
  const s = String(p);
  const idx = s.lastIndexOf('/');
  return idx >= 0 ? s.slice(0, idx) : '';
}

export function basename(p = '') {
  const s = String(p);
  const idx = s.lastIndexOf('/');
  return idx >= 0 ? s.slice(idx + 1) : s;
}

export function join(...parts) {
  return parts.filter(Boolean).join('/');
}

export function resolve(...parts) {
  return parts.filter(Boolean).join('/');
}

export function tmpdir() {
  return '/tmp';
}

export function cpus() {
  return [];
}

export function createHash() {
  let acc = '';
  return {
    update(chunk) {
      acc += typeof chunk === 'string' ? chunk : String(chunk ?? '');
      return this;
    },
    digest() {
      let h1 = 0x811c9dc5;
      let h2 = 0x01000193;
      for (let i = 0; i < acc.length; i++) {
        const c = acc.charCodeAt(i);
        h1 ^= c;
        h1 = Math.imul(h1, 0x01000193) >>> 0;
        h2 ^= c + i;
        h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
      }
      const hex = (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).repeat(4);
      return hex;
    },
  };
}

export function spawn() {
  throw new Error('child_process.spawn is unavailable in browser context');
}

export function spawnSync() {
  return { status: 1, stdout: '', stderr: '' };
}

export default {
  globals,
  create,
  readFile,
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  unlinkSync,
  chmodSync,
  fileURLToPath,
  dirname,
  basename,
  join,
  resolve,
  tmpdir,
  cpus,
  createHash,
  spawn,
  spawnSync,
};
