/** Curbside's lights on the lens (`lampFlares.ts`): which of them glare, and from where. */
import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { DEFAULT_CAR_DIMS } from '../src/kits/vehicles/index';
import { hasPower, LAMP_ARM, lampHeads, setPowerCut } from '../src/kits/urban/index';
import { PoleFx } from '../src/vfx/poleFx';
import { CurbsideFx } from '../examples/curbside-city/curbsideFx';
import { sunGlare, type CarLampsLit } from '../examples/curbside-city/lampFlares';

const eye = new THREE.Vector3(0, 1.4, 0);
const cam = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 400);
cam.position.copy(eye);
cam.lookAt(0, 1.2, 40);
cam.updateMatrixWorld();

/** A car `z` m ahead, facing the camera. */
const car = (z: number, over: Partial<CarLampsLit> = {}): CarLampsLit => ({ key: {}, dims: DEFAULT_CAR_DIMS, x: 0, y: 0, z, sin: 0, cos: -1, on: 1, mask: 3, ...over });

function shown(offer: (f: CurbsideFx['flares']) => void, { seen = 1, rain = 0, view = cam } = {}): { x: number; y: number; r: number }[] {
  const { flares } = new CurbsideFx('phone');
  flares.begin(view.position, 1, seen, rain, false);
  offer(flares);
  flares.lens.update(1 / 60, view);
  return Array.from({ length: flares.lens.drawn }, (_, i) => flares.lens.quadAt(i)).filter((q) => q.shape === 0);
}

afterEach(() => setPowerCut(0, 0, 0));

describe('headlights', () => {
  it('near: two; far off: one, and no brighter for it', () => {
    const near = shown((f) => f.car(car(14)));
    expect(near.length).toBe(2);
    expect(near[0].x).toBeCloseTo(-near[1].x, 5);
    expect(shown((f) => f.car(car(52))).length).toBe(1);
    // Coming nearer, all of a car's light together never drops.
    let last = 0;
    for (let z = 80; z > 12; z -= 1) {
      const all = shown((f) => f.car(car(z))).reduce((sum, q) => sum + q.r, 0);
      expect(all).toBeGreaterThan(last * 0.985);
      last = all;
    }
  });

  it('the two of one car look alike from the next lane, near as well', () => {
    for (const z of [9, 12, 20]) {
      const [a, b] = shown((f) => f.car(car(z, { x: 3.5 })));
      expect(Math.min(a.r, b.r) / Math.max(a.r, b.r)).toBeGreaterThan(0.9);
    }
    // Nearer it shines past the camera: neither has any.
    expect(shown((f) => f.car(car(5, { x: 3.5 })))).toEqual([]);
  });

  it('where bloom spreads their light, the glare adds little; in rain each of two is weaker', () => {
    const one = (tier: 'phone' | 'high', rain: number) => {
      const { flares } = new CurbsideFx(tier);
      flares.begin(eye, 1, 1, rain, false);
      flares.car(car(12));
      flares.lens.update(1 / 60, cam);
      return flares.lens.quadAt(0).r;
    };
    expect(one('high', 0)).toBeLessThan(one('phone', 0) * 0.5);
    expect(one('high', 1)).toBeLessThan(one('high', 0));
  });

  it('a smashed one, one switched off and one that points away have none', () => {
    const [left] = shown((f) => f.car(car(14, { mask: 1 })));
    const [right] = shown((f) => f.car(car(14, { mask: 2 })));
    expect(Math.sign(left.x)).toBe(-Math.sign(right.x));
    expect(shown((f) => f.car(car(14, { mask: 1 }))).length).toBe(1);
    expect(shown((f) => f.car(car(14, { mask: 0 })))).toEqual([]);
    expect(shown((f) => f.car(car(14, { on: 0 })))).toEqual([]);
    expect(shown((f) => f.car(car(14, { cos: 1 })))).toEqual([]);
  });

  it('nothing from the top-down camera, and nothing from high over the street', () => {
    expect(shown((f) => f.car(car(14)), { seen: 0 })).toEqual([]);
    const high = cam.clone();
    high.position.set(0, 26, 12);
    high.lookAt(0, 0, 14);
    high.updateMatrixWorld();
    expect(shown((f) => { f.car(car(14)); f.sun([0, 0.6, 0.8], new THREE.Color(1, 1, 1), 0, 0); }, { view: high })).toEqual([]);
  });

  it('are where the car is drawn on hills', () => {
    const { flares } = new CurbsideFx('high');
    flares.land = () => 3;
    flares.begin(eye, 1, 1, 0, false);
    flares.car(car(30));
    flares.lens.update(1 / 60, cam);
    expect(flares.lens.quadAt(0).y).toBeGreaterThan(shown((f) => f.car(car(30)))[0].y + 0.1);
  });
});

describe('the rest', () => {
  it('street lamps glare in the rain only, at night, and never without power', () => {
    const lamps = [1, 20, -3, 26], street = (night: number, rain: number) => shown((f) => f.street(lamps, () => 0, hasPower, night, rain), { rain });
    expect(street(1, 0.9).length).toBe(2);
    expect(Math.max(...street(1, 0.9).map((q) => q.r))).toBeLessThan(0.06);
    expect(street(1, 0)).toEqual([]);
    expect(street(0, 1)).toEqual([]);
    setPowerCut(0, 0, 500);
    expect(street(1, 1)).toEqual([]);
  });

  it('a street lamp a car has knocked over has none until it stands again', () => {
    const posts = [{ x: 1, z: 20, heading: 1.2 }, { x: -3, z: 26, heading: -0.4 }], heads = lampHeads(posts);
    const effects = { sparks: () => {}, dustRing: () => {} }, props = { knock: () => {}, restore: () => {} };
    const poles = new PoleFx(props as never, effects as never, undefined, () => {});
    const street = () => shown((f) => f.street(heads, () => 0, (x, z) => !poles.lampDown(x, z), 1, 1), { rain: 1 });
    expect(street().length).toBe(2);
    const item = { id: 7, kind: 'streetlamp', ...posts[0], rect: { minX: 0, minZ: 0, maxX: 0, maxZ: 0 } } as never;
    poles.topple(item, 1, 0);
    const [left] = street();
    expect(street().length).toBe(1);
    expect(Math.sign(left.x)).toBe(1); // (The one at x −3 is on the right of a camera that looks along +z.)
    // More lie than the shaders can put out: every one of them is dark all the same.
    for (let i = 0; i < 12; i++) poles.topple({ id: 100 + i, kind: 'streetlamp', x: 100 + i * 9, z: 0, heading: 0, rect: { minX: 0, minZ: 0, maxX: 0, maxZ: 0 } } as never, 1, 0);
    for (let i = 0; i < 12; i++) expect(poles.lampDown(100 + i * 9, LAMP_ARM)).toBe(true);
    poles.lift(item);
    expect(street().length).toBe(2);
  });

  it('the sun: gone in cloud, in rain and at night, when the moon has a faint one', () => {
    expect(sunGlare(0.5, 0, 0)).toBe(1);
    expect(sunGlare(0.5, 0, 0.4)).toBeLessThan(0.6);
    expect(sunGlare(0.5, 0, 0.8)).toBe(0);
    expect(sunGlare(-0.1, 0, 0)).toBe(0);
    const at = [0, 0.2, 0.98] as const, white = new THREE.Color(1, 1, 1);
    const [day] = shown((f) => f.sun(at, white, 0, 0)), [moon] = shown((f) => f.sun(at, white, 1, 0));
    expect(moon.r).toBeLessThan(day.r * 0.08);
    expect(shown((f) => f.sun(at, white, 0, 1))).toEqual([]);
  });

  it('a light bar glares on the side that is lit, and a searchlight only where it points', () => {
    const bar = (time: number) => shown((f) => f.siren({}, DEFAULT_CAR_DIMS, 0, 0, 14, 0, 1, time, 1))[0];
    expect(Math.sign(bar(0.05).x)).toBe(-Math.sign(bar(0.25).x));
    const heli = { position: new THREE.Vector3(0, 20.6, 60) }, police = { active: true, leaving: false, spotX: 0, spotZ: 5 };
    expect(shown((f) => f.helicopter(heli, police, 1)).length).toBe(1);
    expect(shown((f) => f.helicopter(heli, { ...police, spotZ: 110 }, 1))).toEqual([]);
    // The police fly off, or it is the town's own helicopter (`events`): its searchlight is off.
    expect(shown((f) => f.helicopter(heli, { ...police, leaving: true }, 1))).toEqual([]);
    expect(shown((f) => f.helicopter(heli, { ...police, active: false }, 1))).toEqual([]);
    expect(shown((f) => f.boat({}, new THREE.Vector3(2, 3, 40), 1, Math.PI)).length).toBe(2);
    expect(shown((f) => f.boat({}, new THREE.Vector3(2, 3, 40), 0, Math.PI))).toEqual([]);
  });
});
