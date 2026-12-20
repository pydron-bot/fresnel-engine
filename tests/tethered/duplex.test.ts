import { describe, it, expect } from 'vitest';
import { Role, usesDuplex } from '../../examples/tethered/src/sim/roles.ts';
import { CARBINE, W, T } from '../../examples/tethered/src/sim/weapons.ts';
import { World, idleInput, type Input } from '../../examples/tethered/src/sim/world.ts';
import { flatMap } from './flatmap.ts';

function setup(loadout = 1, roles = true) {
  const world = new World(flatMap(), { seed: 3, roles });
  const p = world.addPlayer('Medic', 0, false, Role.Support, loadout);
  p.pos = { x: -10, y: 0, z: 17 };
  p.yaw = -Math.PI / 2;
  const shots: number[] = [];
  const step = (input: Partial<Input> = {}) => {
    world.step([{ ...idleInput(p.yaw, 0), ...input }]);
    if (world.events.some((e) => e.type === 'fire' && !e.alt)) shots.push(world.tick);
    return world.events.find((e) => e.type === 'tracer');
  };
  return { p, shots, step };
}

describe('Support Duplex Carbine', () => {
  it('completes a tapped burst and samples the new aim on the second shot', () => {
    const { p, shots, step } = setup();
    expect(usesDuplex(p)).toBe(true);
    expect(p.nade).toBe(T.Haze);
    expect(p.ammo[W.Carbine]).toBe(100);
    const first = step({ fire: true })!;
    expect(first.to.x).toBeGreaterThan(first.from.x + 4);
    step();
    step();
    const second = step({ yaw: 0 })!;
    expect(second.to.z).toBeLessThan(second.from.z - 4);
    for (let i = 0; i < 16; i++) step();
    expect(shots).toEqual([1, 4]);
    expect(p.ammo[W.Carbine]).toBe(98);
  });

  it('repeats every fourteen ticks and never spends more ammo than available', () => {
    const { p, shots, step } = setup();
    p.ammo[W.Carbine] = 5;
    for (let i = 0; i < 32; i++) step({ fire: true });
    expect(shots).toEqual([1, 4, 15, 18, 29]);
    expect(p.ammo[W.Carbine]).toBe(0);
    expect(p.duplexT).toBe(0);
  });

  it.each([true, false])('interrupts the pair on a switch or EMP (EMP %s)', (emp) => {
    const { p, shots, step } = setup();
    step({ fire: true });
    step(emp ? { alt: true } : { weapon: W.Pistol });
    for (let i = 0; i < 6; i++) step();
    expect(shots).toEqual([1]);
    expect(p.duplexT).toBe(0);
    expect(p.ammo[W.Carbine]).toBe(99 - (emp ? CARBINE.emp.cost : 0));
  });

  it('preserves single taps on standard Support and in the range', () => {
    for (const { step, shots } of [setup(0), setup(1, false)]) {
      step({ fire: true });
      for (let i = 0; i < 16; i++) step();
      expect(shots).toEqual([1]);
    }
  });
});
