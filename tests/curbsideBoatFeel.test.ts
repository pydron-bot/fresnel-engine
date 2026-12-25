/** Curbside's rescue boat against Rescue Seven herself: the same hull, helm, wind and water, and the view behind them. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BoatChase } from '../examples/curbside-city/boatChase';
import { boatModel, rescueSeven } from '../examples/curbside-city/boatModels';
import { BoatFleet } from '../examples/curbside-city/boats';
import { Rig } from '../external/storm-rescue/src/camera';
import { Handling } from '../external/storm-rescue/src/handling';
import { WIND } from '../external/storm-rescue/src/wind';

const DT = 1 / 60;
/** Both in open water, `sea` 0 … 1, doing the same. */
function pair(sea: number) {
  let t = 0;
  const heightAt = (x: number, z: number): number => sea * 1.1 * Math.sin(z * 0.16 + x * 0.05 - t * 1.3), blow = 3 + sea * 12;
  const hers = new Handling({ heightAt });
  hers.place({ x: 3000, z: 3000 }, 0.4);
  const fleet = new BoatFleet({ sea: { level: 0, heightAt, depthAt: () => 9, shelterAt: () => 1, foam: null } as never, solidAt: () => false, wind: { x: WIND.x * blow, z: WIND.z * blow } });
  const ours = fleet.add('rescue', 3000, 3000, 0.4);
  ours.manned = true;
  const step = (throttle: number, steer: number, boost: boolean): void => {
    t += DT;
    hers.step(DT, { throttle, steer, boost }, sea, { slam: () => {}, hit: () => {} }, false);
    ours.input = { throttle, steer, boost };
    fleet.update(DT);
  };
  return { hers, ours, fleet, step, heightAt };
}
/** A minute at the helm: away, a sprint that gives out, hard turns, letting go. */
const helm = (t: number): [number, number, boolean] => (t < 8 ? [1, 0, false] : t < 22 ? [1, 0.2 * Math.sin(t), true] : t < 30 ? [1, t < 26 ? 1 : -1, false] : t < 38 ? [0, 0, false] : [0.7, Math.sin(t * 0.8), t > 50]);

describe('Rescue Seven in Curbside', () => {
  it.each([0, 0.5, 0.9])('handles as she does, in a sea of %s', (sea) => {
    const { hers, ours, step } = pair(sea);
    let far = 0, slow = 0;
    for (let i = 0; i < 3600; i++) {
      step(...helm(i * DT));
      far = Math.max(far, hers.hull.position.distanceTo(ours.hull.position));
      slow = Math.max(slow, Math.abs(hers.sprint - ours.sprint));
      expect(Math.abs(hers.hull.roll - ours.hull.roll)).toBeLessThan(0.02);
    }
    expect(slow).toBeLessThan(0.01);
    expect(far).toBeLessThan(sea > 0.6 ? 3 : 1);
  });

  it('is seen as she is: the view lags, rises and opens the same', () => {
    const { ours, fleet, step, heightAt } = pair(0.5), h = ours.hull, camera = new THREE.PerspectiveCamera(56, 1.78, 0.5, 4000);
    const rig = new Rig(), view = new BoatChase(camera, heightAt, () => -9), world = { sea: { heightAt }, terrain: { heightAt: () => -9 } };
    rig.set('chase');
    for (let i = 0; i < 2400; i++) {
      step(...helm(i * DT));
      h.interpolate(fleet.alpha);
      const target = i > 1500 ? { x: h.position.x + 9, z: h.position.z + 14 } : null;
      rig.update(DT, 1.78, { hull: h } as never, world as never, target);
      view.update(DT, h, target);
      if (i < 30) continue;
      expect(camera.position.distanceTo(rig.camera.position)).toBeLessThan(0.02);
      expect(camera.quaternion.angleTo(rig.camera.quaternion)).toBeLessThan(0.01);
      expect(Math.abs(camera.fov - rig.camera.fov)).toBeLessThan(0.3);
    }
  });

  it('sees a smaller boat from nearer, and never from under the water', () => {
    const at = (kind: 'jetski' | 'rescue'): number => {
      const fleet = new BoatFleet({ sea: { level: 0, heightAt: (x: number) => 1.5 * Math.sin(x * 0.2), depthAt: () => 9, shelterAt: () => 1, foam: null } as never, solidAt: () => false }), b = fleet.add(kind, 10, 0, 1.2);
      const camera = new THREE.PerspectiveCamera(56, 1.78), view = new BoatChase(camera, (x) => 1.5 * Math.sin(x * 0.2), () => 0);
      b.input = { throttle: 1, steer: 0.3 };
      for (let i = 0; i < 600; i++) {
        fleet.update(DT);
        b.hull.interpolate(fleet.alpha);
        view.update(DT, b.hull, null);
        expect(camera.position.y - 1.5 * Math.sin(camera.position.x * 0.2)).toBeGreaterThan(0.3);
      }
      return camera.position.distanceTo(b.hull.position);
    };
    expect(at('jetski')).toBeLessThan(at('rescue') * 0.8);
  });
});

describe('her model', () => {
  it('is Storm Rescue’s own file: copy it again after building that one', () => {
    expect(readFileSync('examples/public/assets/curbside/rescue_seven.glb').equals(readFileSync('external/storm-rescue/public/models/boat.glb'))).toBe(true);
  });
  it('comes as one geometry the boats’ shared material can draw, in the colours she was painted', async () => {
    const data = readFileSync('examples/public/assets/curbside/rescue_seven.glb');
    const { scene } = await new GLTFLoader().parseAsync(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer, '');
    const g = rescueSeven(scene), far = boatModel('rescue').geometry;
    expect(Object.keys(g.attributes).sort()).toEqual(Object.keys(far.attributes).sort());
    for (const k of Object.keys(g.attributes)) expect(g.getAttribute(k).itemSize).toBe(far.getAttribute(k).itemSize);
    const n = g.getAttribute('position').count;
    expect(n / 3).toBeLessThan(5300);
    const finish = g.getAttribute('finish');
    let glows = 0;
    for (let i = 0; i < n; i++) {
      expect(finish.getX(i)).toBeGreaterThan(0);
      expect(finish.getX(i)).toBeLessThanOrEqual(1);
      glows += finish.getY(i);
    }
    expect(glows).toBeGreaterThan(20);
    expect(glows).toBeLessThan(n * 0.1);
    g.computeBoundingBox();
    expect(g.boundingBox!.max.z - g.boundingBox!.min.z).toBeCloseTo(10, 0);
  });
});
