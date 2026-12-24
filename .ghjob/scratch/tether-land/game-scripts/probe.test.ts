import { describe, expect, it } from 'vitest';
import { Match } from '../../examples/tethered/src/sim/match.ts';
import { MAPS, makeMap } from '../../examples/tethered/src/sim/map.ts';
import { idleInput, World } from '../../examples/tethered/src/sim/world.ts';
import { bodyBox, HEIGHT, MOVE, applyPacePreset } from '../../examples/tethered/src/sim/physics.ts';
import { parseControls, roomCheck, roomOptions } from '../../examples/tethered/src/client/roomProtocol.ts';
import { applyTuning } from '../../examples/tethered/src/sim/tuning.ts';
import { Career } from '../../examples/tethered/src/client/career.ts';
import { dailyOrders, CERTIFICATIONS } from '../../examples/tethered/src/sim/progression.ts';
import { VEHICLES } from '../../examples/tethered/src/sim/vehicles.ts';
import { flatMap } from './flatmap.ts';
import { box } from '../../examples/tethered/src/sim/math.ts';
import { nearestNode } from '../../examples/tethered/src/sim/nav.ts';
const log = (...a: unknown[]) => console.log('PROBE', ...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))));
const f = (p: { x: number; y: number; z: number }) => [p.x, p.y, p.z].map((n) => Math.round(n * 100) / 100).join(',');
const st = () => { const d = new Map<string, string>(); return { getItem: (k: string) => d.get(k) ?? null, setItem: (k: string, v: string) => void d.set(k, v) }; };

describe('probe', () => {
  it('beacon beside a wall', () => {
    const base = flatMap();
    const map = { ...base, boxes: [...base.boxes, box(0.7, 0, -20, 3, 5, 20, 'wall') as never] };
    log('wall box', map.boxes.at(-1));
    const w = new World(map as never, { seed: 1 });
    const a = w.addPlayer('A', 0, false);
    a.pos = { x: 0, y: 0, z: 5 }; a.yaw = 0;
    w.step([{ ...idleInput(0), beacon: true }]);
    log('beacon', w.beacons.map((b) => f(b.pos)), 'player', f(a.pos));
    a.alive = false; a.respawnAt = w.time;
    w.step([idleInput(0)]);
    log('respawn', f(a.pos), 'inside solid:', !!w.col.overlaps(bodyBox(a.pos, HEIGHT)));
    const p0 = f(a.pos);
    for (const yaw of [0, 1.57, 3.14, -1.57]) for (let i = 0; i < 90; i++) w.step([{ ...idleInput(yaw), mz: 1, jump: i % 20 === 0 }]);
    log('after walking all 4 ways 1.5 s each', f(a.pos), 'from', p0, 'alive', a.alive);
  });
  it('drop pods on every map', () => {
    for (const id of Object.keys(MAPS)) {
      const m = new Match({ map: id, humanTeam: 0, seed: 3, difficulty: 'easy', humanRole: 0 } as never);
      m.world.dev.freezeBots = true;
      const w = m.world, me = w.players[m.human];
      for (const q of w.players) w.invulnerable.add(q.id);
      const nodes = m.nav.nodes.filter((n) => !n.dead);
      const bad: string[] = [], tot = { n: 0, bad: 0, solid: 0, noMove: 0 };
      const xs = nodes.map((n) => n.pos.x), zs = nodes.map((n) => n.pos.z);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      m.step(idleInput(0));
      for (let i = 0; i <= 12; i++) for (let j = 0; j <= 6; j++) {
        const at = { x: x0 + ((x1 - x0) * i) / 12, y: 0, z: z0 + ((z1 - z0) * j) / 6 };
        me.spawnTarget = 'drop'; me.dropPos = at;
        me.alive = false; me.respawnAt = w.time;
        m.step(idleInput(0));
        const dropped = me.dropPodT > 0;
        for (let k = 0; k < 240 && me.alive && (me.dropPodT > 0); k++) m.step(idleInput(0));
        for (let k = 0; k < 20; k++) m.step(idleInput(0));
        tot.n++;
        if (!me.alive) { tot.bad++; bad.push('dead@' + f(at)); continue; }
        const near = nodes.reduce((b, n) => Math.min(b, Math.hypot(n.pos.x - me.pos.x, n.pos.z - me.pos.z) + 2 * Math.abs(n.pos.y - me.pos.y)), 1e9);
        if (w.col.overlaps(bodyBox({ ...me.pos, y: me.pos.y + 0.02 }, HEIGHT - 0.05))) tot.solid++;
        if (near > 4) { tot.bad++; if (bad.length < 8) bad.push(`${dropped ? 'pod' : 'nopod'} asked ${f(at)} landed ${f(me.pos)} nearest walkable ${near.toFixed(1)}`); }
      }
      log('DROP', id, tot, bad);
    }
  }, 600000);
  it('deepcut: attackers drop past the gates', () => {
    const m = new Match({ map: 'deepcut', humanTeam: 0, seed: 3, difficulty: 'easy', humanRole: 0 } as never);
    const w = m.world, me = w.players[m.human], a = w.assault!;
    m.world.dev.freezeBots = true;
    log('stages', a.stageDef ? Object.keys(a.stageDef) : 0, 'attacker?', a.isAttacker(0), 'gates', a.gates.map((g: any, i: number) => [g.min, g.max, a.gateBlocks(i, 0)]), 'phase', a.phase, 'obj', a.objective.box, 'attackSpawn', a.stageDef.attackSpawns[0].pos);
    const all = (m.world.map.assault as any).stages.map((s: any) => s.objective ?? s);
    log('objectives', all.map((o: any) => o.box ?? o));
    for (let i = 0; i < 60 * 30; i++) m.step(idleInput(0));
    log('time', w.time, 'phase', a.phase, 'stage', a.stage);
    const boxes = [a.objective.box, ...(m.world.map.assault as any).stages.map((s: any) => (s.objective ?? s).box)].filter(Boolean);
    for (const b of boxes) {
      me.spawnTarget = 'drop'; me.dropPos = { x: (b.min.x + b.max.x) / 2 + 2, y: 0, z: (b.min.z + b.max.z) / 2 };
      me.alive = false; me.respawnAt = w.time;
      for (let k = 0; k < 150; k++) m.step(idleInput(0));
      log('drop to', f(me.dropPos), 'landed', f(me.pos), 'alive', me.alive, 'obj y', b.min.y, b.max.y);
    }
  });
  it('relay scrap', () => {
    const w = new World(makeMap('nightfall'), { seed: 1 });
    const a = w.addPlayer('A', 0, false); w.addPlayer('B', 1, false).pos = { x: 30, y: 0, z: 0 };
    a.scrap = 0; let caps = 0;
    for (let i = 0; i < 60 * 10; i++) {
      const r = w.relay!; a.pos = { x: r.x + (i % 10 < 5 ? 6.5 : 7.5), y: r.y, z: r.z }; a.vel = { x: 0, y: 0, z: 0 };
      w.step([idleInput(0), idleInput(0)]); caps += w.events.filter((e) => e.type === 'relay' && e.what === 'capture').length;
    }
    log('RELAY 10 s stepping over the edge: scrap', a.scrap, 'capture events', caps);
  });
  it('career', () => {
    const c = new Career(st() as never);
    c.book.xp = 250; c.book.bonusCp = 3;
    const got: string[] = [];
    for (const d of CERTIFICATIONS) got.push(`${d.id}(${d.cost}) before ${c.certPoints} ok ${c.unlockCert(d.id)} after ${c.certPoints}`);
    log('CP earned in total 4, certs bought:', got, 'spent', c.book.cpSpent);
    const seen = new Set<string>(); for (let i = 1; i < 29; i++) for (const o of dailyOrders('2026-12-' + String(i).padStart(2, '0'))) seen.add(o.id + '/' + o.kind);
    log('orders', [...seen]);
    const c2 = new Career(st() as never);
    const m = new Match({ map: 'nightfall', humanTeam: 0, difficulty: 'normal', seed: 7 });
    m.world.players[m.human].kills = 3; m.world.endMatch(0);
    c2.record(m.world, m.human); // as main.ts calls it
    log('repairs/captures after a won match as main.ts records it', c2.book.mastery, c2.book.orders);
  });
  it('tuning and pace', () => {
    applyTuning({ 'move.run': 12, 'move.dodge': 20 });
    const before = [MOVE.run, MOVE.dodge]; applyPacePreset('standard');
    log('TUNING run,dodge set', before, 'after applySettings pace', [MOVE.run, MOVE.dodge]); applyTuning({});
    log('stripped controls', Object.keys(parseControls({ ...idleInput(0), ping: true, beacon: true, repair: true, callVehicle: 'bike', spawnTarget: 'drop', dropPos: { x: 0, y: 0, z: 0 }, quickChat: 1 } as never)!));
    const run = (map: string, pace: 'standard' | 'classicUt', touch?: (m: Match) => void) => {
      applyPacePreset(pace);
      const m = new Match(roomOptions(0, map, 99)); const out: string[] = [];
      if (touch) touch(m);
      for (let i = 1; i <= 60 * 60; i++) { m.step(idleInput(0), idleInput(0)); if (i % 60 === 0) out.push(roomCheck(m)); }
      applyPacePreset('standard'); return out;
    };
    const diff = (a: string[], b: string[]) => a.findIndex((x, i) => x !== b[i]);
    for (const map of ['terminal', 'basin']) {
      const ref = run(map, 'standard');
      log('ROOM', map, 'same', diff(ref, run(map, 'standard')), 'classic pace first differing second', diff(ref, run(map, 'classicUt')),
        'drop chosen locally', diff(ref, run(map, 'standard', (m) => { const p = m.world.players[m.human]; p.spawnTarget = 'drop'; p.dropPos = { x: 0, y: 0, z: 0 }; })),
        'deaths of human', (() => { const m = new Match(roomOptions(0, map, 99)); for (let i = 0; i < 3600; i++) m.step(idleInput(0), idleInput(0)); return m.world.players[m.human].deaths; })());
    }
  }, 300000);
  it('call-in vehicles', () => {
    for (const id of Object.keys(MAPS)) {
      const row: string[] = [];
      for (const kind of ['bike', 'hammer', 'apc', 'tank', 'kestrel'] as const) {
        const m = new Match({ map: id, humanTeam: 0, seed: 3, difficulty: 'easy', humanRole: 0 } as never);
        m.world.dev.freezeBots = true;
        const w = m.world, me = w.players[m.human]; for (const q of w.players) w.invulnerable.add(q.id);
        for (let i = 0; i < 10; i++) m.step(idleInput(me.yaw));
        me.scrap = 300;
        m.step({ ...idleInput(me.yaw), callVehicle: kind });
        const v = w.vehicles.find((x) => x.pad === -1);
        if (!v) { row.push(kind + ': none'); continue; }
        me.pos = { ...v.pos, x: v.pos.x }; 
        m.step({ ...idleInput(me.yaw), use: true });
        const from = { ...v.pos }; let best = 0, out = 0; const riding = me.vehicle === v.id;
        for (let i = 0; i < 60 * 20 && !v.dead; i++) { const yaw = v.yaw + (i % 240 > 180 ? 1 : 0); m.step({ ...idleInput(yaw), mz: i % 240 > 200 ? -1 : 1, jump: kind === 'kestrel' }); best = Math.max(best, Math.hypot(v.pos.x - from.x, v.pos.z - from.z)); }
        row.push(`${kind}: riding ${riding} farthest ${best.toFixed(0)} m y ${v.pos.y.toFixed(1)} dead ${v.dead} at ${f(v.pos)}`);
      }
      log('CALL', id, row);
    }
  }, 600000);
  it('Kestrel leaves the arena', () => {
    for (const id of Object.keys(MAPS)) {
      const m = new Match({ map: id, humanTeam: 0, seed: 3, difficulty: 'easy', humanRole: 0 } as never);
      m.world.dev.freezeBots = true; const w = m.world, me = w.players[m.human]; for (const q of w.players) w.invulnerable.add(q.id);
      m.step(idleInput(me.yaw)); me.scrap = 300; m.step({ ...idleInput(me.yaw), callVehicle: 'kestrel' });
      const v = w.vehicles.find((x) => x.pad === -1 && x.kind === 'kestrel'); if (!v) { log('FLY', id, 'none'); continue; }
      me.pos = { ...v.pos }; m.step({ ...idleInput(me.yaw), use: true });
      for (let i = 0; i < 180; i++) m.step({ ...idleInput(0), jump: true });
      for (let i = 0; i < 60 * 40 && !v.dead; i++) m.step({ ...idleInput(0), mz: 1, jump: v.pos.y < 20 });
      const xs = w.map.boxes.map((b) => b.max.z), zn = w.map.boxes.map((b) => b.min.z);
      log('FLY', id, 'at', f(v.pos), 'arena z', Math.min(...zn), Math.max(...xs), 'dead', v.dead, 'terrain', !!w.map.terrain);
    }
  }, 600000);
  it('phone driver controls', () => { log('see browser probe'); expect(VEHICLES.kestrel.airborne).toBe(true); });
});
