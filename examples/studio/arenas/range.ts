import { idleInput, World } from '../../tethered/src/sim/world.ts';
import { W, WEAPONS } from '../../tethered/src/sim/weapons.ts';
import { blankMap } from '../../tethered/src/editor/doc.ts';
import { arsenalScope, readRules, type ArenaRules } from './rules.ts';

/** Four seconds of primary fire in the actual simulation. A high-health target stays up for the whole sample. */
export function tryWeapon(rules: ArenaRules, slot: number, distance: number) {
  const scoped = arsenalScope(readRules(rules));
  return scoped(() => {
    const world = new World(blankMap('custom:range-test', 'Test range'), { seed: 43, roles: false });
    const shooter = world.addPlayer('Operator', 0, false),
      target = world.addPlayer('Target', 1, false);
    shooter.pos = { x: -30, y: 0, z: 0 };
    target.pos = { x: -30 + distance, y: 0, z: 0 };
    shooter.weapon = slot;
    shooter.has[slot] = true;
    shooter.ammo[slot] = WEAPONS[slot].maxAmmo;
    target.health = 100000;
    target.armour = 0;
    const hits: number[] = [],
      shots: number[] = [];
    for (let i = 0; i < 240; i++) {
      const before = target.health;
      target.vel = { x: 0, y: 0, z: 0 };
      target.pos = { x: -30 + distance, y: 0, z: 0 };
      const fire = slot === W.Rail ? i % 95 < 60 : slot === W.Pistol ? i % 2 === 0 : true;
      world.step([{ ...idleInput(-Math.PI / 2, -Math.atan2(0.47, distance)), fire }, idleInput(Math.PI / 2)]);
      if (world.events.some((e) => e.type === 'fire' && e.p === shooter.id)) shots.push(i);
      if (target.health < before) hits.push(i);
    }
    return { shots, hits, damage: Math.round(100000 - target.health) };
  });
}
