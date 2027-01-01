import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { launchGpuBrowser } from '../headless-gpu.mjs';

/** Use the same Three GLB decoder for the bake and the proof, with no web server. */
export async function render(glb, job) {
  const bundle = await build({ entryPoints: [fileURLToPath(new URL('./table.mjs', import.meta.url))],
    write: false, bundle: true, format: 'iife', globalName: 'table' });
  const browser = await launchGpuBrowser();
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    return await page.evaluate(async ([job, b64]) =>
      table[job](Uint8Array.from(atob(b64), c => c.charCodeAt(0)).buffer), [job, glb.toString('base64')]);
  } finally { await browser.close(); }
}
