import { preview } from 'vite';
import { launchGpuBrowser } from '../headless-gpu.mjs';
export const opt = (n, d) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? d;
export async function site(dist) {
  const s = await preview({ configFile: false, logLevel: 'error', build: { outDir: dist }, preview: { host: '127.0.0.1', port: 0 } });
  return { url: s.resolvedUrls.local[0], close: () => s.close() };
}
export async function open(dist, view = {}) {
  const s = await site(dist);
  const browser = await launchGpuBrowser('vulkan');
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 }, serviceWorkers: 'block', ...view });
  const page = await ctx.newPage();
  page.setDefaultTimeout(240_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror ' + e.message.slice(0, 300)));
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && errors.push(m.type() + ' ' + m.text().slice(0, 300)));
  return { ...s, browser, ctx, page, errors, async end() { console.log('console:', JSON.stringify([...new Set(errors)].slice(0, 25), null, 1)); await browser.close(); await s.close(); } };
}
