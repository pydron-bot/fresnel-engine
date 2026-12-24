import { it } from 'vitest';
import { Match } from '../../examples/tethered/src/sim/match.ts';
const id = process.env.MAPID!;
it(id, () => {
  const run = (seed: number, cap: number) => {
    const m = new Match({ map: id, humanTeam: -1, seed, difficulty: 'normal' } as never), w = m.world as any;
    const kinds: Record<string, number> = {}, ev: Record<string, number> = {}; let h = 0, nan = 0, i = 0;
    const veh: Record<string, number> = {};
    for (; i < 60 * cap && !w.over; i++) {
      m.step();
      for (const e of w.events) { ev[e.type] = (ev[e.type] ?? 0) + 1; if (e.type === 'kill') kinds[e.weapon] = (kinds[e.weapon] ?? 0) + 1; }
      for (const v of w.vehicles) if (v.driver >= 0) veh[v.kind] = (veh[v.kind] ?? 0) + 1 / 60;
      if (i % 60 === 0) for (const p of w.players) { if (!Number.isFinite(p.pos.x + p.pos.y + p.pos.z)) nan++; h = (Math.imul(h, 31) + Math.round(p.pos.x * 1000) + Math.round(p.pos.z * 1000) + p.kills) | 0; }
    }
    for (const k in veh) veh[k] = Math.round(veh[k]);
    return { seed, over: w.over, winner: w.winner, score: w.score, time: Math.round(w.time), nan, h, kinds, veh, ev, projectiles: w.projectiles.length, suicides: w.players.map((p: any) => p.deaths).reduce((a: number, b: number) => a + b, 0) };
  };
  for (const s of [1, 2]) console.log('BOTS', id, JSON.stringify(run(s, 2400)));
  const a = run(5, 120), b = run(5, 120);
  console.log('BOTS determinism', id, a.h === b.h, a.h, b.h);
}, 3000000);
