// Browser/Vite client stub for Node-only dynamic imports in runtime_init.js / wgsl_stdlib.js
export const globals = {};
export function create() {
  return null;
}
export async function readFile() {
  return '';
}
export function fileURLToPath(u) {
  return String(u || '');
}
export function dirname() {
  return '';
}
export function resolve(...parts) {
  return parts.join('/');
}
export default { globals, create, readFile, fileURLToPath, dirname, resolve };
