import { readFileSync, writeFileSync } from 'node:fs';
let p = 'scripts/smoke.mjs', t = readFileSync(p, 'utf8');
const once = (a, b) => { if (t.split(a).length !== 2) throw new Error('changed: ' + a); t = t.replace(a, b); };
once("await watchScene(page);", `await watchScene(page);
    await page.addInitScript(() => {
      // After the page's own work of each frame, in the same frame: what is on the canvas that is about to be shown?
      const seen = (window.__own = { looks: 0, blank: 0, log: [] });
      const small = document.createElement('canvas'); small.width = 32; small.height = 18;
      const g = small.getContext('2d', { willReadFrequently: true });
      const raf = window.requestAnimationFrame.bind(window);
      let drawn = 0;
      const proto = WebGL2RenderingContext.prototype;
      // Draws that go to the canvas itself, and those that go elsewhere, since the last look.
      let own = 0, other = 0;
      for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'clear', 'blitFramebuffer']) {
        const f = proto[k]; proto[k] = function (...a) { (this.__fb ? other++ : own++); return f.apply(this, a); };
      }
      const bind = proto.bindFramebuffer;
      proto.bindFramebuffer = function (target, fb) { if (target !== this.READ_FRAMEBUFFER) this.__fb = fb; return bind.call(this, target, fb); };
      window.requestAnimationFrame = (cb) => raf((time) => { cb(time); setLate(); });
      const look = () => {};
      const setLate = () => {
        const c = (window.__scene?.canvases ?? []).filter((e) => e.isConnected).sort((a, b) => b.width * b.height - a.width * a.height)[0];
        if (c && own) {
          g.clearRect(0, 0, 32, 18); g.drawImage(c, 0, 0, 32, 18);
          const d = g.getImageData(0, 0, 32, 18).data; const s = new Set();
          for (let i = 0; i < d.length; i += 4) s.add(d[i] >> 3 << 10 | d[i + 1] >> 3 << 5 | d[i + 2] >> 3);
          seen.looks++;
          if (s.size < 3) seen.blank++;
          seen.log.push(s.size + '/' + own + '/' + other); if (seen.log.length > 12) seen.log.shift();
        } else if (c && other) { seen.log.push('none/' + other); if (seen.log.length > 12) seen.log.shift(); }
        own = other = 0; look();
      };
      look();
    });`);
t = t.replace("import { checkScene", "import { measure, checkScene");
once("if (scene.state === 'lost') errors", `const own = () => page.evaluate(() => { const o = window.__own; return o.looks + ' looks ' + o.blank + ' blank ' + o.log.slice(-2).join(' '); });
      const shot = async (wait) => {
        const style = await page.addStyleTag({ content: '*{visibility:hidden!important}[data-scene-check]{visibility:visible!important}' });
        if (wait) await page.evaluate(() => new Promise((done) => { const n = window.__own.looks; const t = setInterval(() => { if (window.__own.looks >= n + 2) { clearInterval(t); done(); } }, 20); }));
        const m = await measure(page, await page.screenshot({ timeout: 240_000 })); await style.evaluate((el) => el.remove()); return m.colours;
      };
      for (let k = 0; k < 12; k++) {
        const plain = (await measure(page, await page.screenshot({ timeout: 240_000 }))).colours;
        const hidden = await shot(false);
        const plain2 = (await measure(page, await page.screenshot({ timeout: 240_000 }))).colours;
        const waited = await shot(true);
        console.log('     FOUR plain ' + plain + ' hidden ' + hidden + ' plain ' + plain2 + ' waited ' + waited + ' own ' + await own());
      }
      if (scene.state === 'lost') errors`);
writeFileSync(p, t);
