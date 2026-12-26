/** Street furniture that breaks into its own pieces (`examples/curbside-city/ownPieces.ts`), from the models the game ships. */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { BREAKS, StreetPieces } from '../examples/curbside-city/ownPieces';
import { CurbsideStreetDamage, KNOCKABLE } from '../examples/curbside-city/streetDamage';
import { allAtOnce } from '../src/core/steps';
import { CollisionWorld } from '../src/physics/collision';
import { PropInstancer } from '../src/world/propInstancer';

const kinds = Object.keys(BREAKS), list = kinds.map((kind, i) => ({ kind, x: i * 20, z: 5, heading: i * 0.8 }));
async function street() {
  const bytes = readFileSync(new URL('../examples/public/assets/curbside/props.glb', import.meta.url)), loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const { scene: models } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const parse = vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockResolvedValue({ scene: models } as never);
  const props = new PropInstancer(new THREE.Scene(), list as never, new CollisionWorld());
  await props.upgradeFromGlb('props.glb');
  parse.mockRestore();
  return props;
}

describe('Curbside furniture in pieces', () => {
  it('is what a car can knock over', () => {
    for (const kind of kinds) expect(KNOCKABLE).toHaveProperty(kind);
  });

  it('breaks where it stands, once broken while loading', async () => {
    const props = await street(), scene = new THREE.Scene(), own = new StreetPieces(scene, 'phone', () => 0);
    expect(own.hit(props, 0, kinds[0], { x: 0, z: 0, vx: 0, vz: 10 })).toBe(false);
    allAtOnce(own.prepare(props));
    for (const [i, p] of list.entries()) {
      expect(props.isGlbProp(i), p.kind).toBe(true);
      expect(own.hit(props, i, p.kind, { x: p.x - 1, z: p.z - 1, vx: 3, vz: 12 }), p.kind).toBe(true);
      const { pieces, triangles } = own.pieces.stats;
      expect(pieces).toBeLessThanOrEqual(10 * (i + 1));
      expect(triangles).toBeLessThanOrEqual(1300 * (i + 1));
      expect(pieces).toBeGreaterThanOrEqual(5 * Math.min(2, i + 1));
      own.pieces.update(1 / 60, { x: p.x, y: 0, z: p.z });
    }
    // The first is further than a phone draws it, and there is room for two.
    expect(own.pieces.stats.objects).toBe(2);
    expect(own.hit(props, 0, 'hydrant', { x: 0, z: 0, vx: 0, vz: 10 })).toBe(false);
    own.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('flies in pieces instead of whole, and everything else as before', async () => {
    const props = await street(), own = new StreetPieces(new THREE.Scene(), 'high', () => 0), knock = vi.fn();
    allAtOnce(own.prepare(props));
    const fly = vi.fn();
    const real = new CurbsideStreetDamage({ scene: new THREE.Scene(), city: { breachBuildings: [], breachAwnings: [], props }, collision: new CollisionWorld(), particles: {}, debris: {}, decals: {}, tier: () => 'phone', time: () => 0, cars: () => [], playerCar: () => null, onCrash: () => {}, fracture: { knock }, own: () => own } as never);
    Object.assign(real, { knockFx: { hit: fly } });
    const onKnock = (real as unknown as { onKnock(k: object, car: object): void }).onKnock, car = { x: 0, z: 0, vx: 0, vz: 12 };
    onKnock({ id: 0, kind: kinds[0], x: 0, z: 5, radius: 1 }, car);
    expect(knock).not.toHaveBeenCalled();
    expect(fly).toHaveBeenLastCalledWith(0, kinds[0], 0, 5, 0, 12, false);
    onKnock({ id: 7, kind: 'hydrant', x: 3, z: 5, radius: 1 }, car);
    expect(knock).toHaveBeenCalledOnce();
    expect(fly).toHaveBeenLastCalledWith(7, 'hydrant', 3, 5, 0, 12, true);
  });
});
