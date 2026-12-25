// What the review of the big TETHER branch found, one check each: vehicles you can drive away, orders in attack /
// defend, the war's front, the flight log, bot tanks that aim, and the shared server.
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MusicDirector } from '../../src/audio/musicDirector.ts';
import { Career } from '../../examples/tethered/src/client/career.ts';
import { FirstSortieGuide } from '../../examples/tethered/src/client/firstSortie.ts';
import { defaultKeybinds, KEYBIND_DEFS, rebind } from '../../examples/tethered/src/client/prefs.ts';
import { canvasPoint, mapPoint } from '../../examples/tethered/src/client/tacticalMap.ts';
import { AuthRoom, AuthServerManager, mergeInputs } from '../../examples/tethered/src/net/authServer.ts';
import { HistoryBuffer, withLagCompensation } from '../../examples/tethered/src/net/lagComp.ts';
import { AuthNetClient } from '../../examples/tethered/src/net/netClient.ts';
import { decodeControl, decodeSnapshot, encodeControl, encodeInput, type ControlMessage } from '../../examples/tethered/src/net/protocol.ts';
import { createCampaign, FRONTIER_SECTORS, isFrontline, recordSectorResult } from '../../examples/tethered/src/sim/campaign.ts';
import { MAPS, type GameMap } from '../../examples/tethered/src/sim/map.ts';

import { Match } from '../../examples/tethered/src/sim/match.ts';
import { applyPacePreset, MOVE, PACE_PRESETS } from '../../examples/tethered/src/sim/physics.ts';
import { certPointsFromXp } from '../../examples/tethered/src/sim/progression.ts';
import { Role } from '../../examples/tethered/src/sim/roles.ts';
import { SCRAP_COSTS, SCRAP_RULES } from '../../examples/tethered/src/sim/squad.ts';
import { forwardOf, VEHICLES, type VehicleKind } from '../../examples/tethered/src/sim/vehicles.ts';
import { idleInput, World, type GameEvent, type Input, type Player } from '../../examples/tethered/src/sim/world.ts';
import { flatMap } from './flatmap.ts';

const step = (w: World, by: Record<number, Partial<Input>> = {}, ticks = 1): GameEvent[] => {
  const out: GameEvent[] = [];
  for (let i = 0; i < ticks; i++) {
    w.step(w.players.map((p) => ({ ...idleInput(p.yaw, p.pitch), ...by[p.id] })));
    out.push(...w.events);
  }
  return out;
};
const arena = (vehicles: GameMap['vehicles'] = []): GameMap => ({ ...flatMap(), vehicles });
const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe('calling a vehicle', () => {
  it('puts it where it can drive away, on every map and from every spawn, or keeps the Scrap', () => {
    const kinds: VehicleKind[] = ['bike', 'hammer', 'apc', 'tank', 'kestrel'];
    let asked = 0;
    const stuck: string[] = [];
    const placed = { bike: 0, hammer: 0, apc: 0, tank: 0, kestrel: 0 };
    for (const id of Object.keys(MAPS)) {
      const spots = MAPS[id]().spawns.flatMap((list, team) => list.map((s) => ({ ...s, team })));
      for (const [n, spot] of spots.entries()) {
        const kind = kinds[n % kinds.length];
        asked++;
        const w = new World(MAPS[id](), { seed: 1 });
        const p = w.addPlayer('Caller', spot.team, false);
        step(w);
        p.pos = { x: spot.pos.x, y: spot.pos.y + 0.05, z: spot.pos.z };
        p.yaw = spot.yaw;
        p.scrap = SCRAP_RULES.max;
        const v = w.callVehicle(p, kind);
        if (!v) {
          expect(p.scrap).toBe(SCRAP_RULES.max);
          expect(w.events.some((e) => e.type === 'vehicleDenied' && e.p === p.id)).toBe(w.canCall(kind));
          continue;
        }
        placed[kind]++;
        expect(p.scrap).toBe(SCRAP_RULES.max - SCRAP_COSTS[kind]!);
        if (VEHICLES[kind].airborne) continue;
        // Drive it: forwards, or back.
        const from = { ...v.pos };
        let best = 0;
        p.vehicle = v.id;
        p.seat = 0;
        v.driver = p.id;
        for (const mz of [1, -1]) {
          v.pos = { ...from };
          v.vel = { x: 0, y: 0, z: 0 };
          for (let i = 0; i < 180; i++) {
            step(w, { [p.id]: { yaw: v.yaw, mz } });
            best = Math.max(best, Math.hypot(v.pos.x - from.x, v.pos.z - from.z));
          }
        }
        if (best < 3) stuck.push(`${id} ${n} ${kind} ${best.toFixed(1)}m`);
      }
    }
    for (const kind of kinds) expect(placed[kind], kind).toBeGreaterThan(0);
    console.log('[vehicle calls placed]', JSON.stringify(placed), 'of', asked);
    expect(stuck).toEqual([]);
  }, 120_000);

  it('never puts it out of sight of the caller or past a gate, unless at the base', () => {
    const w = new World(MAPS.deepcut(), { seed: 3 });
    const p = w.addPlayer('A', w.assault!.attackers, false);
    step(w, {}, 2);
    p.scrap = SCRAP_RULES.max;
    const v = w.callVehicle(p, 'apc');
    if (v) {
      const eye = w.eye(p);
      const seen = w.col.clear(eye, { ...v.pos, y: v.pos.y + 1.2 });
      const home = w.assault!.spawnPoints(p.team).some((s) => Math.hypot(s.pos.x - v.pos.x, s.pos.z - v.pos.z) < 0.1);
      expect(seen || home).toBe(true);
    }
    // Nothing that flies over them, and no pods.
    expect(w.canCall('kestrel')).toBe(false);
    expect(w.callVehicle(p, 'kestrel')).toBeNull();
    expect(p.scrap).toBe(SCRAP_RULES.max - (v ? SCRAP_COSTS.apc! : 0));
    p.spawnTarget = 'drop';
    p.dropPos = { x: 0, y: 0, z: 0 };
    p.alive = false;
    p.respawnAt = w.time;
    step(w, {}, 3);
    expect(p.alive).toBe(true);
    expect(p.dropPodT).toBeLessThanOrEqual(0);
  });

  it('shows a driver where the gun will hit', () => {
    for (const [kind, pitch] of [['tank', 0.05], ['tank', -0.1], ['kestrel', -0.3]] as const) {
      const wall = { min: { x: -30, y: 0, z: -42 }, max: { x: 30, y: 20, z: -40 } };
      const w = new World({ ...flatMap(wall), vehicles: [{ kind, team: 0, pos: { x: 0, y: 0, z: 0 }, yaw: 0 }] }, { seed: 2 });
      const p = w.addPlayer('D', 0, false);
      step(w, {}, 2);
      const v = w.vehicles[0];
      p.vehicle = v.id;
      p.seat = 0;
      v.driver = p.id;
      step(w, { [p.id]: { yaw: 0, pitch } }, 30);
      const mark = w.driverAim(v, 0, pitch)!;
      let end = null as { x: number; y: number; z: number } | null;
      for (let i = 0; i < 240 && !end; i++) {
        for (const e of step(w, { [p.id]: { yaw: 0, pitch, fire: i === 0 } })) {
          if (kind === 'tank' ? e.type === 'explode' : e.type === 'vehicleShot') end = (e as { pos?: typeof mark; to?: typeof mark }).pos ?? (e as { to: typeof mark }).to;
        }
      }
      expect(end, `${kind} ${pitch}`).not.toBeNull();
      const far = Math.hypot(mark.x - v.pos.x, mark.z - v.pos.z);
      expect(Math.hypot(end!.x - mark.x, end!.y - mark.y, end!.z - mark.z), `${kind} ${pitch}: ${JSON.stringify([mark, end])}`).toBeLessThan(1.5 + far * 0.08);
    }
    expect(new World(arena([{ kind: 'bike', team: 0, pos: { x: 0, y: 0, z: 0 }, yaw: 0 }]), { seed: 2 }).driverAim({ kind: 'bike' } as never, 0, 0)).toBeNull();
  });

  it('keeps a Kestrel over the arena', () => {
    const w = new World(arena([{ kind: 'kestrel', team: 0, pos: { x: 0, y: 0, z: 0 }, yaw: 0 }]), { seed: 2 });
    const p = w.addPlayer('Pilot', 0, false);
    step(w);
    const v = w.vehicles[0];
    p.vehicle = v.id;
    p.seat = 0;
    v.driver = p.id;
    step(w, { [p.id]: { jump: true } }, 240);
    const edge = { x: 0, z: 0 };
    for (const b of w.map.boxes) {
      edge.x = Math.max(edge.x, b.max.x);
      edge.z = Math.max(edge.z, b.max.z);
    }
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2, 0.8]) step(w, { [p.id]: { yaw, mz: 1, jump: true } }, 1200);
    expect(v.dead).toBe(false);
    expect(Math.abs(v.pos.x)).toBeLessThanOrEqual(edge.x);
    expect(Math.abs(v.pos.z)).toBeLessThanOrEqual(edge.z);
    expect(v.pos.y).toBeGreaterThan(3);
  });
});

describe('squad gear', () => {
  it('does not carry over into the second round', () => {
    const w = new World(MAPS.deepcut(), { seed: 5 });
    const p = w.addPlayer('A', 0, false);
    w.addPlayer('B', 1, false);
    step(w, {}, 2);
    step(w, { [p.id]: { beacon: true, ping: true } });
    expect(w.beacons.length).toBe(1);
    w.assault!.clock = 0;
    step(w, {}, 5);
    expect(w.assault!.phase).toBe('intermission');
    step(w, {}, 60 * 11);
    expect(w.assault!.round).toBe(1);
    expect(w.beacons).toEqual([]);
    expect(w.pings).toEqual([]);
  });

  it('comes back beside a beacon, not inside the wall next to it', () => {
    const base = flatMap();
    const w = new World({ ...base, boxes: [...base.boxes, { min: { x: 1, y: 0, z: -3 }, max: { x: 3, y: 4, z: 3 }, kind: 'wall' } as GameMap['boxes'][number]] }, { seed: 6 });
    const p = w.addPlayer('A', 0, false);
    step(w);
    w.beacons.push({ id: 900, owner: p.id, team: 0, squad: 0, pos: { x: 0.4, y: 0, z: 0 }, health: 100, maxHealth: 100, dead: false, born: 0 });
    p.spawnTarget = 'beacon';
    p.alive = false;
    p.respawnAt = w.time;
    step(w, {}, 3);
    expect(p.alive).toBe(true);
    expect(Math.hypot(p.pos.x - 0.4, p.pos.z)).toBeLessThan(1.6);
    expect(p.pos.x).toBeLessThan(0.7);
  });

  it('pays a relay once per capture, not for stepping in and out', () => {
    const w = new World({ ...flatMap(), relays: [{ x: 0, y: 0, z: 0 }, { x: 60, y: 0, z: 0 }] }, { seed: 7 });
    const p = w.addPlayer('A', 0, false);
    const q = w.addPlayer('B', 1, false);
    step(w);
    const put = (who: Player, x: number) => (who.pos = { x, y: who.pos.y, z: 0 });
    put(q, 40);
    p.scrap = 0;
    let captures = 0;
    for (let i = 0; i < 6; i++) {
      put(p, 0);
      captures += step(w).filter((e) => e.type === 'relay' && e.what === 'capture').length;
      put(p, 20);
      step(w);
    }
    expect(captures).toBe(1);
    expect(p.scrap).toBeLessThanOrEqual(SCRAP_RULES.capture + 1);
    // The other side takes it, and then it is worth taking again.
    put(q, 0);
    expect(step(w).some((e) => e.type === 'relay' && e.what === 'capture' && e.team === 1)).toBe(true);
    put(q, 40);
    step(w);
    put(p, 0);
    expect(step(w).some((e) => e.type === 'relay' && e.what === 'capture' && e.team === 0)).toBe(true);
    expect(w.stats.of(p.id).captures).toBe(2);
  });

  it('mends what repairTarget names, and counts it', () => {
    const w = new World(arena([{ kind: 'apc', team: 0, pos: { x: 0, y: 0, z: -5 }, yaw: 0 }]), { seed: 8 });
    const p = w.addPlayer('A', 0, false, Role.Engineer);
    step(w);
    p.pos = { x: 0, y: 0, z: 0 };
    p.yaw = 0;
    expect(w.repairTarget(p)).toBeNull();
    const v = w.vehicles[0];
    v.health -= 150;
    expect(w.repairTarget(p)).not.toBeNull();
    const before = v.health;
    step(w, { [p.id]: { repair: true } }, 60);
    expect(v.health).toBeGreaterThan(before);
    expect(w.stats.of(p.id).repaired).toBeCloseTo(v.health - before, 3);
    p.yaw = Math.PI;
    expect(w.repairTarget(p)).toBeNull();
  });
});

describe('bot tanks', () => {
  it('point the gun at what they shoot, and hit it', () => {
    let hits = 0;
    for (const seed of [1, 2, 3, 4]) {
      const m = new Match({ map: 'basin', teamSize: 1, difficulty: 'normal', humanTeam: -1, seed });
      const w = m.world;
      const [a, b] = w.players;
      const bot = m.bots.find((x) => x.id === a.id)!;
      m.bots.length = 0;
      m.bots.push(bot);
      for (let i = 0; i < 3; i++) m.step();
      const v = w.vehicles.find((x) => x.kind === 'tank' && x.team === a.team)!;
      a.pos = { ...v.pos };
      a.vehicle = v.id;
      a.seat = 0;
      v.driver = a.id;
      for (let i = 0; i < 60 * 12; i++) {
        // A target 30 m ahead of the nose, somewhat to the side, standing still.
        const f = forwardOf(v.yaw + 0.35);
        const x = v.pos.x + f.x * 30;
        const z = v.pos.z + f.z * 30;
        const g = w.col.groundBelow({ x, y: v.pos.y + 12, z }, 30);
        b.alive = true;
        b.health = 100;
        b.armour = b.shield = 0;
        if (g !== null) b.pos = { x, y: g, z };
        b.vel = { x: 0, y: 0, z: 0 };
        m.step();
        hits += w.events.filter((e) => e.type === 'hit' && e.attacker === a.id && e.victim === b.id).length;
        if (a.vehicle !== v.id) break;
      }
    }
    expect(hits).toBeGreaterThan(3);
  }, 60_000);
});

describe('the war and the flight log', () => {
  it('moves the front only at the front, and takes both headquarters to end it', () => {
    const s = createCampaign();
    const hq = FRONTIER_SECTORS.find((x) => x.hq === 1)!;
    expect(isFrontline(s, hq.id)).toBe(false);
    const res = recordSectorResult(s, hq.map, 0, 1);
    expect(res.state.owners).toEqual(s.owners);
    const front = FRONTIER_SECTORS.find((x) => s.owners[x.id] === 1 && isFrontline(s, x.id))!;
    expect(recordSectorResult(s, front.id, 0, 1).state.owners[front.id]).toBe(0);
  });

  it('spends certificate points once, whether they came from XP or from orders', () => {
    expect(certPointsFromXp(250, 1)).toBe(0);
    expect(certPointsFromXp(250, 3, 2)).toBe(0);
    expect(certPointsFromXp(500, 2, 3)).toBe(3);
    const c = new Career(memory());
    c.book.bonusCp = 2;
    expect(c.unlockCert('trim-carbon')).toBe(true);
    expect(c.certPoints).toBe(0);
    expect(c.unlockCert('visor-ice')).toBe(false);
  });

  it('counts repairs and captures toward orders and mastery', () => {
    const m = new Match({ map: 'nightfall', humanTeam: 0, difficulty: 'normal', seed: 7 });
    m.world.stats.of(m.human).repaired = 230;
    m.world.stats.of(m.human).captures = 3;
    m.world.endMatch(1);
    const c = new Career(memory());
    c.record(m.world, m.human);
    expect(c.book.mastery.repairs).toBe(2);
    expect(c.book.mastery.captures).toBe(3);
  });

  it('pays the first sortie once', () => {
    const paid: boolean[] = [];
    const g = new FirstSortieGuide(undefined, (first) => paid.push(first));
    const me = { id: 0, slideT: 1 } as Player;
    for (let i = 0; i < 2; i++) {
      g.start();
      g.step([{ type: 'jump', p: 0 }, { type: 'fire', p: 0 }, { type: 'enter', p: 0 }] as GameEvent[], me, true, defaultKeybinds(), 'touch');
      expect(g.active).toBe(false);
    }
    expect(paid).toEqual([true, false]);
  });
});

describe('controls and maps', () => {
  afterEach(() => applyPacePreset('standard'));

  it('never leaves two actions on one key', () => {
    const keys = rebind(defaultKeybinds(), 'ping', 'KeyR');
    expect(keys.ping).toBe('KeyR');
    expect(keys.reload).toBe('KeyT');
    expect(new Set(Object.values(keys)).size).toBe(KEYBIND_DEFS.length);
  });

  it('finds the spot under a finger on a letterboxed map', () => {
    // 520×360 shown in a 340×210 element: the picture is 303 px wide, with bands beside it.
    const rect = { left: 10, top: 20, width: 340, height: 210 };
    const mid = canvasPoint(rect, 520, 360, 10 + 170, 20 + 105);
    expect(mid).toEqual({ x: 260, y: 180 });
    const b = { cx: 0, cz: 0, span: 100 };
    expect(mapPoint(b, 520, 360, mid)).toEqual({ x: 0, y: 0, z: 0 });
    const top = mapPoint(b, 520, 360, canvasPoint(rect, 520, 360, 10 + 170 + 105, 20))!;
    expect(top.x).toBeCloseTo(50);
    expect(top.z).toBeCloseTo(-50);
    expect(mapPoint(b, 520, 360, canvasPoint(rect, 520, 360, 12, 100))).toBeNull();
  });

  it('goes back to your own tuning after the classic pace', () => {
    const run = MOVE.run;
    MOVE.run = 9.5;
    applyPacePreset('standard');
    expect(MOVE.run).toBe(9.5);
    applyPacePreset('classicUt');
    expect(MOVE.run).toBe(PACE_PRESETS.classicUt.run);
    applyPacePreset('classicUt');
    applyPacePreset('standard');
    expect(MOVE.run).toBe(9.5);
    MOVE.run = run;
  });

  it('starts the next match without the last one’s battle music', () => {
    const d = new MusicDirector([
      { id: 'calm', name: 'calm', use: 'day' },
      { id: 'fight', name: 'fight', use: 'tension' },
    ] as never);
    for (let i = 0; i < 3; i++) d.reportCombat(400 + i);
    expect(d.updateAdaptive(403, 0.9)).toBe('tension');
    d.resetCombat();
    expect(d.updateAdaptive(1, 0.9)).toBe('day');
  });
});

describe('the shared server', () => {
  const controls = (sent: Uint8Array[]) => sent.map(decodeControl).filter((m): m is ControlMessage => !!m);
  const join = (room: AuthRoom, id: string, extra: object = {}) => {
    const sent: Uint8Array[] = [];
    const msg = room.join(id, { name: id, ...extra }, (b) => sent.push(b));
    if (msg.type !== 'welcome') throw Error('expected a welcome');
    return { sent, msg };
  };

  it('plays at the same speed at 30 steps a second, and uses every input', () => {
    const run = (hz: number) => {
      const room = new AuthRoom({ id: 'r', map: 'yard', teamSize: 2, tickRate: hz, seed: 4 });
      const { sent, msg } = join(room, 'a');
      for (let i = 0; i < hz * 2; i++) {
        for (let k = 0; k < 60 / hz; k++) room.handleMessage('a', encodeInput({ seq: i * (60 / hz) + k + 1, ackTick: 0, input: { ...idleInput(0, 0), mz: 1 } }));
        room.step(1 / hz);
      }
      const last = sent.map(decodeSnapshot).filter(Boolean).at(-1)!;
      return { tick: room.health().tick, seq: last.lastInputSeq, pos: room.match.world.players[msg.playerId].pos };
    };
    const a = run(60);
    const b = run(30);
    expect(a.tick).toBe(120);
    expect(b.tick).toBe(120);
    expect(b.seq).toBe(120);
    expect(b.pos).toEqual(a.pos);
  });

  it('works off a burst instead of lagging behind it, and drops no press', () => {
    const room = new AuthRoom({ id: 'r', map: 'yard', teamSize: 2, seed: 4 });
    const { sent } = join(room, 'a');
    for (let s = 1; s <= 12; s++) room.handleMessage('a', encodeInput({ seq: s, ackTick: 0, input: idleInput(0, 0) }));
    for (let i = 0; i < 12; i++) {
      room.handleMessage('a', encodeInput({ seq: 13 + i, ackTick: 0, input: idleInput(0, 0) }));
      room.step();
    }
    expect(24 - sent.map(decodeSnapshot).filter(Boolean).at(-1)!.lastInputSeq).toBeLessThanOrEqual(6);
    const both = mergeInputs({ ...idleInput(0, 0), jump: true, weapon: 3 }, { ...idleInput(1, 0), fire: true });
    expect(both).toMatchObject({ jump: true, fire: true, weapon: 3, yaw: 1 });
  });

  it('listens again after a reconnect, and tells everyone their frame in the next round', () => {
    const room = new AuthRoom({ id: 'r', map: 'yard', teamSize: 3, lobbySec: 1, seed: 9 });
    const a = join(room, 'a');
    for (let s = 1; s <= 50; s++) {
      room.handleMessage('a', encodeInput({ seq: s, ackTick: s, input: idleInput(0, 0) }));
      room.step();
    }
    room.disconnect('a');
    const back = join(room, 'a2', { token: a.msg.token });
    expect(back.msg.playerId).toBe(a.msg.playerId);
    room.handleMessage('a2', encodeInput({ seq: 1, ackTick: 0, input: { ...idleInput(0, 0), mz: 1 } }));
    for (let i = 0; i < 4; i++) room.step();
    expect(back.sent.map(decodeSnapshot).filter(Boolean).at(-1)!.lastInputSeq).toBe(1);

    const client = new AuthNetClient(() => {});
    for (const b of back.sent) client.receive(b);
    expect(client.lastAckTick).toBeGreaterThan(0);
    room.match.world.endMatch(0);
    back.sent.length = 0;
    for (let i = 0; i < 70; i++) room.step();
    const start = controls(back.sent).find((m) => m.type === 'roundStart');
    if (start?.type !== 'roundStart') throw Error('expected a round start');
    expect(room.match.world.players[start.playerId]).toMatchObject({ bot: false, name: 'a', team: start.team });
    client.receive(encodeControl(start));
    expect(client.playerId).toBe(start.playerId);
    expect(client.lastAckTick).toBe(0);
  });

  it('hands out tokens that nobody can work out', () => {
    const tokens = [0, 1].map(() => join(new AuthRoom({ id: 'r', map: 'yard', teamSize: 2, seed: 5 }), 'a').msg.token);
    expect(tokens[0]).toMatch(/^[0-9a-f]{32}$/);
    expect(tokens[0]).not.toBe(tokens[1]);
  });

  it('does not let come-and-go visitors take the match apart', () => {
    const room = new AuthRoom({ id: 'r', map: 'yard', teamSize: 4, seed: 5 });
    for (let i = 0; i < 30; i++) {
      join(room, `v${i}`);
      room.disconnect(`v${i}`);
      expect(room.disconnectedGraceCount).toBeLessThanOrEqual(2);
    }
    expect(room.match.bots.length).toBeGreaterThanOrEqual(6);
    // A full room: whoever is at the door goes before whoever left.
    for (let i = 0; i < 8; i++) join(room, `p${i}`);
    room.disconnect('p0');
    expect(room.join('late', { name: 'late' }, () => {}).type).toBe('welcome');
    expect(room.join('later', { name: 'later' }, () => {}).type).toBe('error');
  });

  it('closes empty rooms and leaves out players who stopped playing', () => {
    const mgr = new AuthServerManager(1, 60, false, 2);
    const room = mgr.getOrCreateRoom('one', { map: 'yard', teamSize: 2, reconnectGraceSec: 1, idleSec: 3 })!;
    expect(mgr.getOrCreateRoom('two', { map: 'yard', teamSize: 2 })).toBeNull();
    const closed = vi.fn();
    room.join('a', { name: 'a' }, () => {}, closed);
    for (let i = 0; i < 28; i++) mgr.stepAll(0.1);
    expect(closed).not.toHaveBeenCalled();
    for (let i = 0; i < 5; i++) mgr.stepAll(0.1);
    expect(closed).toHaveBeenCalledTimes(1);
    expect(mgr.rooms.size).toBe(1);
    for (let i = 0; i < 25; i++) mgr.stepAll(0.1);
    expect(mgr.rooms.size).toBe(0);
    expect(mgr.getOrCreateRoom('two', { map: 'yard', teamSize: 2 })).not.toBeNull();
  });

  it('answers floods and nonsense with nothing', () => {
    const room = new AuthRoom({ id: 'r', map: 'yard', teamSize: 2, seed: 5 });
    const { sent, msg } = join(room, 'a');
    sent.length = 0;
    for (let i = 0; i < 500; i++) room.handleMessage('a', encodeControl({ type: 'ping', t: i }));
    room.handleMessage('a', encodeControl({ type: 'ping', t: 'x'.repeat(200) as unknown as number }));
    expect(controls(sent).filter((m) => m.type === 'pong').length).toBe(1);
    room.step(2);
    room.handleMessage('a', encodeControl({ type: 'loadout', role: 1.5, loadout: 0 }));
    expect(Number.isInteger(room.match.world.players[msg.playerId].nextRole)).toBe(true);
    const odd = join(room, 'b', { role: Number.NaN });
    expect(room.match.world.players[odd.msg.playerId].nextRole).toBe(0);
    // Votes: one notice, however often the vote changes.
    room.match.world.endMatch(0);
    room.step(2);
    sent.length = 0;
    for (let i = 0; i < 40; i++) room.handleMessage('a', encodeControl({ type: 'vote', map: msg.voteOptions[i % 2] }));
    room.step(0.3);
    room.step(0.01);
    expect(controls(sent).filter((m) => m.type === 'lobby').length).toBe(1);
  });

  it('reads the address its own proxy saw, not the one the caller wrote', () => {
    const mgr = new AuthServerManager(4, 2, true);
    expect(mgr.clientIp('127.0.0.1', '1.2.3.4, 203.0.113.9')).toBe('203.0.113.9');
    expect(mgr.clientIp('127.0.0.1', '1.2.3.4, 203.0.113.9, 10.0.0.1')).toBe('203.0.113.9');
    expect(new AuthServerManager().clientIp('198.51.100.7', '1.2.3.4')).toBe('198.51.100.7');
  });

  it('does not put the shooter’s own vehicle back in time', () => {
    const w = new World(arena([{ kind: 'apc', team: 0, pos: { x: 0, y: 0, z: 0 }, yaw: 0 }, { kind: 'bike', team: 1, pos: { x: 9, y: 0, z: 0 }, yaw: 0 }]), { seed: 4 });
    const driver = w.addPlayer('D', 0, false);
    const gunner = w.addPlayer('G', 0, false);
    const [apc, bike] = w.vehicles;
    driver.vehicle = gunner.vehicle = apc.id;
    const hist = new HistoryBuffer(24);
    for (let t = 1; t <= 10; t++) {
      w.tick = t;
      apc.pos.x = driver.pos.x = gunner.pos.x = t;
      bike.pos.x = 9 + t;
      hist.record(w);
    }
    withLagCompensation(w, hist, driver.id, 4, 12, () => {
      expect(apc.pos.x).toBe(10);
      expect(gunner.pos.x).toBe(10);
      expect(bike.pos.x).toBe(13);
    });
    expect(bike.pos.x).toBe(19);
  });

  it('starts with plain node, lets a player in, and refuses a stranger’s page', async () => {
    const child = spawn(process.execPath, ['scripts/tether-auth-server.mjs', '--port', '0', '--team-size', '2'], { stdio: ['ignore', 'pipe', 'pipe'] });
    try {
      const url = await new Promise<string>((ok, no) => {
        let text = '';
        child.stdout.on('data', (d) => {
          text += d;
          const m = /ws:\/\/[\d.]+:\d+/.exec(text);
          if (m) ok(m[0]);
        });
        child.stderr.on('data', (d) => (text += d));
        child.on('exit', () => no(Error(text)));
      });
      const socket = new WebSocket(`${url}/?room=t&map=yard&name=Pilot`);
      socket.binaryType = 'arraybuffer';
      const seen = await new Promise<string[]>((ok, no) => {
        const got: string[] = [];
        socket.onerror = () => no(Error('refused'));
        socket.onmessage = (e: MessageEvent<ArrayBuffer>) => {
          const bytes = new Uint8Array(e.data);
          got.push(decodeControl(bytes)?.type ?? (decodeSnapshot(bytes) ? 'snapshot' : '?'));
          if (got.includes('welcome') && got.includes('snapshot')) ok(got);
        };
      });
      expect(seen[0]).toBe('welcome');
      socket.close();
      const status = await new Promise((ok, no) => {
        const headers = { Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': 'dGVzdGluZy10ZXN0aW5nIQ==', Origin: 'https://elsewhere.example' };
        request(url.replace('ws:', 'http:'), { headers }, (res) => ok(res.statusCode)).on('upgrade', () => ok(101)).on('error', no).end();
      });
      expect(status).toBe(403);
    } finally {
      child.kill();
    }
  }, 40_000);
});
