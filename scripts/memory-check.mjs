import { existsSync } from 'node:fs';
import { labCases } from './memory/labs.mjs';
import { preview } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { towns } from './memory/towns.mjs';
import { reset } from './memory/reset.mjs';
if (!existsSync('dist-demo/curbside-city/index.html')) throw Error('Build the site with Vite first');
const server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
const start = performance.now();
const cases = { towns, reset, ...labCases };
const selected = process.argv
  .slice(2)
  .flatMap((arg) =>
    arg === 'labs' ? ['reset', ...Object.keys(labCases).filter((k) => k !== 'scans')] : [arg],
  );
for (const arg of selected) {
  if (!['webgpu', 'webgl'].includes(arg) && !Object.hasOwn(cases, arg)) {
    server.httpServer.close();
    throw Error('Unknown memory check ' + arg);
  }
}
let failed = 0;
try {
  for (const backend of ['webgpu', 'webgl']) {
    if (selected.some((arg) => arg.startsWith('web')) && !selected.includes(backend)) continue;
    const browser = await launchGpuBrowser(backend === 'webgl' ? 'swiftshader' : 'vulkan');
    try {
      for (const [name, run] of Object.entries(cases)) {
        if (selected.some((arg) => arg in cases) && !selected.includes(name)) continue;
        const clock = performance.now();
        try {
          await run(browser, server.resolvedUrls.local[0], backend);
        } catch (err) {
          failed++;
          console.error(name, backend, err);
        }
        console.log(name, backend, ((performance.now() - clock) / 1000).toFixed(1), 'seconds');
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.httpServer.close();
}
console.log(failed, 'failed in', ((performance.now() - start) / 1000).toFixed(1), 'seconds');
if (failed) process.exitCode = 1;
