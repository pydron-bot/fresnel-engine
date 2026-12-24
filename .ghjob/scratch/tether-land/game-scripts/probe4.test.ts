import { it } from 'vitest';
import { Match } from '../../examples/tethered/src/sim/match.ts';
import { idleInput } from '../../examples/tethered/src/sim/world.ts';
import { anglesFromDir, sub } from '../../examples/tethered/src/sim/math.ts';
it('hover', () => {
  for (const [alt, fire, ox, oz] of [[24, true, 50, 30], [14, true, 50, 30], [24, true, 70, -30], [24, false, 50, 30]] as const) for (const seed of [3, 4]) {
    const m = new Match({ map: 'basin', humanTeam: 0, seed, difficulty: 'normal', humanRole: 0 } as never), w = m.world, me = w.players[m.human]; m.step(idleInput(0));
    const v = w.vehicles.find((x) => x.kind === 'kestrel' && x.team === 0)!; v.pos = { x: ox, y: 30, z: oz }; v.prevPos = { ...v.pos }; v.driver = me.id; me.vehicle = v.id; me.seat = 0; me.pos = { ...v.pos }; let t = 0;
    for (; t < 60 * 300 && !w.over && !v.dead && me.vehicle === v.id; t++) { let best = null as any, bd = 1e9; for (const q of w.players) if (q.alive && q.team === 1) { const d = Math.hypot(q.pos.x - v.pos.x, q.pos.y - v.pos.y, q.pos.z - v.pos.z); if (d < bd && w.col.clear({ ...v.pos, y: v.pos.y + 0.8 }, w.center(q))) { bd = d; best = q; } }
      const a = best ? anglesFromDir(sub(w.center(best), { x: v.pos.x, y: v.pos.y + 0.85, z: v.pos.z })) : { yaw: 0, pitch: 0 }; const g = w.col.groundBelow({ ...v.pos, y: v.pos.y + 1 }, 90) ?? 0;
      m.step({ ...idleInput(a.yaw, a.pitch), fire: fire && !!best, jump: v.pos.y - g < alt - 0.5, crouch: v.pos.y - g > alt + 1 }); }
    console.log('PROBE HOVER alt', alt, 'fire', fire, 'seed', seed, 'lasted s', Math.round(t / 60), 'hull', Math.round(v.health), 'of 880 kills', me.kills, 'score', w.score, 'aboard', me.vehicle === v.id);
  }
}, 600000);
