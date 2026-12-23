import { serve } from './server.mjs';
import { launchGpuBrowser } from '/home/runner/work/fresnel-engine/fresnel-engine/scripts/headless-gpu.mjs';
export const SIZES = { portrait: [390,844], phone: [852,393], small: [640,360], tablet: [1024,768], desk: [1920,1080], ultra: [3840,1600] };
export async function open(q, { size = 'phone', touch = true, dpr = 1, backend='webgl' } = {}) {
  const server = await serve(); const port = server.port;
  const browser = await launchGpuBrowser('vulkan');
  const [width, height] = SIZES[size];
  const page = await browser.newPage({ viewport: { width, height }, isMobile: touch, hasTouch: touch, deviceScaleFactor: dpr, serviceWorkers: 'block' });
  page.setDefaultTimeout(200000);
  const errors = [];
  page.on('pageerror', (e) => { errors.push(e.message); console.log('PAGEERROR', e.message.slice(0,300)); });
  page.on('console', (m) => { if (m.type() === 'error') console.log('ERR', m.text().slice(0, 300)); });
  const t = Date.now();
  await page.goto('http://127.0.0.1:' + port + '/curbside-city/index.html?tier=phone&seed=17&backend=' + backend + '&' + q);
  return { browser, page, errors, t, port, done: async () => { await browser.close(); await server.close(); } };
}
