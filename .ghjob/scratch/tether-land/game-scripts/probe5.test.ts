import { it } from 'vitest';
import { Match } from '../../examples/tethered/src/sim/match.ts';
import { idleInput } from '../../examples/tethered/src/sim/world.ts';
it('who destroys the Kestrel', () => {
  for (const mode of ['bots', 'frozen'] as const) for (const start of ['pad', 'mid'] as const) for (const seed of [3, 4]) {
    const m = new Match({ map: 'basin', humanTeam: 0, seed, difficulty: 'normal', humanRole: 0 } as never), w = m.world as any, me = w.players[m.human]; m.step(idleInput(0));
    if (mode === 'frozen') w.dev.freezeBots = true;
    const v = w.vehicles.find((x: any) => x.kind === 'kestrel' && x.team === 0); const pad = { ...v.pos };
    if (start === 'mid') { v.pos = { x: 50, y: 30, z: 30 }; v.prevPos = { ...v.pos }; }
    v.driver = me.id; me.vehicle = v.id; me.seat = 0; me.pos = { ...v.pos };
    const by: Record<string, number> = {}; const orig = w.damageVehicle.bind(w); let first = -1, far = 0; const dists: number[] = [];
    w.damageVehicle = (x: any, a: number, p: any, crash = false, from?: any) => { const h0 = x.health; orig(x, a, p, crash, from); if (x === v && x.health < h0) { if (first < 0) first = w.time; const k = crash ? 'crash' : p ? `${p.id === me.id ? 'SELF' : p.team === 1 ? 'enemy' : 'own team'} ${p.name ?? p.id}` : 'nobody'; by[k] = Math.round((by[k] ?? 0) + h0 - x.health); if (p) dists.push(Math.hypot(p.pos.x - v.pos.x, p.pos.y - v.pos.y, p.pos.z - v.pos.z)); } };
    let t = 0; const t0 = w.time;
    for (; t < 60 * 60 && !v.dead && me.vehicle === v.id; t++) { const g = w.col.groundBelow({ ...v.pos, y: v.pos.y + 1 }, 90) ?? 0; m.step({ ...idleInput(0), jump: v.pos.y - g < 22, crouch: v.pos.y - g > 25 }); }
    dists.sort((a, b) => a - b);
    console.log('PROBE WHO', mode, start, 'seed', seed, 'pad', JSON.stringify(pad), 'from', t0.toFixed(1), 'first hurt', first.toFixed(1), 'end', w.time.toFixed(1), 'dead', v.dead, 'hull', Math.round(v.health), 'at', JSON.stringify(v.pos), 'aboard', me.vehicle === v.id, 'by', JSON.stringify(by), 'attacker distance min/median/max', dists.length ? [dists[0], dists[dists.length >> 1], dists[dists.length - 1]].map(Math.round) : null, 'phase', w.phase, 'nearest enemy', Math.round(Math.min(...w.players.filter((q: any) => q.team === 1).map((q: any) => Math.hypot(q.pos.x - v.pos.x, q.pos.z - v.pos.z)))));
  }
}, 300000);
