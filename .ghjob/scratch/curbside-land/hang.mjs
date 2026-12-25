import { launchGpuBrowser } from './headless-gpu.mjs';
import { open, serve, shoot } from './visual/run.mjs';
import { PAGES } from './visual/scenes.mjs';
const map = process.argv[2], scene = PAGES.find((p) => p.name === 'curbside-' + map);
const server = await serve();
const browser = await launchGpuBrowser('vulkan');
const t0 = Date.now(), say = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)} s]`, ...a);
const context = await browser.newContext();
const { page } = await open(browser, server.url, scene, 'webgl', { before: async (p) => { globalThis.p = p; globalThis.cdp = await p.context().newCDPSession(p); await cdp.send('Debugger.enable'); p.on('console', (m) => say('console', m.type(), m.text().slice(0, 300))); } });
say('open');
const paused = [];
cdp.on('Debugger.paused', (e) => { paused.push(1); console.log('PAUSED\n' + e.callFrames.slice(0, 14).map((f) => `  ${f.functionName || '?'} ${f.url.split('/').pop()}:${f.location.lineNumber + 1}`).join('\n')); void cdp.send('Debugger.resume').catch(() => {}); });
for (const shot of scene.shots) {
  let done = false;
  const it = shoot(page, shot, 'webgl').then(() => { done = true; say(shot.name, 'done'); }, (e) => { done = true; say(shot.name, String(e).slice(0, 300)); });
  for (let i = 0; i < 5 && !done; i++) {
    await Promise.race([it, new Promise((r) => setTimeout(r, 25000))]);
    if (done) break;
    say('not done; asking where it is');
    await Promise.race([cdp.send('Debugger.pause'), new Promise((r) => setTimeout(r, 4000))]);
    await new Promise((r) => setTimeout(r, 1500));
    if (!paused.length) say('not at work');
    const s = await Promise.race([page.evaluate(() => JSON.stringify({ map: window.curbsidePage?.map, next: window.curbsidePage?.next })), new Promise((r) => setTimeout(() => r('no answer'), 4000))]);
    say('state', String(s).slice(0, 500));
  }
  if (!done) break;
}
process.exit(0);
