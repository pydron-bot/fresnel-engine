cd /tmp/scratch/ui && cat > why.mjs <<'X'
import { open } from './lib.mjs';
const { page, errors, t, done } = await open('play=1&view=chase', { backend: 'webgl' });
let last = '';
while (Date.now() - t < 240000) {
  const s = await page.evaluate(() => ({ frames: window.__fresnel?.stats?.().frames ?? null, text: document.querySelector('#cs-loader')?.innerText?.slice(0, 80) ?? '' })).catch((e) => ({ e: e.message.slice(0, 100) }));
  const line = JSON.stringify(s); if (line !== last) console.log(((Date.now() - t) / 1000).toFixed(0) + ' s', line); last = line;
  if (s.frames > 10) break; await new Promise((r) => setTimeout(r, 1000));
}
console.log('errors', errors); await done();
X
timeout 280 node why.mjs; cd /home/runner/work/fresnel-engine/fresnel-engine && sed -i 's/frames > 10)/frames > 10, null, { timeout: 200000 })/' scripts/curbside-sound.mjs && cd /tmp/scratch/ui && timeout 600 node run-repo.mjs scripts/curbside-sound.mjs --webgl
