import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { launchGpuBrowser } from '../headless-gpu.mjs';

const [ref, baked, destination] = process.argv.slice(2);
const bundle = await build({ entryPoints: [fileURLToPath(new URL('./move-view.mjs', import.meta.url))],
  write: false, bundle: true, format: 'iife', globalName: 'studio' });
mkdirSync(destination, { recursive: true });
const browser = await launchGpuBrowser();
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const names = await page.evaluate(pair => studio.prepare(...pair.map(data =>
    Uint8Array.from(atob(data), c => c.charCodeAt(0)).buffer)), [ref, baked].map(p => readFileSync(p, 'base64')));
  for (const name of names) {
    if (!/^[a-zA-Z0-9]+$/.test(name)) throw Error('Invalid clip name');
    const picture = await page.evaluate(key => window.sheet(key), name);
    writeFileSync(join(destination, name + '.jpg'), Buffer.from(picture, 'base64'));
    console.log(name);
  }
} finally { await browser.close(); }
