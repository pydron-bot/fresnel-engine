import { it } from 'vitest';
import { Match } from '../../examples/tethered/src/sim/match.ts';
it('pings', () => {
  for (const id of ['terminal', 'nightfall', 'basin']) {
    const m = new Match({ map: id, humanTeam: 0, seed: 3, difficulty: 'normal' } as never), w = m.world as any, me = w.players[m.human];
    const kinds: Record<string, number> = {}; let on = 0, n = 0;
    for (let i = 0; i < 60 * 180 && !w.over; i++) { m.step(); for (const e of w.events) if (e.type === 'ping' && e.ping.team === me.team) kinds[e.ping.kind] = (kinds[e.ping.kind] ?? 0) + 1; on += w.pings.filter((p: any) => p.team === me.team).length; n++; }
    console.log('PROBE PINGS', id, 'own team in', Math.round(n / 60), 's', JSON.stringify(kinds), 'markers on screen on average', (on / n).toFixed(1), 'team size', w.settings.teamSize);
  }
}, 300000);
it('tank bots', () => {
  for (const s of [1, 2, 3]) { const m = new Match({ map: 'basin', humanTeam: -1, seed: s, difficulty: 'normal' } as never), w = m.world as any; let shells = 0, kills = 0, near = 0, sum = 0; const seen = new Set();
    for (let i = 0; i < 60 * 600 && !w.over; i++) { m.step(); for (const p of w.projectiles) if (p.kind === 'shell' && !seen.has(p.id)) { seen.add(p.id); shells++; const o = w.players[p.owner]; let best = 9; for (const q of w.players) if (q.alive && q.team !== p.team) { const d = Math.hypot(q.pos.x - p.pos.x, q.pos.y + 0.9 - p.pos.y, q.pos.z - p.pos.z), l = Math.hypot(p.vel.x, p.vel.y, p.vel.z); const c = ((q.pos.x - p.pos.x) * p.vel.x + (q.pos.y + 0.9 - p.pos.y) * p.vel.y + (q.pos.z - p.pos.z) * p.vel.z) / d / l; best = Math.min(best, Math.acos(Math.min(1, c))); } sum += best; if (best < 0.06) near++; } for (const e of w.events) if (e.type === 'kill' && e.weapon === 'tankcannon') kills++; }
    console.log('PROBE TANKBOT seed', s, 'shells', shells, 'kills', kills, 'aimed within 3.4 deg of any enemy', near, 'mean angle off deg', ((sum / shells) * 57.3).toFixed(0)); }
}, 300000);
