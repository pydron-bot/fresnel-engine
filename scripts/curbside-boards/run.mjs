#!/usr/bin/env node
/**
 * Curbside's painted names, read from the picture: every board on a roof and every trade on an awning says what its
 * shop is called, the right way up, and a roof's name stands out from its board by day. Each is drawn straight on by the game's own mesh and material, and the names of its
 * sheet are laid over the picture in turn. Needs no build.
 *
 *   npm run test:curbside:boards -- [--backend=webgpu|webgl|both] [--towns=sterling,northridge] [--shots=DIR]
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { launchGpuBrowser } from '../headless-gpu.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=')));
// (Palmera's and the City's houses are their own kits': `resort/signs.ts`, `cityNeon.ts`.)
const towns = args.towns?.split(',') ?? ['city', 'lowkey', 'northridge', 'testlake', 'sterling', 'northpass'];
const backends = (args.backend ?? 'both') === 'both' ? ['webgl', 'webgpu'] : [args.backend];
const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const { outputFiles: [code] } = await build({
  entryPoints: [here('./page.ts')], bundle: true, write: false, format: 'iife', globalName: 'boards', target: 'es2022', logLevel: 'error',
  define: { 'import.meta.env': '{}', 'import.meta.url': '"http://localhost/"' },
});
const browser = await launchGpuBrowser();
/** The least contrast a name on a roof has by day (WCAG asks this of text). */
const READABLE = 4.5;
let bad = 0;
try {
  for (const backend of backends) {
    const page = await browser.newPage();
    page.on('pageerror', (e) => { bad++; console.log(e.stack?.slice(0, 600)); });
    await page.route('http://localhost/**', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await page.goto('http://localhost/');
    await page.addScriptTag({ content: code.text });
    for (const town of towns) {
      const map = JSON.parse(readFileSync(here(`../../examples/public/assets/curbside/maps/${town}.json`), 'utf8'));
      const got = await page.evaluate(([t, m, gl]) => window.boards.read(t, m, gl), [town, map, backend === 'webgl']);
      assert.equal(got.backend, backend === 'webgl' ? 'WebGL 2' : 'WebGPU');
      assert.ok(Object.keys(got.sheets).length, `${town} has no boards`);
      for (const [kind, list] of Object.entries(got.sheets)) {
        const wrong = list.filter((r) => r.reads !== r.name || r.way !== 'upright');
        bad += wrong.length;
        console.log(`${got.backend}, ${town}, ${kind}: ${list.length - wrong.length} of ${list.length} read right (least sure ${Math.min(...list.map((r) => r.sure))})`);
        if (kind === 'roofs') {
          const pale = list.filter((r) => r.stands < READABLE);
          bad += pale.length;
          console.log(`  by day the names stand out ${Math.min(...list.map((r) => r.stands))} to 1 or more, ${pale.length} of them too little`);
        }
        for (const r of new Set(wrong.map((r) => `  ${r.name} reads ${r.reads}, ${r.way} (${r.sure})`))) console.log(r);
      }
      if (args.shots) {
        mkdirSync(args.shots, { recursive: true });
        writeFileSync(`${args.shots}/${town}-${backend}.png`, Buffer.from(got.look.split(',')[1], 'base64'));
      }
    }
    await page.close();
  }
} finally {
  await browser.close();
}
if (bad) { console.error(`${bad} boards read wrong`); process.exit(1); }
