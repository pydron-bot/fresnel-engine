import { describe, expect, it } from 'vitest';
import { Bot, TeamBoard, makeProfile } from '../../examples/tethered/src/sim/bot.ts';
import { Match } from '../../examples/tethered/src/sim/match.ts';
import { buildNav } from '../../examples/tethered/src/sim/nav.ts';
import { Rng } from '../../examples/tethered/src/sim/rng.ts';
import { World, TICK } from '../../examples/tethered/src/sim/world.ts';
import { walledFlat } from './flatmap.ts';

function squad(carrier = false) {
  const map = walledFlat(28, true);
  if (carrier) map.vehicles = [{ kind: 'apc', team: 0, pos: { x: 0, y: 0, z: 0 }, yaw: -Math.PI / 2 }];
  else
    map.relays = [
      { x: 1, y: 0, z: 0 },
      { x: 1, y: 0, z: 18 },
    ];
  const w = new World(map, { seed: 14 });
  const nav = buildNav(map),
    board = new TeamBoard(),
    rng = new Rng(4);
  const bots = Array.from({ length: 4 }, (_, i) => {
    const p = w.addPlayer('Pilot ' + i, 0, true);
    p.pos = { x: carrier ? -10 : -19, y: 0, z: i * 2 - 3 };
    return new Bot(w, nav, board, p.id, makeProfile(p.name, 'normal', rng), 22 + i);
  });
  return { w, bots, step: () => w.step(bots.map((b) => b.think(TICK))) };
}

describe('team tactics', () => {
  it('separates driver and gunner approaches and releases abandoned reservations', () => {
    const board = new TeamBoard();
    board.reserveSeat(4, 0, 7, 0);
    expect(board.seatTaken(4, 0, 1, 0.8)).toBe(true);
    expect(board.seatTaken(4, 0, 7, 0.8)).toBe(false);
    expect(board.seatTaken(4, 1, 1, 0.8)).toBe(false);
    expect(board.seatTaken(4, 0, 1, 1.3)).toBe(false);
    board.reserveSeat(4, 1, 3, 2);
    board.releaseSeat(3);
    expect(board.seatTaken(4, 1, 1, 2.1)).toBe(false);
    const { w, bots, step } = squad(true);
    step();
    expect(bots.filter((b) => b.debugView().goalKind === 'ride')).toHaveLength(2);
    let crew = false;
    for (let i = 0; i < 180; i++) {
      step();
      const v = w.vehicles[0];
      if (v.driver >= 0 && v.gunner >= 0) {
        expect(v.driver).toBe(0);
        expect(v.gunner).toBe(1);
        crew = true;
        break;
      }
    }
    expect(crew).toBe(true);
  });
  it('leaves the seat available when a human reaches the carrier first', () => {
    const { w, step } = squad(true);
    step();
    const p = w.addPlayer('Local', 0, false);
    p.pos = { x: 0, y: 0, z: -2.6 };
    expect(w.freeSeat(w.vehicles[0], p)).toBe(0);
    expect(w.vehicleInReach(p)?.kind).toBe('apc');
  });
  it('sends the flank guard onto an empty relay, then returns to guard when supported', () => {
    const { w, bots, step } = squad();
    step();
    expect(bots.map((b) => b.debugView().goalKind)).toEqual(['contest', 'contest', 'contest', 'guard']);
    const guard = bots[3];
    w.players[3].pos = { ...guard.debugView().goal! };
    for (let i = 0; i < 46; i++) step();
    expect(guard.debugView().goalKind).toBe('contest');
    w.players[0].pos = { x: 1, y: 0, z: 0 };
    for (let i = 0; i < 46; i++) step();
    expect(guard.debugView().goalKind).toBe('guard');
  });
  it('spreads out and reaches every rotation of Nightfall Array', { timeout: 30000 }, () => {
    const m = new Match({ map: 'nightfall', seed: 5, difficulty: 'normal', humanTeam: -1 });
    m.step();
    const goals = m.bots.filter((b) => m.world.players[b.id].team === 0).map((b) => b.debugView());
    expect(new Set(goals.map((g) => [g.goal!.x, g.goal!.z].join(','))).size).toBe(5);
    expect(goals.filter((g) => g.goalKind === 'guard')).toHaveLength(1);
    const visited = [0, 0, 0];
    for (let i = 1; i < 75 * 60; i++) {
      m.step();
      const r = m.world.relay!;
      if (r.owner !== -1) visited[r.index]++;
    }
    for (const n of visited) expect(n).toBeGreaterThan(60);
    expect(m.world.score[0] + m.world.score[1]).toBeGreaterThan(1);
  });
});
