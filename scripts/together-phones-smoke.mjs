// Two independent storage partitions. No signaling service, media or external requests.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const shots = process.env.ROADMAP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' });
const browser = await chromium.launch();
try {
  await server.listen();
  const url = server.resolvedUrls.local[0] + 'studio/rooms.html';
  for (const phone of [true, false]) {
    const config = {
      viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 720 },
      isMobile: phone,
      hasTouch: phone,
    };
    const a = await browser.newContext(config),
      b = await browser.newContext(config);
    const errors = [],
      tier = phone ? 'phone' : 'high';
    for (const c of [a, b]) {
      await c.route('**/*', (r) => {
        if (new URL(r.request().url()).origin === new URL(url).origin) return r.continue();
        errors.push('External request');
        return r.abort();
      });
      c.on('page', (p) => {
        p.on('pageerror', (e) => errors.push(e.message));
        p.on('console', (m) => {
          if (m.type() === 'error') errors.push(m.text().slice(0, 160));
        });
      });
      await c.addInitScript(() => {
        window.configs = [];
        window.RTCPeerConnection = class extends RTCPeerConnection {
          constructor(opt) {
            super(opt);
            window.configs.push(this.getConfiguration().iceServers);
          }
        };
      });
    }
    const host = await a.newPage(),
      guest = await b.newPage();
    const hit = async (p, s) => (phone ? p.tap(s) : p.click(s));
    const shot = async (p, s) => {
      if (shots)
        await p.screenshot({ path: shots + '/' + tier + '-' + s + '.jpg', quality: 86, fullPage: true });
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    };
    const playing = (p) =>
      p.waitForFunction(() => window.__beacon().received >= 3, undefined, { timeout: 22000 });
    const checkQR = async (page, expected) => {
      if (expected.length > 1050) return;
      await hit(page, '#scan');
      await page.waitForFunction(() => document.querySelector('#qr').naturalWidth > 100);
      // Optional local decoder. Never store the active code in screenshots or send it to a service.
      if (process.env.QR_DECODER) {
        await page.addScriptTag({ path: process.env.QR_DECODER });
        const matches = await page.evaluate((link) => {
          const img = document.querySelector('#qr');
          const c = document.createElement('canvas');
          const w = (c.width = c.height = img.naturalWidth);
          const g = c.getContext('2d');
          g.drawImage(img, 0, 0);
          return window.jsQR(g.getImageData(0, 0, w, w).data, w, w)?.data === link;
        }, expected);
        assert.ok(matches, 'QR code did not decode to its local link');
      }
      await hit(page, '#scan');
    };
    const steer = async (p, x, y) => {
      const r = await p.locator('#arena').boundingBox();
      assert.ok(Math.abs(r.width / r.height - 5 / 3) < 0.012);
      const point = [r.x + (r.width * x) / 720, r.y + (r.height * y) / 432];
      if (phone) await p.touchscreen.tap(...point);
      else await p.mouse.click(...point);
    };
    try {
      await host.goto(url);
      await host.evaluate(() => localStorage.setItem('isolated', 'host'));
      await shot(host, 'start');
      for (let round = 0; round < 2; round++) {
        const t0 = Date.now();
        await hit(host, '#invite');
        await host.waitForSelector('#out');
        const invite = await host.inputValue('#link'),
          t1 = Date.now();
        assert.ok(invite.startsWith(url + '#pair1='));
        if (!round) await checkQR(host, invite);
        await guest.goto(round ? url : invite);
        if (round) {
          await hit(guest, '#paste');
          await guest.fill('#incoming', invite);
          await hit(guest, '#apply');
        }
        assert.equal(await guest.evaluate(() => localStorage.getItem('isolated')), null);
        await guest.waitForSelector('#join');
        assert.equal(await guest.evaluate(() => window.configs.length), 0);
        assert.equal(new URL(guest.url()).hash, '');
        const t2 = Date.now();
        await hit(guest, '#join');
        await guest.waitForSelector('#out');
        const answer = await guest.inputValue('#link'),
          t3 = Date.now();
        if (!round) await checkQR(guest, answer);
        let extra;
        if (!round) {
          await host.fill('#incoming', invite);
          await hit(host, '#apply');
          await host.waitForFunction(() => document.querySelector('#error').textContent.length > 0);
          await host.fill('#incoming', answer);
        }
        const t4 = Date.now();
        if (round) {
          extra = await a.newPage();
          await extra.goto(answer);
        } else await hit(host, '#apply');
        await Promise.all([playing(host), playing(guest)]);
        const t5 = Date.now();
        await extra?.close();
        for (const p of [host, guest])
          assert.ok(
            await p.evaluate(() => window.configs.length > 0 && window.configs.every((s) => s.length === 0)),
          );
        await steer(host, 338, 211);
        await steer(guest, 382, 211);
        for (const p of [host, guest]) await p.waitForFunction(() => window.__beacon().score === 1);
        await host.waitForFunction(() => Math.abs(window.__beacon().peerX - 382) < 4);
        await guest.waitForFunction(() => Math.abs(window.__beacon().peerX - 338) < 4);
        await steer(host, 245, 150);
        await steer(guest, 483, 290);
        await host.waitForFunction(() => window.__beacon().peerX >= 480);
        await shot(host, 'playing');
        if (phone && !round) {
          await host.setViewportSize({ width: 844, height: 390 });
          await shot(host, 'landscape');
          await steer(host, 265, 120);
          await guest.waitForFunction(() => Math.abs(window.__beacon().peerX - 265) < 4);
          await host.setViewportSize(config.viewport);
        }
        const sample = await host.evaluate(async () => {
          const start = window.__beacon(),
            t = performance.now();
          await new Promise((r) => setTimeout(r, 1200));
          const end = window.__beacon();
          return {
            framesSent: end.sent - start.sent,
            framesReceived: end.received - start.received,
            ms: Math.round(performance.now() - t),
          };
        });
        assert.ok(sample.framesSent > 0 && sample.framesReceived > 0);
        assert.ok(sample.framesSent <= Math.ceil(sample.ms / 50) + 1);
        console.log(
          tier,
          round ? 'opened answer' : 'pasted answer',
          JSON.stringify({
            invite: invite.length,
            reply: answer.length,
            inviteMs: t1 - t0,
            replyMs: t3 - t2,
            connectMs: t5 - t4,
            ...sample,
          }),
        );
        if (round) await host.close();
        else await hit(guest, '#leave');
        const stay = round ? guest : host;
        await stay.waitForFunction(
          () => document.querySelector('#status').textContent.includes('left'),
          undefined,
          { timeout: 18000 },
        );
        assert.deepEqual(errors, []);
      }
    } catch (e) {
      for (const p of [host, guest])
        if (!p.isClosed())
          console.error(
            await p.evaluate(() => [
              document.querySelector('#status')?.textContent,
              document.querySelector('#error')?.textContent,
              window.__beacon?.(),
            ]),
          );
      console.error(errors);
      throw e;
    } finally {
      await a.close();
      await b.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}
