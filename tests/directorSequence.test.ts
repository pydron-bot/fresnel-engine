import { describe, expect, it } from 'vitest';
import * as T from 'three/webgpu';
import {
  sampleDirectorCamera,
  sampleDirectorActor,
  sampleSequence,
  validateSequence,
  type DirectorSequence,
} from '../src/experimental/directorSequence';
import { DirectorStage } from '../examples/studio/director/stage';

describe('Director timeline', () => {
  it('preserves authored world coordinates and clip times', () => {
    const s = sampleSequence(43, -87);
    const copy = JSON.parse(JSON.stringify(s));
    validateSequence(copy);
    expect(copy).toEqual(s);
    expect(sampleDirectorCamera(s, 3).targetZ).toBe(-87);
    expect(sampleDirectorActor(s.actors[0], 4).x).toBeCloseTo(41.2);
  });
  it('holds on a cut until the exact boundary and clamps before and after the keys', () => {
    const s = sampleSequence(0, 0);
    const camera = (t: number) => sampleDirectorCamera(s, t);
    expect(camera(-1)).toEqual(camera(0));
    expect(camera(2.999)).toEqual(camera(2.8));
    expect(camera(3)).toMatchObject({ fov: 46, x: -1.7 });
    expect(camera(6)).toEqual(camera(60));
    expect(() => camera(Infinity)).toThrow();
  });
  it('smooths every camera channel and honors a linear transition', () => {
    const s = sampleSequence(0, 0);
    const camera = (t: number) => sampleDirectorCamera(s, t);
    expect(camera(0.7).x).toBeCloseTo(-8 + 3 * 0.15625);
    expect(camera(0.7).fov).toBeCloseTo(48 + 2 * 0.15625);
    s.camera[0].ease = 'linear';
    expect(camera(0.7).x).toBeCloseTo(-8 + 3 * 0.25);
    expect(camera(0.7).targetZ).toBeCloseTo(-2 + 0.25);
  });
  it('turns through the short arc, rolls in reverse and skips teleports', () => {
    const car = sampleSequence(0, 0).actors[1];
    car.keys[0].yaw = 170;
    car.keys[1].yaw = -170;
    expect(sampleDirectorActor(car, 1.4)).toMatchObject({ yaw: 180, travel: -5 });
    expect(sampleDirectorActor(car, 6).travel).toBe(-10);
    car.keys[0].ease = 'cut';
    expect(sampleDirectorActor(car, 2.7).z).toBe(-11);
    expect(sampleDirectorActor(car, 2.8)).toMatchObject({ z: -1, travel: 0 });
  });
  it('paces walking by distance then starts a new gesture clock', () => {
    const a = sampleSequence(0, 0).actors[0];
    a.keys[1].time = 4;
    expect(sampleDirectorActor(a, 2).phase).toBeCloseTo(1.5);
    expect(sampleDirectorActor(a, 4.25)).toMatchObject({ action: 'Hail', phase: 0.25 });
    expect(sampleDirectorActor(a, 4.9)).toMatchObject({ action: 'Idle', phase: 0 });
  });
  it('crossfades gestures from deterministic poses except at a cut', () => {
    const a = sampleSequence(0, 0).actors[0];
    const blend = sampleDirectorActor(a, 3.1);
    expect(blend.outgoing?.action).toBe('Walk');
    expect(blend.outgoing?.weight).toBeCloseTo(0.5);
    expect(blend.outgoing?.phase).toBeCloseTo(3);
    expect(sampleDirectorActor(a, 3.2).outgoing).toBeUndefined();
    a.keys[0].ease = 'cut';
    expect(sampleDirectorActor(a, 3.1).outgoing).toBeUndefined();
  });
  it.each([
    (s: DirectorSequence) => (s.duration = 0),
    (s: DirectorSequence) => (s.camera = []),
    (s: DirectorSequence) => (s.camera[0].time = 9),
    (s: DirectorSequence) => (s.camera[0].x = NaN),
    (s: DirectorSequence) => (s.camera[1].targetX = Infinity),
    (s: DirectorSequence) => (s.camera[0].fov = 0),
    (s: DirectorSequence) => (s.actors[0].keys = []),
    (s: DirectorSequence) => (s.actors[0].keys[0].yaw = 361),
    (s: DirectorSequence) => (s.actors[0].keys[1].time = 0),
    (s: DirectorSequence) => (s.actors[0].keys[0].action = 'Drive'),
    (s: DirectorSequence) => (s.actors[1].keys[1].action = 'Idle'),
    (s: DirectorSequence) => (s.actors[1].color = '#abc'),
    (s: DirectorSequence) => (s.actors[1].costume = 'Courier'),
    (s: DirectorSequence) => (s.actors = Array(13).fill(s.actors[0])),
  ])('rejects malformed takes %#', (mutate) => {
    const s = sampleSequence(0, 0);
    mutate(s);
    expect(() => validateSequence(s)).toThrow();
  });
});

describe('Director staging', () => {
  it('grounds the cast, plays real poses and wheel rotation, and releases only its own objects', () => {
    const scene = new T.Scene();
    const gameObject = new T.Group();
    scene.add(gameObject);
    const camera = new T.PerspectiveCamera();
    const stage = new DirectorStage(scene, camera);
    const seq = sampleSequence(0, 0);
    const show = (seconds: number) => stage.show(seq, seconds, () => 3);
    show(0);
    const courier = scene.getObjectByName('Courier')!;
    const arm = courier.getObjectByName('upperArmR')!;
    const tire = scene.getObjectByName('Getaway')!.children[1];
    const start = arm.quaternion.clone();
    expect(courier.position.y).toBe(3);
    expect(camera.position.y).toBe(8);
    expect(camera.fov).toBe(48);
    show(3.1);
    const mid = arm.quaternion.clone();
    show(3.5);
    expect(arm.quaternion.angleTo(start)).toBeGreaterThan(1);
    expect(tire.rotation.x).toBeCloseTo(10 / 0.35);
    show(3.1);
    expect(arm.quaternion.angleTo(mid)).toBeCloseTo(0);
    show(0);
    expect(arm.quaternion.angleTo(start)).toBeCloseTo(0);
    expect(tire.rotation.x).toBe(0);
    seq.actors.pop();
    show(2);
    expect(scene.getObjectByName('Getaway')).toBeUndefined();
    expect(scene.getObjectByName('Courier')).toBe(courier);
    stage.dispose();
    stage.dispose();
    expect(scene.children).toEqual([gameObject]);
  });
});
