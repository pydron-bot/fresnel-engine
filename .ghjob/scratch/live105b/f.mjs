import { chromium } from 'playwright';
const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: 852, height: 393 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
const errors = []; p.on('pageerror', (e) => errors.push(e.message));
await p.goto('https://deeek.org/fresnel-engine/curbside/?play=1&map=city&backend=webgl&tier=phone&hour=22&view=chase', { waitUntil: 'commit' });
await p.waitForFunction(() => window.curbsideBootTimings?.length && document.body.dataset.scene === 'play', null, { timeout: 300000 });
await p.waitForTimeout(8000);
let most = 0, last;
for (let i = 0; i < 12; i++) { last = await p.evaluate(() => { const f = curbsideDemo.flares, l = f.lens; return { strength: f.strength, now: l.strength, instances: l.bySlot.filter(Boolean).length, places: l.lights, visible: l.mesh.visible, tier: curbsideDemo.pipeline.tier }; }); most = Math.max(most, last.instances ?? 0); await p.waitForTimeout(1500); }
console.log(JSON.stringify(last), 'most sprites at once', most, 'errors', errors.length); await b.close();
process.exit(errors.length || !(last.strength > 0) || !most ? 1 : 0);
