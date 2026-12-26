s=open('scripts/review-probe.mjs').read()
a="        if (args.losemid) {"
s=s.replace(a,r'''        await page.evaluate(() => {
          if (window.__draws) return; const L = (window.__draws = []); let last = null, frame = -1;
          const tick = () => { requestAnimationFrame(tick); const d = window.curbsideDemo, i = d?.pipeline?.renderer?.info; if (!i || i.frame === frame) return; frame = i.frame;
            if (window.curbsidePage.map !== last) { last = window.curbsidePage.map; L.push({ map: last, n: 0, f: [] }); }
            const e = L.at(-1); e.n++; if (e.n <= 14 || e.n % 40 === 0) e.f.push(`${i.render.drawCalls ?? i.render.calls}/${Math.round(i.render.triangles / 1000)}k`); };
          requestAnimationFrame(tick);
        });
        if (args.level) {
          for (const level of args.level.split(',')) {
            await page.evaluate(driveTo, { to, from: 200, mend: true });
            await page.waitForFunction(([m, p]) => window.curbsidePage.next?.map === m && window.curbsidePage.next.progress >= p, [to, 0.5], { timeout: TIMEOUT, polling: 20 });
            const what = await page.evaluate((level) => { window.__travel.drive = null; window.curbsideDemo.teleport(0, 0); const { root } = window.curbsideDemo.frontDoorSettingsSheet;
              const b = [...root.querySelectorAll('[data-setting="quality"] button')].find((b) => b.textContent.trim().toLowerCase() === level); b.click(); [...root.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Done')?.click(); return b.textContent; }, level);
            await page.waitForFunction((l) => window.curbsideDemo.pipeline.tier === l && !window.curbsideDemo.pipeline.applying && !window.curbsideDemo.pipeline.inPrewarm, level, { timeout: TIMEOUT, polling: 250 }).catch(() => {});
            await sleep(6000);
            const s = await state(page); look = s.look; inPlay = s.inPlay ?? 0;
            say(`level ${what}: ${s.look} ${s.gpu.textures} tex ${s.gpu.mb} MB`);
          }
        }
'''+a,1)
b="      if (args.loseover) {"
s=s.replace(b,"      await sleep(9000); console.log('DRAWS', JSON.stringify(await page.evaluate(() => window.__draws)));\n"+b,1)
open('scripts/review-probe.mjs','w').write(s)
