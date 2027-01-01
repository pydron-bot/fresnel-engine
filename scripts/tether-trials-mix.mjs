import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
const server = await createServer({
  cacheDir: 'node_modules/.vite-rift-mix',
  server: { host: '127.0.0.1', port: 0, hmr: false },
  logLevel: 'error',
});
await server.listen();
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.goto(server.resolvedUrls.local[0] + 'tether-trials/replay.ts');
  for (const phone of [true, false]) {
    const pair = [];
    for (const listen of [false, true]) {
      const result = await page.evaluate(
        async ({ phone, listen }) => {
          const { TrialSound } = await import('/tether-trials/sound.ts');
          const rate = 48000;
          const ctx = new OfflineAudioContext(2, rate * 5, rate);
          const sound = new TrialSound(ctx, phone);
          let cost = 0,
            levels;
          function step() {
            const start = performance.now();
            sound.step(ctx.currentTime, 0.02, listen, true, false);
            cost += performance.now() - start;
            if (Math.abs(ctx.currentTime - 3.34) < 0.005) levels = sound.live.map((h) => h?.out);
          }
          step();
          const jobs = [];
          for (let i = 1; i < 250; i++)
            jobs.push(
              ctx.suspend(i * 0.02).then(() => {
                step();
                return ctx.resume();
              }),
            );
          const rendered = await ctx.startRendering();
          await Promise.all(jobs);
          sound.dispose();
          const left = rendered.getChannelData(0),
            right = rendered.getChannelData(1);
          let peak = 0,
            diff = 0,
            sum = 0,
            signal = 0;
          // Four windows in which the two alternating alert tones overlap the engine.
          // Project onto the known sine and cosine rather than using the mixer's estimates.
          for (let i = 0; i < left.length; i++) {
            peak = Math.max(peak, Math.abs(left[i]));
            diff = Math.max(diff, Math.abs(left[i] - right[i]));
          }
          for (let k = 0; k < 4; k++) {
            const a = Math.round(rate * (2.94 + k * 0.32 + 0.04)),
              n = rate * 0.2;
            let x = 0,
              y = 0;
            for (let j = 0; j < n; j++) {
              const v = left[a + j],
                w = (2 * Math.PI * (k % 2 ? 1240 : 930) * j) / rate;
              sum += v * v;
              x += v * Math.cos(w);
              y += v * Math.sin(w);
            }
            signal += (2 * (x * x + y * y)) / n;
          }
          return { peak, diff, levels, us: (cost * 1000) / 250, alertDb: 10 * Math.log10(signal / (sum - signal)) };
        },
        { phone, listen },
      );
      console.log(phone ? 'Phone' : 'High', listen ? 'mix' : 'plain', JSON.stringify(result));
      assert.ok(result.peak > 0.00001 && result.peak < 1);
      assert.ok(result.diff < 0.000001);
      assert.equal(result.levels.filter(Number.isFinite).length, 4);
      pair.push(result.alertDb);
    }
    assert.ok(pair[1] > pair[0] + 3);
  }
} finally {
  await browser.close();
  await server.close();
}
