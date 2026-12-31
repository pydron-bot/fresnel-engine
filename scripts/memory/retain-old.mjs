// Negative control for onebyone. Only the private Vite build keeps a town alive.
// No game source, normal build output, or memory limit changes.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { build, preview } from 'vite';
import { launchGpuBrowser } from '../headless-gpu.mjs';
import { onebyone } from './onebyone.mjs';

const outDir = resolve('node_modules/.memory-held');
let hits = 0;
const inject = {
  name: 'keep-old-in-replace',
  enforce: 'pre',
  transform(code, id) {
    if (!id.endsWith('/examples/curbside-city/main.ts')) return;
    assert.ok(code.includes('old = now = null;') && code.includes('await booted;'), 'Missing replacement');
    hits++;
    return code
      .replace('old = now = null;', 'now = null;')
      .replace('await booted;', 'await booted; console.info("held:",old.map);');
  },
};
await build({ plugins: [inject], build: { outDir }, logLevel: 'error' });
assert.equal(hits, 1, 'Expected one injection');
const server = await preview({
  preview: { port: 0, host: '127.0.0.1' },
  build: { outDir },
  logLevel: 'error',
});
try {
  const browser = await launchGpuBrowser('vulkan');
  try {
    await assert.rejects(
      onebyone(browser, server.resolvedUrls.local[0]),
      /peak reached [\d.]+% of larger town/,
    );
    console.log('The peak check rejected the build that held the old town until the next was ready.');
  } finally {
    await browser.close();
  }
} finally {
  server.httpServer.close();
}
