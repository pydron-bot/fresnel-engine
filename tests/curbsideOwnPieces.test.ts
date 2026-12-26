/** Street furniture that breaks into its own pieces (`examples/curbside-city/ownPieces.ts`), from the models the game ships. */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { BREAKS, LIMITS, StreetPieces } from '../examples/curbside-city/ownPieces';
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
      expect(pieces).toBeLessThanOrEqual(LIMITS.phone.pieces * (i + 1));
      expect(triangles).toBeLessThanOrEqual(LIMITS.phone.triangles * (i + 1));
      expect(pieces).toBeGreaterThanOrEqual(3 * Math.min(2, i + 1));
      own.pieces.update(1 / 60, { x: p.x, y: 0, z: p.z });
    }
    // The first is further than a phone draws it.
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

  it('a row of them leaves no gaps, and what is far away takes no room', async () => {
    const props = await street(), own = new StreetPieces(new THREE.Scene(), 'phone', () => 0), lounger = kinds.indexOf('beach_lounger'), p = list[lounger], car = { x: p.x - 1, z: p.z - 1, vx: 0, vz: 15 };
    allAtOnce(own.prepare(props));
    expect(own.pieces.stats.objects).toBe(0);
    const hit = (viewer = p) => own.hit(props, lounger, p.kind, car, viewer), wait = (s: number) => { for (let t = 0; t < s * 60; t++) own.pieces.update(1 / 60, { x: p.x, y: 0, z: p.z }); };
    // Somebody else, beyond where pieces are drawn: it flies off whole.
    expect(hit({ ...p, x: p.x + LIMITS.phone.far })).toBe(false);
    for (let i = 0; i < LIMITS.phone.objects; i++) {
      expect(hit()).toBe(true);
      wait(0.1);
    }
    // All places taken, and the oldest broke a moment ago: this one goes whole, and no heap vanishes.
    expect(hit()).toBe(false);
    expect(own.pieces.stats.objects).toBe(LIMITS.phone.objects);
    wait(1.5);
    expect(hit()).toBe(true);
    expect(own.pieces.stats.objects).toBe(LIMITS.phone.objects);
  });

  it('pieces fly no higher than the whole does, and soon lie still', async () => {
    const props = await street(), own = new StreetPieces(new THREE.Scene(), 'high', () => 0);
    allAtOnce(own.prepare(props));
    for (const [i, p] of list.entries()) {
      own.hit(props, i, p.kind, { x: p.x, z: p.z - 1, vx: 0, vz: 28 }, p);
      let high = 0;
      for (let t = 0; t < 300; t++) {
        own.pieces.update(1 / 60);
        const s = (own.pieces as unknown as { slots: ({ bodies: { bodies: { position: THREE.Vector3 }[] } } | null)[] }).slots;
        for (const x of s) for (const b of x?.bodies.bodies ?? []) high = Math.max(high, b.position.y);
      }
      expect(high, p.kind).toBeLessThan(4);
      expect(own.pieces.stats, p.kind).toMatchObject({ objects: 1, awake: 0 });
      own.pieces.clear();
    }
  });

  it('tells the pieces where the player is', async () => {
    const hit = vi.fn(() => true), viewer = { x: 4, z: 2 };
    const real = new CurbsideStreetDamage({ scene: new THREE.Scene(), city: { breachBuildings: [], breachAwnings: [], props: {} }, collision: new CollisionWorld(), particles: {}, debris: {}, decals: {}, tier: () => 'phone', time: () => 0, cars: () => [], playerCar: () => null, onCrash: () => {}, fracture: { knock() {} }, own: () => ({ hit }), viewer: () => viewer } as never), car = { x: 0, z: 0, vx: 0, vz: 12 };
    Object.assign(real, { knockFx: { hit() {} } });
    (real as unknown as { onKnock(k: object, car: object): void }).onKnock({ id: 0, kind: kinds[0], x: 0, z: 5, radius: 1 }, car);
    expect(hit).toHaveBeenCalledWith(expect.anything(), 0, kinds[0], car, viewer);
  });
});
