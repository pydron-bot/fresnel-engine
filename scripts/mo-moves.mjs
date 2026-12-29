import { createServer } from 'vite';
import { launchGpuBrowser } from './headless-gpu.mjs';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { PNG, jpegjs } from 'playwright-core/lib/utilsBundle';
import assert from 'node:assert/strict';

const out = process.env.ROADMAP_SHOTS;
const film = process.argv.includes('--film');
const gl = process.argv.includes('--webgl');
if (film && !out) throw new Error('Set ROADMAP_SHOTS for the films');
if (out) mkdirSync(out, { recursive: true });
const server = await createServer({ server: { port: 0, host: '127.0.0.1', hmr: false }, logLevel: 'error' });
let browser;
try {
  await server.listen();
  browser = await launchGpuBrowser();
  const page = await browser.newPage({
    hasTouch: true,
    viewport: { width: film ? 576 : 352, height: film ? 360 : 220 },
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error' || /device lost|THREE.TSL/i.test(m.text())) errors.push(m.text());
  });
  await page.goto(server.resolvedUrls.local[0] + 'mo-person/moves.html?inspect' + (gl ? '&webgl' : ''));
  await page.waitForFunction(() => !!window.film);
  const { seconds, backend } = await page.evaluate(() => window.film);
  assert.equal(backend, gl ? 'WebGL 2' : 'WebGPU');
  console.log(backend);
  for (const [move, duration] of Object.entries(seconds)) {
    for (const view of ['game', 'side', 'front']) {
      if (film && view === 'front') continue;
      const base = out + '/' + move + '-' + view;
      if (film && existsSync(base + '.webm') && process.argv.includes('--resume')) continue;
      const count = film ? Math.ceil(duration * 30) : 5;
      const frames = [];
      for (let i = 0; i < count; i++) {
        const { compiled, jpg } = await page.evaluate(
          (a) => window.film.frame(...a),
          [move, i / (count - 1), view],
        );
        assert.equal(compiled, 0, move + ' compiled during playback');
        const frame = Buffer.from(jpg, 'base64');
        const { data } = jpegjs.decode(frame);
        let edges = 0;
        for (let j = 0; j < data.length - 4; j += 4) if (Math.abs(data[j] - data[j + 4]) > 25) edges++;
        assert.ok(edges > 45, move + ' missing from ' + view);
        if (out && (!film || i === 0 || i === count - 1 || i === Math.floor(count / 2)))
          writeFileSync(base + '-' + String(i).padStart(2, '0') + '.jpg', frame);
        frames.push(frame);
      }
      if (film) {
        const result = spawnSync(
          process.env.FFMPEG || 'ffmpeg',
          [
            '-loglevel',
            'error',
            '-f',
            'image2pipe',
            '-framerate',
            String(count / duration),
            '-vcodec',
            'mjpeg',
            '-i',
            'pipe:0',
            '-c:v',
            'libvpx',
            '-b:v',
            '1000k',
            '-pix_fmt',
            'yuv420p',
            '-y',
            base + '.webm',
          ],
          { input: Buffer.concat(frames) },
        );
        assert.equal(result.status, 0, String(result.stderr || result.error));
      }
      console.log(move, view, count);
      assert.deepEqual(errors, []);
    }
  }
  console.log('No new pipelines');
  // Two slider inputs before the next paint must show the second pose.
  await page.setViewportSize({ width: 852, height: 393 });
  await page.goto(server.resolvedUrls.local[0] + 'mo-person/moves.html' + (gl ? '?webgl' : ''));
  await page.waitForFunction(() => document.querySelector('output').value.includes(' s'));
  await page.selectOption('select', 'beaten');
  await page.tap('#side');
  await page.evaluate(() => {
    const input = document.querySelector('input');
    for (const v of ['0', '1000']) {
      input.value = v;
      input.dispatchEvent(new Event('input'));
    }
  });
  await page.waitForFunction(() => document.querySelector('output').value === '2.340 / 2.340 s');
  const shot = await page.screenshot();
  if (out) writeFileSync(out + '/end.png', shot);
  const { data, width } = PNG.sync.read(shot);
  let high = 0,
    low = 0;
  for (let y = 45; y < 330; y++)
    for (let x = 260; x < 590; x++) {
      const i = (y * width + x) * 4;
      if (data[i] > data[i + 1] * 1.55 && data[i] > 90) {
        if (y < 189) high++;
        else low++;
      }
    }
  assert.ok(low > 250 && high < 100, 'scrubbing left the previous pose on screen');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
