import { createServer } from 'vite';
import { chromium, firefox } from 'playwright';
import { opt } from './lib.mjs';
const root = opt('root', process.cwd());
const s = await createServer({ configFile: false, root, logLevel: 'error', server: { host: '127.0.0.1', port: 0 }, optimizeDeps: { noDiscovery: true }, plugins: [{ name: 'blank', configureServer(v) { v.middlewares.use('/blank', (q, r) => { r.setHeader('content-type', 'text/html'); r.end('<!doctype html><title>x</title>'); }); } }] });
await s.listen();
const url = s.resolvedUrls.local[0];
const b = await (opt('browser') === 'firefox' ? firefox : chromium).launch();
const page = await b.newPage(); page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(url + 'blank');
console.log(opt('browser', 'chromium'), b.version(), 'positionX in AudioListener', await page.evaluate(() => 'positionX' in AudioListener.prototype), 'in PannerNode', await page.evaluate(() => 'positionX' in PannerNode.prototype));
const out = await page.evaluate(async () => {
  const { Audio } = await import('/examples/tethered/src/client/audio.ts');
  const run = async (at, me = { x: 40, y: 1.7, z: 40 }) => {
    let ctx;
    window.AudioContext = class extends OfflineAudioContext { constructor() { super(2, 48000, 48000); ctx = this; } get state() { return 'running'; } };
    const a = new Audio(); a.musicVolume = 0; a.start(); a.music?.setVolume?.(0);
    if (a.setListener) a.setListener(me.x, me.y, me.z, 0, 0); else a.listener = { ...me, yaw: 0 };
    const o = a.out(at ? { x: me.x + at[0], y: me.y, z: me.z + at[1] } : null, 1);
    if (!o) return 'silent (dropped)';
    a.tone(o, 'sine', 440, 440, 0.9, 0.5);
    const r = await OfflineAudioContext.prototype.startRendering.call(ctx);
    const db = (c) => { const d = r.getChannelData(c); let e = 0; for (const v of d) e += v * v; return +(10 * Math.log10(e / d.length + 1e-12)).toFixed(1); };
    return { left: db(0), right: db(1) };
  };
  return { own: await run(null), 'right 10 m': await run([10, 0]), 'left 10 m': await run([-10, 0]), 'ahead 5 m': await run([0, -5]), 'ahead 20 m': await run([0, -20]), 'ahead 40 m': await run([0, -40]), 'ahead 80 m': await run([0, -80]), 'left 3 m, standing at the origin': await run([-3, 0], { x: 0, y: 1.7, z: 0 }), 'left 3 m, standing at 60,60': await run([-3, 0], { x: 60, y: 1.7, z: 60 }) };
});
for (const [k, v] of Object.entries(out)) console.log(' ', k, JSON.stringify(v));
await b.close(); await s.close();
