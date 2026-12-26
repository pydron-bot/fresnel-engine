/**
 * The engine's 3D sound, checked by listening with arithmetic: a page plays `SoundKit` into an `OfflineAudioContext` in
 * Chromium and measures both channels. It says that sides, pitch, walls and fades are right, not how they sound.
 *
 *   node scripts/sound-space.mjs            every check
 *     --only=wall,passing
 */
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const { outputFiles } = await build({ entryPoints: ['scripts/audio/space-page.ts'], absWorkingDir: root, bundle: true, write: false, format: 'iife', logLevel: 'error', alias: { 'fresnel-engine': './src/index.ts' } });

const MUST = {
  sides: (r) => {
    for (const s of r) assert.ok(Math.abs(s.offLeft) < 0.2 && Math.abs(s.offRight) < 0.2 && s.oneSpeaker > -1.9, JSON.stringify(s));
  },
  middle: (r) => assert.ok(Math.abs(r.off) < 0.1),
  passing: (r) => {
    assert.ok(r.lean[0] < -6 && r.lean.at(-1) > 6, 'from the left channel to the right');
    for (let i = 1; i < r.lean.length; i++) assert.ok(r.lean[i] >= r.lean[i - 1] - 0.3, 'and never back');
    assert.ok(Math.abs(r.before - 1.3) < 0.15 && Math.abs(r.after + 1.2) < 0.15, 'its pitch falls as it passes');
    assert.ok(r.stray < -45);
  },
  wall: (r) => {
    assert.ok(r.high < -20 && r.low > -10 && r.low < -6, 'the highs go, the lows stay');
    assert.ok(Math.abs(r.backHigh) < 0.5 && Math.abs(r.backLow) < 0.5, 'and come back');
    assert.ok(r.stray < -45, 'without a click');
  },
  clicks: (r) => assert.ok(r.taken < -45 && r.turned < -45),
  fades: (r) => assert.ok(r.silenced < -80 && r.taken < -80, 'a low tone fades without a click'),
  reused: (r) => assert.ok(r.alone > 6 && Math.abs(r.after - r.alone) < 1.5, 'a sound starts on its own side, whatever played before it'),
  thunder: (r) => {
    for (const s of r) assert.ok(Math.abs(s.highs) < 0.5 && Math.abs(s.all) < 0.2, JSON.stringify(s));
  },
  binaural: (r) => assert.ok(r.leftOverRight > 6 && Math.abs(r.inAll) < 6),
  sea: (r) => assert.ok(r.rightOverLeft > 9 && Math.abs(r.inAll) < 1),
  echo: (r) => assert.ok(r.off < -90 && r.street > -60 && r.tunnel > r.street && r.hall > -60),
  sixty: (r) => assert.ok(r.most <= 16 && r.peak < 1),
  stopped: (r) => assert.ok(r.before > -50 && r.after < -120),
  left: (r) => assert.ok(r.playing > 0 && r.state === 'suspended' && r.hidden === 0 && r.back === 'running'),
  tenMinutes: (r) => {
    assert.ok(r.most <= 16);
    // The second minute's work is the last one's.
    const heap = r.counts.slice(1).map((c) => c.heapMb);
    assert.ok(Math.max(...heap) - heap[0] < 4, 'the heap grows: ' + heap);
  },
};

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--js-flags=--expose-gc', '--enable-precise-memory-info'] });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addScriptTag({ content: outputFiles[0].text });
  for (const [name, must] of Object.entries(MUST)) {
    if (only && !only.includes(name)) continue;
    const result = await page.evaluate((n) => globalThis.soundSpace[n](), name);
    console.log(name, JSON.stringify(result));
    must(result);
  }
  assert.deepEqual(errors, []);
  console.log('3D sound passed');
} finally {
  await browser.close();
}
