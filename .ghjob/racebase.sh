# The base release, with only the marker to be read from outside: does a job take the gate from a race?
git checkout -q fe3b1c81 -- examples/curbside-city/game.ts examples/curbside-city/missions.ts
sed -i 's/^      startRace,$/      startRace, get marker() { return { x: objectivePos.x, z: objectivePos.z }; }, get raceNow() { return [activeRaceIdx, activeRaceStep]; },/' examples/curbside-city/game.ts
git diff --stat fe3b1c81 -- examples/curbside-city/game.ts
npx vite --port 5199 --strictPort --host 127.0.0.1 > /tmp/scratch/vite.out 2>&1 &
sleep 8
cat > scripts/racebase.mjs <<'J'
import { checkScale, launchGpuBrowser } from './headless-gpu.mjs';
const browser = await launchGpuBrowser();
const page = await browser.newPage({ viewport: { width: 812, height: 390 }, deviceScaleFactor: checkScale, serviceWorkers: 'block' });
page.setDefaultTimeout(240000);
page.on('pageerror', (e) => console.log('error', e.message));
await page.goto('http://127.0.0.1:5199/curbside-city/index.html?play=1&view=chase&tier=phone&seed=17&map=lowkey&backend=webgpu');
await page.waitForFunction(() => window.__fresnel?.stats().frames > 5);
await page.evaluate(() => window.curbsideDemo.curbsideAssetsReady);
await page.evaluate(() => window.curbsideDemo.triggerPayphoneJob('lk1-coolers'));
await page.locator('.dlg-ok:visible').click();
console.log(await page.evaluate(() => {
  const d = window.curbsideDemo, out = [];
  d.loop.stop();
  const say = (t) => { const j = d.getActiveJob(); out.push(t + ' | race ' + d.raceNow + ' | marker ' + [d.marker.x, d.marker.z] + ' | job ' + (j ? j.progress + ' to ' + [j.targetPos?.x, j.targetPos?.z] + ' clock ' + j.timer.toFixed(1) : 'none')); };
  const at = (x, z) => { d.warpTo(x, z); d.fastForward(0.1); };
  at(-242.1, 66.8); say('one cooler');
  d.startRace(0); d.fastForward(1); say('race 0 begun, gate 1 is -74,48');
  at(-330.8, 87.5); say('through the second cooler');
  at(-74, 48); say('through gate 1');
  for (const [x, z] of [[-74,48],[-7,61],[48,73],[114,81],[184,91],[275,76],[348,57]]) at(x, z);
  say('driven through every gate');
  at(d.marker.x, d.marker.z); say('at the marker');
  d.startRace(1); d.fastForward(0.1); say('race 1 begun');
  for (const [x, z] of [[-157,10],[-157,-60],[-220,-96],[-273,-45],[-260,26],[-230,56]]) { at(x, z); d.fastForward(0.1); }
  say('race 1 driven');
  d.startRace(1); d.triggerEndRun('WASTED'); say('race lost');
  return out.join('\n');
}));
await browser.close();
J
timeout 1500 node scripts/racebase.mjs
