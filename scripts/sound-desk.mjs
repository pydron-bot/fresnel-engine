/**
 * The engine's sound studio, checked by arithmetic in Chromium: that a game's `Mixer` sounds as it did, that filters
 * and dynamics do what their numbers say, that nothing clicks, and what each effect costs here.
 *
 *   node scripts/sound-desk.mjs [--only=desk,equalizer,dynamics,effects,chains,clicks,cost]
 */
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',') ?? ['desk', 'equalizer', 'dynamics', 'effects', 'chains', 'clicks', 'cost'];
const { outputFiles } = await build({ entryPoints: ['scripts/audio/desk-page.ts'], absWorkingDir: root, bundle: true, write: false, format: 'iife', logLevel: 'error', minify: true });
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
page.on('console', (m) => console.log('page:', m.text()));
page.on('pageerror', (e) => console.log('page error:', e.message));
// Worklets want a secure page: localhost is one.
await page.route('http://localhost/', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>desk</title>' }));
await page.goto('http://localhost/');
await page.addScriptTag({ content: outputFiles[0].text });
const report = await page.evaluate((which) => window.measure(which), only);
console.log(JSON.stringify(report, null, 1));
await browser.close();
