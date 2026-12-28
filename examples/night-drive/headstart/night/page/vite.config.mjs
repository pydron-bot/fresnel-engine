// Serves this page with the engine's own three.js and source, both read only. Its cache stays in this folder.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));
export const ENGINE = process.env.ENGINE ?? '/home/user/fresnel-engine/.claude/worktrees/people';
export const MODULES = process.env.MODULES ?? '/home/user/fresnel-engine/node_modules';
export default {
  root: here, configFile: false, cacheDir: resolve(here, '../.vite-cache'), logLevel: 'warn',
  resolve: { alias: [
    { find: /^engine\//, replacement: ENGINE + '/src/' },
    { find: /^three\/webgpu$/, replacement: MODULES + '/three/build/three.webgpu.js' },
    { find: /^three\/tsl$/, replacement: MODULES + '/three/build/three.tsl.js' },
    { find: /^three\/examples\//, replacement: MODULES + '/three/examples/' },
    { find: /^three$/, replacement: MODULES + '/three/build/three.webgpu.js' },
  ] },
  server: { hmr: false, host: '127.0.0.1', port: 0, fs: { allow: [here, ENGINE, MODULES] } },
};
