import { describe, it } from 'vitest';
import { Match } from '../../examples/tethered/src/sim/match.ts';
import { MAPS } from '../../examples/tethered/src/sim/map.ts';
import { idleInput } from '../../examples/tethered/src/sim/world.ts';
import { roomCheck, roomOptions } from '../../examples/tethered/src/client/roomProtocol.ts';
import { anglesFromDir, sub } from '../../examples/tethered/src/sim/math.ts';
import { findPath, nearestNode } from '../../examples/tethered/src/sim/nav.ts';
const log = (...a: unknown[]) => console.log('PROBE', ...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))));
const f = (p: { x: number; y: number; z: number }) => [p.x, p.y, p.z].map((n) => Math.round(n * 10) / 10).join(',');
const solo = (id: string, seed = 3, o = {}) => { const m = new Match({ map: id, humanTeam: 0, seed, difficulty: 'normal', humanRole: 0, ...o } as never); return { m, w: m.world, me: m.world.players[m.human] }; };
describe('probe2', () => {
  it('armed ride against bots', () => {
    for (const [kind, alt, fire] of [['kestrel', 25, true], ['kestrel', 14, true], ['kestrel', 14, false], ['tank', 0, true]] as const) for (const seed of [3, 4]) {
      const { m, w, me } = solo('basin', seed);
      m.step(idleInput(0));
      const v = w.vehicles.find((x) => x.kind === kind && x.team === 0)!;
      me.pos = { ...v.pos, z: v.pos.z + 2.4 }; m.step({ ...idleInput(0), use: true });
      const riding = me.vehicle === v.id; let t = 0, gotOut = 0;
      for (; t < 60 * 300 && !w.over && !v.dead; t++) {
        let best = null as any, bd = 1e9;
        for (const q of w.players) if (q.alive && q.team === 1) { const d = Math.hypot(q.pos.x - v.pos.x, q.pos.z - v.pos.z); if (d < bd && w.col.clear({ ...v.pos, y: v.pos.y + 0.8 }, w.center(q))) { bd = d; best = q; } }
        const ang = best ? anglesFromDir(sub(w.center(best), { x: v.pos.x, y: v.pos.y + 0.85, z: v.pos.z })) : { yaw: Math.atan2(v.pos.x, v.pos.z), pitch: 0 };
        const g = w.col.groundBelow({ x: v.pos.x, y: v.pos.y + 1, z: v.pos.z }, 90) ?? 0;
        m.step({ ...idleInput(ang.yaw, ang.pitch), fire: fire && !!best && bd < 100, mz: bd > 45 ? 1 : 0, jump: kind === 'kestrel' && v.pos.y - g < alt });
        if (me.vehicle !== v.id) { gotOut++; if (!me.alive) break; }
      }
      log('ARMED', kind, 'alt', alt, 'fire', fire, 'riding', riding, 'lasted s', t / 60, 'hull', Math.round(v.health), 'dead', v.dead, 'kills', me.kills, 'deaths', me.deaths, 'score', w.score);
    }
  }, 900000);
  it('called-in heavy vehicles that cannot move', () => {
    for (const id of Object.keys(MAPS)) for (const kind of ['bike', 'hammer', 'apc', 'tank'] as const) {
      const { m, w, me } = solo(id); w.dev.freezeBots = true; for (const q of w.players) w.invulnerable.add(q.id);
      m.step(idleInput(0));
      const nodes = m.nav.nodes.filter((n) => !n.dead && !n.pad), out = { calls: 0, none: 0, stuck: 0 }, ex: string[] = [];
      const sp = w.map.spawns[0].map((s) => ({ pos: s.pos, yaw: s.yaw, base: true }));
      const spots = [...sp.slice(0, 4), ...Array.from({ length: 24 }, (_, i) => ({ pos: nodes[Math.floor(((i + 0.5) * nodes.length) / 24)].pos, yaw: (i * 0.7) % 6.28 - 3.14, base: false }))];
      const base = { calls: 0, stuck: 0 };
      for (const s of spots) {
        for (const x of w.vehicles) x.dead = true; w.vehicles.length = 0; (w as any).padReadyAt = (w as any).padReadyAt.map(() => 1e9);
        if (me.vehicle >= 0) me.vehicle = -1;
        me.pos = { ...s.pos }; me.vel = { x: 0, y: 0, z: 0 }; me.scrap = 300; me.alive = true;
        m.step({ ...idleInput(s.yaw), callVehicle: kind });
        const v = w.vehicles.find((x) => x.pad === -1); if (!v) { out.none++; continue; }
        me.pos = { ...v.pos }; m.step({ ...idleInput(s.yaw), use: true }); if (me.vehicle !== v.id) { out.none++; continue; }
        const from = { ...v.pos }; let best = 0;
        for (let k = 0; k < 8 && best < 6; k++) for (const mz of [1, -1]) for (let i = 0; i < 120; i++) { m.step({ ...idleInput(s.yaw + (k * Math.PI) / 4), mz }); best = Math.max(best, Math.hypot(v.pos.x - from.x, v.pos.z - from.z)); }
        out.calls++; if (s.base) base.calls++;
        if (best < 3) { out.stuck++; if (s.base) base.stuck++; if (ex.length < 3) ex.push(`${s.base ? 'BASE ' : ''}player ${f(s.pos)} vehicle ${f(from)} moved ${best.toFixed(1)}`); }
      }
      log('STUCK', id, kind, out, 'at own spawn', base, ex);
    }
  }, 900000);
  it('room: a drop pod or home base picked on the map', () => {
    for (const map of ['terminal', 'basin']) for (const pick of ['none', 'drop'] as const) {
      const mk = () => new Match(roomOptions(0, map, 99)); const a = mk(), b = mk(); // a: this player's browser, b: the server
      let first = -1;
      for (let i = 1; i <= 60 * 40; i++) {
        if (i === 300) { if (pick === 'drop') { const p = a.world.players[a.human]; p.spawnTarget = 'drop'; p.dropPos = { x: 5, y: 0, z: 5 }; } for (const m of [a, b]) m.world.damage(m.world.players[m.human], 1e4, null, 'fall' as never, false); }
        a.step(idleInput(0), idleInput(0)); b.step(idleInput(0), idleInput(0));
        if (i % 60 === 0 && roomCheck(a) !== roomCheck(b)) { first = i / 60; break; }
      }
      log('ROOM', map, 'picked', pick, 'first check that differs, s:', first);
    }
  }, 300000);
  it('deepcut landings near the objectives', () => {
    const { m, w, me } = solo('deepcut'); w.dev.freezeBots = true; for (const q of w.players) w.invulnerable.add(q.id);
    const a = w.assault!; m.step(idleInput(0));
    const obj = [{ x: 8, y: 0, z: 0 }, { x: 55.6, y: 0, z: 0 }]; const best = [1e9, 1e9], at = ['', '']; let past = 0, n = 0;
    for (let x = -60; x <= 100; x += 4) for (let z = -36; z <= 36; z += 4) {
      me.spawnTarget = 'drop'; me.dropPos = { x, y: 0, z }; me.alive = false; me.respawnAt = w.time;
      for (let k = 0; k < 110; k++) m.step(idleInput(0));
      if (!me.alive || a.stage !== 0) continue; n++;
      const node = nearestNode(m.nav, me.pos), np = m.nav.nodes[node].pos; if (Math.hypot(np.x - me.pos.x, np.z - me.pos.z) > 2.5 || Math.abs(np.y - me.pos.y) > 1.2) continue;
      if (me.pos.x > 63) past++;
      obj.forEach((o, i) => { const goal = nearestNode(m.nav, o); const path = findPath(m.nav, node, goal); if (!path) return; let len = 0; for (let k = 1; k < path.length; k++) { const p = m.nav.nodes[path[k - 1]].pos, q = m.nav.nodes[path[k]].pos; len += Math.hypot(p.x - q.x, p.z - q.z); } if (len < best[i]) { best[i] = len; at[i] = f(me.pos); } });
    }
    log('DEEPCUT stage', a.stage, 'pods', n, 'shortest walk to objective 1, 2', best.map(Math.round), at, 'pods on walkable floor past the last gate (x>63) at stage 0:', past, 'spawn', a.stageDef.attackSpawns[0].pos);
  }, 300000);
});
