// Render the real engine with the same gain staging as MusicPanel, without a sound device.
import { chromium } from 'playwright';
import { build } from 'vite';
import { readdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const result = await build({
  configFile: false,
  logLevel: 'error',
  build: {
    write: false,
    minify: false,
    lib: { entry: 'src/audio/musicEngine.ts', name: 'engine', formats: ['iife'] },
  },
});
const browser = await chromium.launch({ args: ['--no-sandbox'] });
try {
  const page = await browser.newPage();
  await page.addScriptTag({ content: (Array.isArray(result) ? result[0] : result).output[0].code });
  const folder = new URL('./music/songs/', import.meta.url);
  const files = readdirSync(folder).filter((s) => s.endsWith('.json'));
  assert.equal(files.length, 42);
  for (const file of [null, ...files]) {
    const song = file
      ? JSON.parse(readFileSync(new URL(file, folder), 'utf8'))
      : { name: 'Silent start', level: 0 };
    const { peak, rms } = await page.evaluate(
      async ({ song, frozen }) => {
        const rate = 44100,
          seconds = 6;
        const c = new OfflineAudioContext(2, seconds * rate, rate);
        const limiter = c.createDynamicsCompressor();
        limiter.threshold.value = -14;
        limiter.ratio.value = 6;
        limiter.connect(c.destination);
        const out = c.createGain();
        out.gain.value = 0.8 * 0.75;
        out.connect(limiter);
        const music = new engine.ProceduralMusicEngine(c, out, () => song, 1, 0.15, false, {
          lookahead: seconds,
          frozen,
        });
        try {
          const buffer = await c.startRendering();
          let peak = 0,
            energy = 0;
          for (let channel = 0; channel < 2; channel++)
            for (const sample of buffer.getChannelData(channel)) {
              if (!Number.isFinite(sample)) throw Error('Invalid sample in ' + song.name);
              peak = Math.max(peak, Math.abs(sample));
              energy += sample * sample;
            }
          return { peak, rms: Math.sqrt(energy / (buffer.length * 2)) };
        } finally {
          music.dispose();
        }
      },
      { song: { ...song, air: 0 }, frozen: !!file },
    );
    if (!file) {
      assert.equal(peak, 0, 'live engine must start silently at zero gain');
      console.log('Silent start', peak);
      continue;
    }
    console.log(file, peak.toFixed(6), rms.toFixed(6));
    assert.ok(peak < 1 && rms > 0.001, file + ' clipped or silent');
  }
} finally {
  await browser.close();
}
