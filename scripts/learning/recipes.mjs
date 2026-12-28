// The examples run on the published entry points in dist. Give each a fresh page for DOM,
// input and GPU ownership, and fail on uncaught browser errors as well as failed assertions.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { build } from 'esbuild';
import { launchGpuBrowser } from '../headless-gpu.mjs';
const dir = 'examples/learn/recipes';
const browser = await launchGpuBrowser();
const failures = [];
let ran = 0;
try {
  for (const file of readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
    if (process.argv[3] && !file.includes(process.argv[3])) continue;
    const { outputFiles } = await build({
      entryPoints: [dir + '/' + file],
      bundle: true,
      loader: { '.body': 'binary' },
      logOverride: { 'ignored-bare-import': 'silent' },
      write: false,
      format: 'esm',
      target: 'es2022',
    });
    const context = await browser.newContext();
    // Keep every page on a local, isolated origin.
    await context.route('**/*', (route) =>
      route.request().resourceType() === 'document'
        ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
        : route.abort(),
    );
    await context.route('**/lesson.js', (route) =>
      route.fulfill({ contentType: 'text/javascript', body: outputFiles[0].text }),
    );
    const page = await context.newPage();
    page.on('pageerror', (error) => failures.push(file + ': ' + error.stack));
    await page.goto('http://localhost/');
    const load = () =>
      page.evaluate(async () => {
        window.lesson = await import('/lesson.js');
      });
    const timer = setTimeout(() => {
      console.error('Timed out in', file);
      void context.close();
    }, 120000);
    timer.unref();
    await load();
    const names = await page.evaluate(() => Object.keys(window.lesson ?? {}));
    if (!names.length) throw Error(file + ' did not load. ' + failures.join('\n'));

    for (const name of names) {
      if (process.argv[2] && !name.includes(process.argv[2])) continue;
      ran++;
      try {
        const result = await page.evaluate(async (key) => JSON.stringify(await window.lesson[key]()), name);
        assert.ok(result && !['{}', 'null', '[]'].includes(result));
        console.log(name, result.slice(0, 160));
      } catch (e) {
        failures.push(name + ': ' + e.message.slice(0, 450));
      }
      await page.reload();
      await load();
    }
    clearTimeout(timer);
    await context.close();
  }
} finally {
  await browser.close();
}
assert.ok(ran > 0, 'No matching lesson');
if (failures.length) throw Error(failures.join('\n'));
