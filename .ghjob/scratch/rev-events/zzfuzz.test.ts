import { afterEach, describe, expect, it } from 'vitest';
import type { Stage } from '../examples/curbside-city/events/index';
import { DT, expectNoTrace, SETTING, setting, steal, town, type Town } from './helpers/curbsideTown';
import { CATALOGUE } from '../examples/curbside-city/events/catalogue';
import { PARK_EVENTS } from '../examples/curbside-city/events/park';
import { PALMERA_EVENTS } from '../examples/curbside-city/resort/events';
afterEach(() => new Promise<void>((d) => setTimeout(d, 0)));
const rng = (s: number) => () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
const IDS = [...CATALOGUE, ...PARK_EVENTS, ...PALMERA_EVENTS].map((e) => e.id);
const bad: string[] = [];
const stats: Record<string, { n: number; miss: number; max: number; closed: number; frozen: number; ends: number[] }> = {};
const check = (t: Town, tag: string) => {
  const nan = (o: Record<string, unknown>, ks: string[]) => ks.some((k) => !Number.isFinite(o[k] as number));
  for (const p of t.crowd.pedestrians) if (nan(p as never, ['x', 'z', 'yaw'])) { bad.push(tag + ' NaN ped'); return; }
  for (const a of t.traffic.agents) if (nan(a as never, ['x', 'z', 'yaw', 'speed', 't'])) { bad.push(tag + ' NaN car'); return; }
  for (const k of t.events.props.things) if (nan(k as never, ['x', 'y', 'z', 'yaw', 'w', 'h', 'l'])) { bad.push(tag + ' NaN thing ' + k.kind); return; }
};
describe('fuzz', () => {
  for (const id of IDS) it(id, () => {
    const st = stats[id] = { n: 0, miss: 0, max: 0, closed: 0, frozen: 0, ends: [] };
    for (let seed = 1; seed <= 24; seed++) {
      const r = rng(seed * 7919), mode = seed % 8, tag = `${id}#${seed}/${mode}`;
      const t = setting(id, seed);
      t.now.held = true;
      let ok = false;
      for (let k = 0; k < 6 && !ok; k++) { t.run(1); ok = t.events.director.specs.get(id)!.weight(t.events.world) > 0 && t.events.start(id); }
      if (!ok) { st.miss++; continue; }
      st.n++;
      const run = t.events.director.live[0]?.run as unknown as Stage;
      if (!run) { bad.push(tag + ' not live after start'); continue; }
      let clock = 0, view = r() < 0.5;
      t.deps.inView = () => view;
      try {
        t.run(420, () => {
          clock += DT;
          const at = { x: run.x, z: run.z };
          if (mode === 1) t.towards(at, 12, 3);
          if (mode === 2) { t.deps.playerInCar = false; t.towards(at, 6, 1); if (r() < 0.02) t.events.noise(['horn', 'shot', 'blast', 'crash'][Math.floor(r() * 4)] as never, t.eye.x, t.eye.z, true); }
          if (mode === 3 && clock > 5 && r() < 0.01) { const h = t.crowd.pedestrians.filter((p) => p.sceneLocked); const p = h[Math.floor(r() * h.length)]; if (p) p.mode = r() < 0.6 ? 'down' : 'flee'; }
          if (mode === 4 && clock > 3 && r() < 0.01) { const h = t.traffic.agents.filter((a) => a.sceneLocked); const a = h[Math.floor(r() * h.length)]; if (a) { t.move(a.x + 2, a.z); steal(t, a); } }
          if (mode === 5) { t.towards(at, 14, 2); if (clock > 4 && r() < 0.01) { const h = t.traffic.agents.filter((a) => a.sceneLocked || a.panicTimer > 5); const a = h[Math.floor(r() * h.length)]; if (a) t.traffic.damageAgent(a, a.maxHp * r(), 12, true); } }
          if (mode === 6 && clock > 6 + seed) t.state.busy = true;
          if (mode === 7) { if (clock < 8) t.towards(at, 14, 2); if (clock > 12) t.move(t.eye.x + 0.8, t.eye.z); if (r() < 0.003) view = !view; }
          if (mode === 0 && r() < 0.01) { t.deps.playerInCar = !t.deps.playerInCar; t.towards(at, 15, 5); } else if (mode === 0) t.towards(at, 9, 4);
        }, () => { check(t, tag); st.closed = Math.max(st.closed, t.traffic.closedRoads.size); return t.events.director.live.length === 0 || bad.length > 40; });
      } catch (e) { bad.push(`${tag} THREW ${(e as Error).stack?.split('\n').slice(0, 3).join(' | ')}`); continue; }
      st.max = Math.max(st.max, clock);
      if (t.events.director.live.length) { bad.push(`${tag} still live at ${clock.toFixed(0)}`); continue; }
      try { expectNoTrace(t); } catch (e) { bad.push(`${tag} TRACE ${(e as Error).message.split('\n')[0]}`); }
      t.run(100);
      if (!t.events.world.tidied) bad.push(`${tag} not tidied after 100 s`);
      const left = t.events.props.things.filter((k) => !k.gone && k.kind !== 'board' && k.kind !== 'pigeon' && k.kind !== 'pigeonUp' && k.kind !== 'umbrella');
      if (left.length > 0) bad.push(`${tag} left lying ${[...new Set(left.map((k) => k.kind))]}`);
    }
    console.log('STAT', id, JSON.stringify({ ...st, ends: undefined }));
  }, 300000);
  it('sum', () => { console.log('BAD\n' + bad.join('\n')); });
});
