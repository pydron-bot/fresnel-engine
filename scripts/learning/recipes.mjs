// The examples run on the published entry points in dist. Give each a fresh page for DOM,
// input and GPU ownership, and fail on uncaught browser errors as well as failed assertions.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { build } from 'esbuild';
import { launchGpuBrowser } from '../headless-gpu.mjs';
const dir = 'examples/learn/recipes';
const browser = await launchGpuBrowser();
const failures = [];
try {
  for (const file of readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
    const { outputFiles } = await build({
      entryPoints: [dir + '/' + file],
      bundle: true,
      logOverride: { 'ignored-bare-import': 'silent' },
      write: false,
      format: 'iife',
      globalName: 'lesson',
      target: 'es2022',
    });
    const context = await browser.newContext();
    // Keep every page on a local, isolated origin.
    await context.route('**/*', (route) =>
      route.request().resourceType() === 'document'
        ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
        : route.abort(),
    );
    const page = await context.newPage();
    page.on('pageerror', (error) => failures.push(file + ': ' + error.stack));
    await page.goto('http://localhost/');
    await page.addScriptTag({ content: outputFiles[0].text });
    const names = await page.evaluate(() => Object.keys(window.lesson));
    assert.ok(names.length);
    for (const name of names) {
      if (process.argv[2] && !name.includes(process.argv[2])) continue;
      try {
        const result = await page.evaluate(async (key) => JSON.stringify(await window.lesson[key]()), name);
        assert.ok(result && !['{}', 'null', '[]'].includes(result));
        console.log(name, result.slice(0, 160));
      } catch (e) {
        failures.push(name + ': ' + e.message.slice(0, 450));
      }
      await page.reload();
      await page.addScriptTag({ content: outputFiles[0].text });
    }
    await context.close();
  }
} finally {
  await browser.close();
}
if (failures.length) throw Error(failures.join('\n'));
