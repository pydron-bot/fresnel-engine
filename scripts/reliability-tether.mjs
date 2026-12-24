// TETHER on a phone that misbehaves: node scripts/reliability-tether.mjs [--backend=webgpu|webgl] [--only=name,…]
// Needs `npm run build:tether` (or TETHER_DIST). Upright from the start, never turned before the first picture is judged.
import { assert, loseGpu, runChecks } from './reliability-lib.mjs';
import { SORTIE_BEATS } from '../examples/tethered/src/client/firstSortie.ts';

const UPRIGHT = { width: 393, height: 700 };
const state = (page) => page.evaluate(() => {
  const t = window.__tether;
  const r = t.renderer;
  const c = r.pipeline.renderer.domElement;
  return {
    screen: document.body.dataset.screen,
    tick: t.match.world.tick,
    failed: r.pipeline.failed,
    recovering: t.recovery.active,
    buffer: c.width / c.height,
    aspect: r.camera.aspect,
    window: innerWidth / innerHeight,
    backend: r.pipeline.backendName,
    calls: r.pipeline.stats.draws,
    triangles: r.pipeline.stats.triangles,
    canvases: document.querySelectorAll('#view canvas').length,
  };
});
const screenIs = (page, s) => page.waitForFunction((s) => document.body.dataset.screen === s, s);
const drawn = (page) => page.waitForFunction(() => {
  const t = window.__tether;
  return !t.recovery.active && !t.renderer.busy && !t.renderer.pipeline.failed && t.renderer.pipeline.renderer.info.frame > 2;
});
const lose = (page) => page.evaluate(`(${loseGpu})(window.__tether.renderer.pipeline.renderer)`);

async function play(phone) {
  const { page } = phone;
  if ((await state(page)).screen === 'playing') return;
  if ((await state(page)).screen === 'watch') {
    // The checks before this one may end watching the bots: out through the menu, as a player would.
    await page.tap('#spec-exit');
    await screenIs(page, 'menu');
  }
  if ((await state(page)).screen === 'menu') await page.tap('#deploy');
  else await page.tap('#btn-resume');
  await screenIs(page, 'playing');
  await drawn(page);
}

async function moving(page) {
  const { tick } = await state(page);
  await page.waitForFunction((t) => window.__tether.match.world.tick > t + 5, tick);
}

async function sampleBudget(page, label, maxDraws, maxTris = 0) {
  await moving(page);
  const sample = await page.evaluate(async () => {
    const r = window.__tether.renderer;
    let maxD = 0;
    let maxT = 0;
    for (let i = 0; i < 6; i++) {
      await new Promise((res) => requestAnimationFrame(res));
      const { draws, triangles } = r.pipeline.stats;
      if (draws > maxD) maxD = draws;
      if (triangles > maxT) maxT = triangles;
    }
    return { maxD, maxT };
  });
  assert(sample.maxD > 0 && sample.maxD <= maxDraws, `${label} phone draws regression: ${sample.maxD} > ${maxDraws}`);
  if (maxTris > 0) assert(sample.maxT > 0 && sample.maxT <= maxTris, `${label} phone tris regression: ${sample.maxT} > ${maxTris}`);
  return sample;
}

async function survived(phone, label) {
  const { page } = phone;
  await drawn(page);
  const s = await state(page);
  assert.equal(s.screen, 'paused', 'play waits at the pause screen');
  assert.equal(s.canvases, 1);
  assert.equal(s.backend, phone.backend === 'webgpu' ? 'WebGPU' : 'WebGL 2');
  await play(phone);
  await moving(page);
  assert((await phone.contrast('#view canvas')) > 40, 'the new renderer draws the arena');
  await phone.shot(label);
}

await runChecks({
  dist: process.env.TETHER_DIST ?? 'dist-tether',
  size: UPRIGHT,
  async open({ page, base, backend, turn }) {
    await turn(UPRIGHT.width, UPRIGHT.height);
    await page.goto(`${base}index.html?seed=1&tier=phone&backend=${backend}`);
    await page.waitForFunction(() => window.__tether);
  },
  checks: {
    async portrait(phone) {
      const { page } = phone;
      await play(phone);
      const s = await state(page);
      assert(Math.abs(s.buffer - s.window) < 0.02 && Math.abs(s.aspect - s.window) < 0.01, `sized for the screen: ${JSON.stringify(s)}`);
      assert((await phone.contrast('#view canvas')) > 40, 'the arena is on the screen, upright, with no turn');
      await page.waitForTimeout(3200);
      assert(await page.locator('#picture').isHidden(), 'no blank-picture warning');
      assert.equal(await page.evaluate(() => sessionStorage.getItem('tether.gpuRecovered')), null, 'the first renderer drew it: none was built again');
      await sampleBudget(page, 'yard', 200, 310_000);
      assert.deepEqual(await phone.outside('#touch-controls button'), [], 'controls clear of the notch and home bar');
      await phone.shot('tether-portrait');
    },
    async budgets(phone) {
      const { page, base, backend } = phone;
      for (const map of ['rift', 'deepcut', 'terminal', 'railhead']) {
        await page.goto(`${base}index.html?seed=1&map=${map}&tier=phone&backend=${backend}`);
        await page.waitForFunction(() => window.__tether);
        await play(phone);
        await sampleBudget(page, map, 200, 310_000);
      }
    },
    async 'upright-hud'(phone) {
      const { page, base, backend } = phone;
      const modes = [
        ['yard', `seed=1&map=yard&tier=phone&backend=${backend}`],
        ['deepcut', `seed=1&map=deepcut&tier=phone&backend=${backend}`],
        ['nightfall', `seed=1&map=nightfall&tier=phone&backend=${backend}`],
        ['course', `seed=1&drill=course&tier=phone&backend=${backend}`],
        ['watch-yard', `watch=1&seed=7&map=yard&tier=phone&backend=${backend}`],
        ['watch-deepcut', `watch=1&seed=7&map=deepcut&tier=phone&backend=${backend}`],
      ];
      const sizes = [
        [393, 700],
        [360, 640],
        [430, 932],
        [667, 375],
        [844, 390],
        [932, 430],
      ];
      for (const [label, query] of modes) {
        const isWatch = label.startsWith('watch-');
        await phone.turn(393, 700);
        await page.goto(`${base}index.html?${query}`);
        await page.waitForFunction(() => window.__tether && window.__tether.renderer && !window.__tether.renderer.busy);
        if (isWatch) {
          await page.waitForFunction(() => document.body.classList.contains('watching'));
        } else {
          if (label !== 'course') await play(phone);
          else {
            await screenIs(page, 'playing');
            await page.tap('#view canvas');
          }
          await page.waitForFunction(() => document.body.classList.contains('touch-playing'));
        }
        await drawn(page);
        for (const [w, h] of sizes) {
          await phone.turn(w, h);
          await page.waitForTimeout(150);
          const check = await page.evaluate(({ modeLabel, watchMode }) => {
            // Ensure transient callouts are measured at their live positions, then restore afterward.
            const cleanups = [];
            const banner = document.querySelector('.hud .banner');
            if (banner && !banner.classList.contains('show')) {
              const prevHtml = banner.innerHTML;
              banner.innerHTML = 'ROUND 1 · LOCAL 9 ATTACK';
              banner.classList.add('show');
              cleanups.push(() => { banner.classList.remove('show'); banner.innerHTML = prevHtml; });
            }
            const radio = document.querySelector('.radio');
            if (radio && !radio.children.length) {
              const row = document.createElement('div');
              row.textContent = 'ALPHA: Holding the line.';
              radio.appendChild(row);
              cleanups.push(() => row.remove());
            }
            const relay = document.getElementById('relay');
            if (watchMode && relay && relay.hidden) {
              const prevText = relay.textContent;
              relay.textContent = 'RELAY · 24 ms';
              relay.hidden = false;
              cleanups.push(() => { relay.hidden = true; relay.textContent = prevText; });
            }
            const toast = document.querySelector('.pr-toast');
            if (modeLabel === 'course' && toast && !toast.classList.contains('show')) {
              const prevText = toast.textContent;
              toast.textContent = 'LEAVE THE START ZONE TO GO';
              toast.classList.add('show');
              cleanups.push(() => { toast.classList.remove('show'); toast.textContent = prevText; });
            }

            const landscape = innerWidth > innerHeight;
            const mm = document.querySelector('.minimap');
            const minimapVisible = !!mm && getComputedStyle(mm).display !== 'none' && getComputedStyle(mm).visibility !== 'hidden' && mm.getBoundingClientRect().width > 20;

            const sels = [
              ['board', "#touch-controls [data-action='board']"],
              ['pause', "#touch-controls [data-action='pause']"],
              ['topbar', '.hud .topbar'],
              ['vitals', '.hud .vitals'],
              ['badge', '.hud .squad-badge'],
              ['weapon', '.hud .weapon'],
              ['minimap', '.minimap'],
              ['objective', '.hud .objective'],
              ['relay', '#relay'],
              ['radio', '.radio'],
              ['banner', '.hud .banner'],
              ['pr-card', '.pr-card'],
              ['pr-toast', '.pr-toast'],
            ];
            if (watchMode) sels.push(['spectate', '#spectate']);
            if (landscape && !watchMode) {
              for (const act of ['stick', 'ability', 'throw', 'throwAlt', 'ads', 'alt', 'reload', 'use', 'fire', 'swap', 'jump', 'crouch', 'dodge']) {
                sels.push([`btn:${act}`, `#touch-controls [data-action='${act}']`]);
              }
            }
            const rects = [];
            for (const [name, sel] of sels) {
              const el = document.querySelector(sel);
              if (!el || el.hidden) continue;
              const st = getComputedStyle(el);
              if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0 || el.classList.contains('hidden')) continue;
              const r = el.getBoundingClientRect();
              if (r.width < 2 || r.height < 2) continue;
              const isBtn = name.startsWith('btn:');
              rects.push({
                name,
                el,
                isBtn,
                x0: r.left,
                y0: r.top,
                x1: r.right,
                y1: r.bottom,
                clip: !isBtn && (r.left < -1 || r.right > innerWidth + 1 || el.scrollWidth > el.clientWidth + 2),
              });
            }
            const overlaps = [];
            for (let i = 0; i < rects.length; i++) {
              for (let j = i + 1; j < rects.length; j++) {
                const a = rects[i], b = rects[j];
                if (a.isBtn && b.isBtn) continue;
                if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
                const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
                const oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
                if (ox > 1 && oy > 1) overlaps.push(`${a.name}<->${b.name}(${Math.round(ox)}x${Math.round(oy)})`);
              }
            }
            const clipped = rects.filter((r) => r.clip).map((r) => `${r.name}(sw=${r.el.scrollWidth}>cw=${r.el.clientWidth})`);
            for (const fn of cleanups) fn();
            return { overlaps, clipped, minimapVisible, landscape };
          }, { modeLabel: label, watchMode: isWatch });
          assert(check.minimapVisible, `${label} ${w}x${h} minimap must be visible`);
          assert.deepEqual(check.overlaps, [], `${label} ${w}x${h} HUD overlaps: ${check.overlaps.join(', ')}`);
          assert.deepEqual(check.clipped, [], `${label} ${w}x${h} HUD clipped: ${check.clipped.join(', ')}`);
          if (isWatch) assert.deepEqual(await phone.outside('#spectate button'), [], `${label} ${w}x${h} spectate controls clear of the notch and home bar`);
        }
      }
    },
    async rotation(phone) {
      const { page } = phone;
      await play(phone);
      for (const [w, h] of [[667, 375], [393, 700]]) {
        await phone.turn(w, h);
        await page.waitForFunction(() => Math.abs(window.__tether.renderer.camera.aspect - innerWidth / innerHeight) < 0.01);
        const s = await state(page);
        assert(Math.abs(s.buffer - w / h) < 0.02, `buffer ${s.buffer} for ${w}x${h}`);
        assert.deepEqual(await phone.outside('#touch-controls button'), [], `controls clear of the notch at ${w}x${h}`);
        await moving(page);
        assert((await phone.contrast('#view canvas')) > 40, `a picture at ${w}x${h}`);
        await phone.shot(`tether-${w}x${h}`);
      }
    },
    async thumbs(phone) {
      const { page } = phone;
      await play(phone);
      const stick = await phone.centre('#touch-controls [data-action=stick]');
      for (let i = 0; i < 3; i++) {
        await phone.holding(stick, async (tap) => {
          await tap('#touch-controls [data-action=pause]');
          await screenIs(page, 'paused');
          await tap('#btn-resume');
          await screenIs(page, 'playing');
        });
      }
      // A lone finger: the browser sends its own click as well, and it still counts once.
      await page.evaluate(() => {
        window.__presses = 0;
        document.getElementById('btn-resume').addEventListener('click', () => window.__presses++);
      });
      await page.tap('#touch-controls [data-action=pause]');
      await screenIs(page, 'paused');
      await page.tap('#btn-resume');
      await screenIs(page, 'playing');
      await page.waitForTimeout(400);
      assert.equal(await page.evaluate(() => window.__presses), 1);
    },
    async orders(phone) {
      const { page, base, backend, turn } = phone;
      const mapOpen = (on) => page.waitForFunction((on) => document.getElementById('tactical').classList.contains('hidden') !== on, on);
      const mine = (body) => page.evaluate(`(() => { const m = window.__tether.match, w = m.world, p = w.players[m.human]; return (${body}); })()`);
      const until = (body) => page.waitForFunction(`(() => { const m = window.__tether.match, w = m.world, p = w.players[m.human]; return (${body}); })()`);
      await turn(360, 640);
      await page.goto(`${base}index.html?seed=1&map=yard&tier=phone&backend=${backend}`);
      await page.waitForFunction(() => window.__tether);
      // The war, from the menu: there at once, and it closes.
      await page.tap('#frontier-open');
      await mapOpen(true);
      assert.equal(await page.locator('#tactical .lat-node').count(), 8, 'the war map is drawn over the menu');
      await phone.shot('tether-war');
      await page.tap('#tactical .tac-close');
      await mapOpen(false);

      await page.tap('#btn-sortie');
      await screenIs(page, 'playing');
      await drawn(page);
      await mine('(w.dev.freezeBots = true, w.players.forEach((q) => w.invulnerable.add(q.id)), p.scrap = 300, 0)');
      await until('p.alive && p.onGround');
      for (const [w, h] of [[360, 640], [667, 375], [320, 568], [393, 700]]) {
        await turn(w, h);
        await moving(page);
        // The lesson's card, at every step: whole, over no control, and clear of the sight.
        const hidden = await page.evaluate((beats) => beats.flatMap(({ title, touch }) => {
          document.querySelector('.sc-title').textContent = title;
          document.querySelector('.sc-hint').textContent = touch;
          const card = document.querySelector('.sortie-coach').getBoundingClientRect();
          const hits = (r) => Math.min(r.right, card.right) - Math.max(r.left, card.left) > 2 && Math.min(r.bottom, card.bottom) - Math.max(r.top, card.top) > 2;
          const out = [...document.querySelectorAll('#touch-controls button, .minimap')].filter((b) => b.getBoundingClientRect().width && hits(b.getBoundingClientRect())).map((b) => b.dataset.action ?? 'minimap');
          if (hits(new DOMRect(innerWidth / 2 - 14, innerHeight / 2 - 14, 28, 28))) out.push('the sight');
          if (card.left < 0 || card.right > innerWidth || !card.width) out.push('the edge');
          return out.map((o) => `${title}: ${o}`);
        }), SORTIE_BEATS.map(({ title, touch }) => ({ title, touch })));
        assert.deepEqual(hidden, [], `the first-sortie card at ${w}x${h}`);
        await phone.shot(`tether-sortie-${w}x${h}`);
      }

      // Every order, with fingers alone.
      await page.tap('.minimap canvas');
      await mapOpen(true);
      await phone.shot('tether-orders');
      await page.tap('#tactical .tac-spawns button:nth-child(2)');
      assert.equal(await mine('p.spawnTarget'), 'base');
      await page.locator('#tactical canvas').tap();
      assert.equal(await mine('p.spawnTarget'), 'drop', 'a tap on the map is a drop pod');
      await page.tap('#tactical [data-tab=frontier]');
      await page.waitForSelector('#tactical .lat-node');
      await page.tap('#tactical [data-tab=sector]');
      const rigs = await mine('w.vehicles.length');
      await page.tap('#tactical .tac-calls button:nth-child(1)');
      await mapOpen(false);
      await screenIs(page, 'playing');
      await until(`w.vehicles.length > ${rigs}`);
      await page.tap('.minimap canvas');
      await mapOpen(true);
      await page.getByRole('button', { name: 'Place a beacon' }).tap();
      await until('w.beacons.length === 1');

      // Vehicles: flying takes up, down and fire. A tank fires. Then mend it.
      const beside = (kind) => mine(`(() => { const v = w.vehicles.find((v) => v.kind === '${kind}' && v.team === p.team); p.pos = { x: v.pos.x, y: v.pos.y + 0.1, z: v.pos.z + 3.4 }; p.vel = { x: 0, y: 0, z: 0 }; window.__tether.input.yaw = 0; return v.id; })()`);
      const riding = (kind) => until(`p.vehicle >= 0 && w.vehicleById(p.vehicle).kind === '${kind}'`);
      await beside('kestrel');
      await page.tap('#touch-controls [data-action=use]');
      await riding('kestrel');
      const ground = await mine('p.pos.y');
      await phone.holding(await phone.centre('#touch-controls [data-action=jump]'), () => until(`p.pos.y > ${ground} + 2`));
      await phone.shot('tether-kestrel');
      assert(await page.locator('#touch-controls [data-action=fire]').isVisible() && (await page.locator('#touch-controls [data-action=crouch]').isVisible()));
      await page.tap('#touch-controls [data-action=use]');
      await until('p.vehicle < 0');
      await beside('tank');
      await page.tap('#touch-controls [data-action=use]');
      await riding('tank');
      await phone.holding(await phone.centre('#touch-controls [data-action=fire]'), () => until('w.vehicleById(p.vehicle).driverGunT > 0'));
      assert(await page.locator('.hud .crosshair').isVisible(), 'a sight for the driver');
      await phone.shot('tether-tank');
      await page.tap('#touch-controls [data-action=use]');
      await until('p.vehicle < 0');
      await mine("(w.settings.roles && (p.role = 1), w.vehicles.find((v) => v.kind === 'tank' && v.team === p.team).health -= 400)");
      await beside('tank');
      await page.waitForFunction(() => document.querySelector('#touch-controls [data-action=reload]').textContent.includes('Repair'));
      await phone.holding(await phone.centre('#touch-controls [data-action=reload]'), () => until('w.stats.of(p.id).repaired > 5'));

      // The pause screen has the map too; closing it leaves the match paused.
      await page.tap('#touch-controls [data-action=pause]');
      await screenIs(page, 'paused');
      await page.tap('#btn-tactical');
      await mapOpen(true);
      await page.tap('#tactical .tac-close');
      await mapOpen(false);
      await screenIs(page, 'paused');
      await page.tap('#btn-quit');
      await screenIs(page, 'menu');
      assert(await page.locator('.sortie-coach').isHidden(), 'the lesson ends with its match');
      await turn(UPRIGHT.width, UPRIGHT.height);
    },
    async background(phone) {
      const { page } = phone;
      await play(phone);
      await phone.visible(false);
      const { tick } = await state(page);
      await page.waitForFunction(() => window.__phone.contexts.every((c) => c.state !== 'running'), null, { polling: 100 });
      await page.waitForTimeout(500);
      await phone.visible(true);
      await page.waitForFunction(() => window.__phone.contexts.length && window.__phone.contexts.every((c) => c.state === 'running'));
      const s = await state(page);
      assert.equal(s.screen, 'paused', 'back at the pause screen');
      assert.deepEqual(await phone.outside('#pause button, .hud .topbar, .hud .vitals, .hud .weapon'), [], 'the pause screen clear of the notch and home bar');
      assert(s.tick <= tick + 1, 'the match stood still');
      await play(phone);
      await moving(page);
      const [a] = await phone.audio();
      await page.waitForTimeout(300);
      const [b] = await phone.audio();
      assert(b.time > a.time, 'the sound clock runs again');
    },
    async loss(phone) {
      const { page, expected } = phone;
      expected.push(/lost|destroy/i);
      await play(phone);
      await page.evaluate(() => ((window.__samePage = true), sessionStorage.removeItem('tether.gpuRecovered')));
      const before = await state(page);
      const score = await page.evaluate(() => JSON.stringify(window.__tether.match.world.players.map((p) => [p.team, p.role])));
      await lose(page);
      await page.waitForFunction(() => window.__tether.recovery.active);
      await survived(phone, 'tether-recovered');
      const after = await state(page);
      assert(after.tick > before.tick && after.tick < before.tick + 2000, 'the same match goes on');
      assert.equal(await page.evaluate(() => JSON.stringify(window.__tether.match.world.players.map((p) => [p.team, p.role]))), score);
      assert.equal(await page.evaluate(() => window.__samePage), true, 'without reloading the page');
      // Again straight after: no loop. The player chooses.
      await lose(page);
      await page.waitForSelector('#renderer-lost');
      await page.waitForTimeout(1500);
      assert.equal(await page.locator('#renderer-lost').count(), 1);
      assert((await state(page)).recovering);
      await phone.shot('tether-gave-up');
      await page.tap('#renderer-lost button:first-of-type');
      await survived(phone, 'tether-tried-again');
    },
    async 'loss-hidden'(phone) {
      const { page, expected } = phone;
      expected.push(/lost|destroy/i);
      await play(phone);
      await page.evaluate(() => {
        sessionStorage.removeItem('tether.gpuRecovered');
        window.__old = window.__tether.renderer;
      });
      await phone.visible(false);
      await lose(page);
      // (By the clock: a hidden page gets no frames to look on.)
      await page.waitForFunction(() => window.__tether.recovery.active, null, { polling: 100 });
      await page.waitForTimeout(2000);
      assert(await page.evaluate(() => window.__old === window.__tether.renderer), 'nothing is rebuilt in the background');
      await phone.visible(true);
      await phone.shot('tether-restoring');
      await survived(phone, 'tether-recovered-hidden');
    },
  },
});
