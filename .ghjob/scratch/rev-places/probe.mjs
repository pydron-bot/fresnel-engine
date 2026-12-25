import { readFileSync } from 'node:fs';
import { boot, frames } from './lib.mjs';
const [, , map, backend = 'webgl'] = process.argv;
const W = process.env.WT || '/home/runner/work/fresnel-engine/fresnel-engine';
const M = JSON.parse(readFileSync(`${W}/examples/public/assets/curbside/maps/${map}.json`, 'utf8'));
const { page, errors, close } = await boot({ map, backend, tier: 'phone' });
page.setDefaultTimeout(120000);
const run = async (name, f, a) => { try { console.log(`## ${name}\n${JSON.stringify(await page.evaluate(f, a), null, 0).replace(/\},\{/g, '},\n{')}`); } catch (e) { console.log(`## ${name} FAILED ${e.message.slice(0, 500)}`); } };
await run('spots', (M) => {
  const d = window.curbsideDemo, c = d.collision, g = d.graph;
  const test = (kind, x, z, r = 0.45) => {
    const q = c.resolveCircle(x, z, r), off = Math.hypot(q.x - x, q.z - z), wet = d.waterQuery.wet(x, z);
    const h = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 }, near = g.nearest(x, z, 60, h);
    const under = c.queryRadius(x, z, r).map((k) => k.id).slice(0, 4);
    return { kind, x, z, off: +off.toFixed(2), wet, road: near ? +h.dist.toFixed(1) : null, under };
  };
  const p = M.places, k = M.content, out = [];
  out.push(test('spawn', p.spawn.x, p.spawn.z, 1.1), test('police', p.police.x, p.police.z), test('hospital', p.hospital.x, p.hospital.z));
  for (const s of p.sprays) out.push(test('spray', s.x, s.z, 1.1));
  for (const q of k.places) out.push(test('place ' + q.id, q.x, q.z));
  for (const q of k.payphones) out.push(test(q.id, q.x, q.z, 0.1));
  for (const q of k.frenzies) out.push(test(q.id, q.x, q.z));
  k.packages.forEach((q, i) => out.push(test('package ' + i, q.x, q.z)));
  for (const j of k.jobs) for (const s of j.steps) { for (const q of s.points ?? []) out.push(test(j.id + ' collect', q[0], q[1])); if (s.x !== undefined) out.push(test(j.id + ' goto', s.x, s.z)); for (const q of s.start ?? []) if (q.x !== undefined) out.push(test(j.id + ' ' + q.tag, q.x, q.z)); }
  M.parking.forEach((q, i) => out.push(test('parking ' + i + ' ' + q.archetype, q.x, q.z, 0.9)));
  return { all: out.length, odd: out.filter((o) => o.off > 0.05 || o.wet || (o.road ?? 99) > 45 || /spawn|police|hospital|spray/.test(o.kind)) };
}, M);
await run('live markers (as snapped)', () => { const d = window.curbsideDemo; const m = d.worldMap; return Object.keys(m).slice(0, 30); });
await run('lanes blocked', () => {
  const d = window.curbsideDemo, c = d.collision, g = d.graph, out = [];
  let n = 0;
  g.edges.forEach((E, i) => { for (let k = 2; k < E.xs.length - 2; k += 2) { const dx = E.xs[k] - E.xs[k - 1], dz = E.zs[k] - E.zs[k - 1], l = Math.hypot(dx, dz) || 1, half = (E.width ?? 10) / 2; for (const s of [-0.5, 0.5]) { const x = E.xs[k] - dz / l * half * s, z = E.zs[k] + dx / l * half * s, hit = c.queryRadius(x, z, 0.9).filter((q) => q.tag !== 'vehicle' && q.tag !== 'car'); n++; if (hit.length) out.push([E.id ?? i, x | 0, z | 0, hit[0].id, hit[0].tag]); if (d.waterQuery.wet(x, z)) out.push([E.id ?? i, x | 0, z | 0, 'WET']); } } });
  return { n, blocked: out.length, out: out.slice(0, 25) };
});
// The jobs, as a player does them: phone, accept, each step.
for (const j of M.content.jobs) {
  const ph = M.content.payphones.find((p) => p.id === j.phone);
  const ring = await page.evaluate(async (ph) => { const d = window.curbsideDemo; d.setHeat(0); d.warpTo(ph.x + 1, ph.z + 1, false); d.fastForward(26); d.warpTo(ph.x + 1, ph.z + 1, false); d.fastForward(0.4); return document.querySelector('.dlg-ok')?.offsetParent !== null; }, ph).catch((e) => e.message);
  const txt = await page.evaluate(() => document.querySelector('.dlg-ok')?.closest('section,div[class*=dlg],[role=dialog]')?.innerText?.slice(0, 300));
  console.log(`## job ${j.id} phone opens the briefing: ${ring} | ${JSON.stringify(txt)}`);
  if (!(await page.evaluate(() => { const b = document.querySelector('.dlg-ok'); if (!b || b.offsetParent === null) return false; b.click(); return true; }))) { await page.evaluate((id) => { window.curbsideDemo.triggerPayphoneJob(id); }, j.id); await frames(page, 2); await page.evaluate(() => document.querySelector('.dlg-ok')?.click()); }
  await frames(page, 2);
  for (let i = 0; i < 14; i++) {
    const s = await page.evaluate(async () => {
      const d = window.curbsideDemo, a = d.getActiveJob(); if (!a) return null;
      const step = a.job.steps[a.stepIdx] ?? {}, t = a.targetPos; const at = d.carPosition;
      const r = { id: a.job.id, text: a.goalText ?? a.stepText, progress: a.progress, left: a.timer, target: t && [t.x | 0, t.z | 0] };
      return r;
    });
    if (!s) break;
    console.log('  ', JSON.stringify(s));
    await page.evaluate(async () => {
      const d = window.curbsideDemo, a = d.getActiveJob(), txt = a.goalText ?? '';
      if (/PICKUP/.test(txt) && /BORROW/.test(txt)) d.applyArchetypeVehicle('pickup');
      if (/SPORTS CAR/.test(txt) && /FIND/.test(txt)) d.applyArchetypeVehicle('sports');
      if (/HEAT/.test(txt)) d.setHeat(0);
      if (a.targetPos) d.warpTo(a.targetPos.x, a.targetPos.z, false);
      d.fastForward(1.5);
      if (/FIRESTARTERS|TOWEL SELLERS/.test(txt)) { for (const p of d.crowd.pedestrians) if (p.missionTag || p.tag) window.__tags = (window.__tags ?? []).concat(p.missionTag ?? p.tag); d.vehicleBlast('rocket', a.targetPos?.x ?? 0, a.targetPos?.z ?? 0, true, null); d.fastForward(2); }
      d.playerHealth.reset?.();
    });
    await frames(page, 2);
  }
  await run(`job ${j.id} end`, () => ({ active: window.curbsideDemo.getActiveJob()?.goalText ?? null, passed: window.curbsideDemo.storySave.missions, card: document.querySelector('.dlg-ok')?.offsetParent ? document.querySelector('.dlg-ok').closest('section,div[class*=dlg],[role=dialog]')?.innerText?.slice(0, 200) : null, tags: window.__tags }));
  await page.evaluate(() => { const b = document.querySelector('.dlg-ok'); if (b?.offsetParent) b.click(); }); await frames(page, 2);
}
await run('respray clears stars', (s) => { const d = window.curbsideDemo; d.setHeat(120); const a = d.wantedDirector.stars; d.warpTo(s.x, s.z, false); d.fastForward(2); const p = d.carPosition; return { before: a, after: d.wantedDirector.stars, moved: Math.hypot(p.x - s.x, p.z - s.z) }; }, M.places.sprays[0]);
for (const kind of ['triggerWasted', 'triggerBusted']) {
  await page.evaluate((k) => { const d = window.curbsideDemo; d.setHeat(0); d.warpTo(d.graph.nodes[5].x, d.graph.nodes[5].z, false); d.fastForward(1); d[k](); d.fastForward(14); }, kind); await frames(page, 4);
  await run(kind, () => { const d = window.curbsideDemo; const ended = d.ended; if (d.ended) d.respawnRun(); d.fastForward(1); const p = d.player.position, q = d.collision.resolveCircle(p.x, p.z, 0.4); return { ended, x: p.x, z: p.z, car: d.carPosition, inside: Math.hypot(q.x - p.x, q.z - p.z), wet: d.waterQuery.wet(p.x, p.z) }; });
  await page.evaluate(() => { for (const b of document.querySelectorAll('.dlg-ok,[class*=perk] button')) if (b.offsetParent) { b.click(); break; } });
}
await run('texts', () => ({ title: document.title, hud: document.body.innerText.replace(/\s+/g, ' ').slice(0, 900) }));
await run('traffic after 60 s', () => { const d = window.curbsideDemo; const n = d.graph.nodes[4]; d.warpTo(n.x, n.z, false); d.fastForward(60); const a = d.traffic.agents.filter((q) => !q.away && !q.wrecked); return { live: a.length, stopped: a.filter((q) => Math.abs(q.speed) < 0.3).length, wet: a.filter((q) => d.waterQuery.wet(q.x, q.z)).length, inWalls: a.filter((q) => d.collision.queryRadius(q.x, q.z, 0.6).some((k) => /solid|building|wall/.test(k.tag))).length, peds: d.crowd.pedestrians.filter((p) => d.collision.queryRadius(p.x ?? p.position?.x, p.z ?? p.position?.z, 0.1).some((k) => /solid|building|wall/.test(k.tag))).length, crowd: d.crowd.pedestrians.length }; });
console.log('errors', errors.length, errors.slice(0, 5)); await close();
