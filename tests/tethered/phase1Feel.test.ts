import { describe, expect, it } from 'vitest';
import { Bot, makeProfile, TeamBoard } from '../../examples/tethered/src/sim/bot.ts';
import { makeMap } from '../../examples/tethered/src/sim/map.ts';
import { buildNav } from '../../examples/tethered/src/sim/nav.ts';
import { applyPacePreset, MOVE, PACE_PRESETS } from '../../examples/tethered/src/sim/physics.ts';
import { Rng } from '../../examples/tethered/src/sim/rng.ts';
import { Role } from '../../examples/tethered/src/sim/roles.ts';
import { ARC_COMBO, W } from '../../examples/tethered/src/sim/weapons.ts';
import { Dodge, idleInput, World } from '../../examples/tethered/src/sim/world.ts';
import { buildViewGauntlets, tintViewGauntlets } from '../../examples/tethered/src/client/models.ts';

describe('TETHER Phase 1 combat feel, mobility & bot parity', () => {
  it('supports switching between Standard and Classic UT pace presets', () => {
    applyPacePreset('classicUt');
    expect(MOVE.run).toBe(PACE_PRESETS.classicUt.run);
    expect(MOVE.dodge).toBe(PACE_PRESETS.classicUt.dodge);
    applyPacePreset('standard');
    expect(MOVE.run).toBe(PACE_PRESETS.standard.run);
  });

  it('gives a UT2004-style dodge-jump boost during a ground dodge', () => {
    const map = makeMap('yard');
    const w = new World(map);
    const p = w.addPlayer('Jumper', 0, false);
    p.pos = { x: 0, y: 0, z: 12 };
    p.onGround = true;
    // Kick off a forward dodge on tick 1.
    w.step([{ ...idleInput(0, 0), dodge: Dodge.Forward }]);
    expect(p.dodging).toBe(true);
    expect(p.dodgeJumpReady).toBe(true);
    const vxBefore = p.vel.x;
    const vzBefore = p.vel.z;
    // Press Jump on tick 2 inside the dodge window.
    w.step([{ ...idleInput(0, 0), jump: true }]);
    expect(Math.hypot(p.vel.x, p.vel.z)).toBeGreaterThan(Math.hypot(vxBefore, vzBefore) * 1.05);
    expect(p.dodgeJumpReady).toBe(false);
  });

  it('applies controlled self-knockback for rocket jumping', () => {
    const map = makeMap('yard');
    const w = new World(map);
    const p = w.addPlayer('Rocketeer', 0, false);
    p.pos = { x: 0, y: 0, z: 16 };
    p.onGround = true;
    w.blast({ x: 0, y: 0.1, z: 16 }, 'rocket', p);
    expect(p.onGround).toBe(false);
    expect(p.vel.y).toBeGreaterThan(2);
    expect(p.vel.y).toBeLessThanOrEqual(MOVE.jump * 1.65);
  });

  it('triggers an Arc Combo when hitscan fire hits an airborne EMP orb', () => {
    const map = makeMap('yard');
    const w = new World(map);
    const a = w.addPlayer('Combo', 0, false);
    const b = w.addPlayer('Target', 1, false);
    a.pos = { x: -10, y: 0, z: 12 };
    a.yaw = -Math.PI / 2;
    a.pitch = 0;
    a.has[W.Pistol] = true;
    a.ammo[W.Pistol] = 8;
    a.weapon = W.Pistol;
    b.pos = { x: 0, y: 0, z: 16 };
    b.shield = 50;
    w.projectiles.push({
      id: 999,
      kind: 'emp',
      owner: a.id,
      team: a.team,
      pos: { x: 0, y: 1.6, z: 12 },
      prev: { x: 0, y: 1.6, z: 12 },
      vel: { x: 0, y: 0, z: 0 },
      age: ARC_COMBO.minAge + 0.2,
      fuse: 2,
      alt: false,
      dead: false,
    });
    w.step([{ ...idleInput(-Math.PI / 2, 0), fire: true }]);
    expect(w.events.some((e) => e.type === 'explode' && e.kind === 'arcCombo')).toBe(true);
    expect(w.events.some((e) => e.type === 'feat' && e.feat === 'arcCombo' && e.p === a.id)).toBe(true);
    expect(b.shield).toBe(0);
  });

  it('reports shield and armour breaks on hit events', () => {
    const map = makeMap('yard');
    const w = new World(map);
    const a = w.addPlayer('A', 0, false);
    const b = w.addPlayer('B', 1, false);
    b.shield = 10;
    b.armour = 10;
    w.damage(b, 20, a, 'carbine', false);
    expect(w.events.find((e) => e.type === 'hit')?.broke).toBe('shield');
    w.events.length = 0;
    w.damage(b, 40, a, 'carbine', false);
    expect(w.events.find((e) => e.type === 'hit')?.broke).toBe('armour');
  });

  it('stores multiple decaying sightings in TeamBoard while keeping .sighting', () => {
    const board = new TeamBoard();
    board.spot({ x: 1, y: 0, z: 1 }, 0, 10);
    board.spot({ x: 20, y: 0, z: 2 }, 1, 11);
    board.spot({ x: -15, y: 0, z: 5 }, 2, 12);
    expect(board.sighting?.by).toBe(2);
    expect(board.recentSightings(12.5, 3)).toHaveLength(3);
    expect(board.recentSightings(12.5, 3, 1)).toHaveLength(2);
  });

  it('keeps Marksman on Rail vs distant sentry and builds 1P gauntlets', () => {
    const map = makeMap('yard');
    const w = new World(map, { roles: true });
    const nav = buildNav(map);
    const p = w.addPlayer('Marksman', 0, true, Role.Infiltrator, 1);
    p.pos = { x: -12, y: 0, z: 17 };
    p.yaw = -Math.PI / 2;
    p.has[W.Rail] = true;
    p.ammo[W.Rail] = 6;
    p.weapon = W.Pistol;
    w.sentries.push({ id: 1, owner: 9, team: 1, pos: { x: 10, y: 0, z: 17 }, yaw: 0, pitch: 0, health: 160, born: 0, refireT: 1, target: -1, targetT: 0, dead: false });
    const bot = new Bot(w, nav, new TeamBoard(), p.id, makeProfile('Marksman', 'hard', new Rng(2)), 2);
    let pickedRail = false;
    for (let i = 0; i < 40; i++) {
      const inp = bot.think(1 / 60);
      if (inp.weapon === W.Rail || p.weapon === W.Rail) pickedRail = true;
      w.step([inp]);
    }
    expect(pickedRail).toBe(true);

    const g = buildViewGauntlets(0);
    expect(g.left.children.length).toBeGreaterThan(0);
    expect(g.right.children.length).toBeGreaterThan(0);
    tintViewGauntlets(g, 1);
    expect(g.team).toBe(1);
  });
});
