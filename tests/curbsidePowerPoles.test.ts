import { readFileSync } from 'node:fs';
import { Scene } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { collideCurbsideStatic, createPhysicsCar } from '../examples/curbside-city/curbsidePhysics';
import { bakeMapField } from '../examples/curbside-city/island/islandGround';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { planMapPowerLines } from '../examples/curbside-city/island/powerLines';
import { CollisionWorld } from '../src/physics/collision';
import { PropInstancer } from '../src/world/propInstancer';

describe('Curbside wired poles', () => {
  it('keeps a sports car and a pedestrian out of every Low Key power pole', () => {
    const map = JSON.parse(readFileSync('examples/public/assets/curbside/maps/lowkey.json', 'utf8'));
    const graph = graphFromMap(map);
    const { poles } = planMapPowerLines(map, graph, bakeMapField(map, graph));
    const world = new CollisionWorld(24);
    const props = new PropInstancer(new Scene(), poles, world);
    try {
      expect(poles).toHaveLength(85);
      for (const p of poles) {
        expect(world.resolveCircle(p.x + 0.1, p.z, 0.35).hit).toBe(true);
        const car = createPhysicsCar('sports', p.x, p.z - 3.5, 0);
        car.vz = 28;
        const before = car.z;
        car.z += 2.5;
        expect(collideCurbsideStatic(car, world, p.x, before)).toBeGreaterThan(0);
        expect(car.z).toBeLessThanOrEqual(p.z - car.body!.reach);
      }
      expect(props.totalPlaced).toBe(poles.length);
    } finally {
      props.dispose();
    }
  });

  it('respects model scale without blocking the full overhead crossarm', () => {
    const world = new CollisionWorld(24);
    const posts = [{ kind: 'power_pole_transformer', x: 0, z: 0, scale: 2 }];
    const props = new PropInstancer(new Scene(), posts, world, undefined, { modelPaints: true });
    try {
      expect(world.resolveCircle(0.7, 0, 0.3).hit).toBe(true);
      expect(world.resolveCircle(1, 0, 0.3).hit).toBe(false);
    } finally {
      props.dispose();
    }
  });
});
