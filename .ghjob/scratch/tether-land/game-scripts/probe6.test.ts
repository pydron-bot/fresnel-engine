import { it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Match } from '../../examples/tethered/src/sim/match.ts';
import { idleInput } from '../../examples/tethered/src/sim/world.ts';
import { createCampaign, recordSectorResult, attackableSectors, saveCampaign, loadCampaign } from '../../examples/tethered/src/sim/campaign.ts';
import { Career } from '../../examples/tethered/src/client/career.ts';
const log = (...a: unknown[]) => console.log('PROBE', ...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))));
const mem = (o: Record<string, string> = {}) => { const d = new Map(Object.entries(o)); return { d, getItem: (k: string) => d.get(k) ?? null, setItem: (k: string, v: string) => void d.set(k, v), removeItem: (k: string) => void d.delete(k), key: (i: number) => [...d.keys()][i] ?? null, get length() { return d.size; } }; };
it('war won in one battle', () => {
  const c = createCampaign(); log('WAR attackable by team 0 at the start', attackableSectors(c, 0).map((s) => s.id));
  const r = recordSectorResult(c, 'deepcut', 0, 5); log('WAR after one Deepcut win from the arena list: theatre winner', r.theaterWinner, 'cycle', r.state.cycle, 'turn', r.state.turn);
  let flips = 0, tw = 0; for (let s = 0; s < 400; s++) { const q = recordSectorResult(createCampaign(), 'yard', 0, s * 7919 + 13); if (q.aiFlip) flips++; if (q.theaterWinner !== -1) tw++; } log('WAR ai flips of 400', flips, 'wars ended', tw);
});
it('beacon kept over the round swap', () => {
  const m = new Match({ map: 'deepcut', humanTeam: 1, seed: 3, difficulty: 'easy', humanRole: 0 } as never), w = m.world as any, me = w.players[m.human], a = w.assault;
  w.dev.freezeBots = true; for (let i = 0; i < 30; i++) m.step(idleInput(me.yaw));
  log('SWAP round', a.round, 'attackers', a.attackers, 'my team', me.team, 'my spawn', me.pos);
  m.step({ ...idleInput(me.yaw), beacon: true }); const b = w.beacons.map((x: any) => ({ team: x.team, pos: x.pos })); log('SWAP beacon placed', b);
  let t = 0; for (; t < 60 * 1500 && a.round === 0; t++) m.step(idleInput(me.yaw));
  let sp: any = null; for (let i = 0; i < 60 * 30 && !sp; i++) { m.step(idleInput(me.yaw)); if (a.phase === 'play' && me.alive) sp = { ...me.pos }; }
  log('SWAP round', a.round, 'attackers', a.attackers, 'phase', a.phase, 'stage', a.stage, 'I am attacker', a.isAttacker(me.team), 'I start at', sp, 'normal attack spawn', a.stageDef.attackSpawns[0].pos, 'beacons', w.beacons.length, 'objectives', (w.map.assault as any).stages.map((s: any) => s.objective.box.min));
  const mates = w.players.filter((q: any) => q.team === me.team && q.id !== me.id).slice(0, 3).map((q: any) => q.pos); log('SWAP teammates start at', mates);
}, 600000);
it('released record', () => {
  const f = JSON.parse(readFileSync('tests/fixtures/formats/tether-saves-v1.json', 'utf8')); const s = mem(f); const c = new Career(s as never);
  log('SAVE opened', { xp: c.book.xp, sorties: c.book.sorties, wins: c.book.wins, kills: c.book.kills, sectors: c.book.sectors, recent: c.book.recent }, 'cert points given at once', c.certPoints);
  c.awardXp(150); log('SAVE keys after first write', [...s.d.keys()], JSON.parse(s.d.get('tethered.flight.1')!));
  const again = new Career(s as never); again.awardXp(1); log('SAVE reopened xp', again.book.xp);
  for (const bad of ['{"xp":5', '{"xp":-1,"sorties":0,"wins":0,"kills":0,"recent":[]}', '{"xp":5,"sorties":1,"wins":0,"kills":0,"recent":[],"mastery":{"weapons":[1]},"orders":{"dateKey":"x","counts":"zz"}}']) { const q = mem({ 'tethered.flight.1': bad }); const k = new Career(q as never); k.awardXp(10); log('SAVE damaged', bad.slice(0, 40), '->', [...q.d.entries()].map(([a, b]) => [a, b.slice(0, 60)])); }
});
it('flying over the Deepcut gates', () => {
  const m = new Match({ map: 'deepcut', humanTeam: 0, seed: 3, difficulty: 'easy', humanRole: 0 } as never), w = m.world as any, me = w.players[m.human]; w.dev.freezeBots = true; for (const q of w.players) w.invulnerable.add(q.id);
  let called = -1; for (let i = 0; i < 60 * 60 && me.vehicle < 0; i++) { const v = w.vehicles.find((x: any) => x.kind === 'kestrel'); if (v) { if (called < 0) called = w.time; me.pos = { ...v.pos }; } m.step({ ...idleInput(-Math.PI / 2), callVehicle: 'kestrel', use: !!v }); }
  const v = w.vehicles.find((x: any) => x.kind === 'kestrel'); let past = -1; for (let i = 0; i < 60 * 60 && past < 0; i++) { m.step({ ...idleInput(-Math.PI / 2), mz: v.pos.y > 14 ? 1 : 0, jump: v.pos.y < 16 }); if (v.pos.x > 66) past = w.time; }
  log('GATES Kestrel called at s', called, 'stage', w.assault.stage, 'past the last gate (x 63) at s', past, 'pos', v.pos, 'gates shut', w.assault.gates.map((g: any, i: number) => w.assault.gateBlocks(i, 0)));
  m.step({ ...idleInput(0), use: true }); for (let i = 0; i < 240; i++) m.step(idleInput(0)); log('GATES got out, alive', me.alive, 'on foot at', me.pos, 'on ground', me.onGround);
}, 300000);
it('bots fire on what: tank driver', () => { log('see probe3'); });
