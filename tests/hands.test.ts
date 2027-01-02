/** Taking, putting, carrying and giving (`src/kits/characters/hands.ts`), on the people of Curbside with their own walk. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { AnimationMixer, Group, Object3D, Quaternion, Scene, Vector3, type AnimationClip } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { Hands, Wardrobe, type HandEvent, type HandsOptions, type HoldFit } from '../src/kits/characters/index';

const DT = 1 / 60;
let models: Record<string, { scene: Group; animations: AnimationClip[] }>;
beforeAll(async () => {
  const read = async (name: string) => {
    const file = readFileSync(resolve(__dirname, `../examples/public/assets/curbside/${name}.glb`));
    return new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '');
  };
  models = Object.fromEntries(await Promise.all(['player', 'player_f', 'ped_stocky'].map(async (n) => [n, await read(n)] as const)));
});

const at = (o: Object3D): Vector3 => (o.updateWorldMatrix(true, false), o.getWorldPosition(new Vector3()));
const upright = (o: Object3D): number => new Vector3(0, 1, 0).applyQuaternion(o.getWorldQuaternion(new Quaternion())).y;

class Town {
  readonly scene = new Scene();
  readonly table = new Object3D();
  readonly people: { hands: Hands; mixer: AnimationMixer; model: Object3D; speed: number }[] = [];
  readonly told: HandEvent[] = [];
  constructor() { this.scene.add(this.table); }
  person(name = 'player', x = 0, z = 0, yaw = 0, clip = 'Idle', options: HandsOptions = {}) {
    const model = clone(models[name].scene), mixer = new AnimationMixer(model);
    model.position.set(x, 0, z);
    model.rotation.y = yaw;
    this.scene.add(model);
    mixer.clipAction(models[name].animations.find((c) => c.name === clip)!).play();
    const p = { hands: new Hands(model, { ground: this.scene, on: (e) => this.told.push(e), ...options }), mixer, model, speed: clip === 'Walk' ? 1.4 : 0 };
    this.people.push(p);
    return p;
  }
  thing(x: number, y: number, z: number, fit: HoldFit = {}): Object3D {
    const o = new Object3D();
    o.position.set(x, y, z);
    o.userData.fit = fit;
    this.table.add(o);
    return o;
  }
  /** A frame; `each` is asked after it. */
  run(seconds: number, each?: () => void) {
    for (let t = 0; t < seconds; t += DT) {
      for (const p of this.people) {
        p.model.position.x += Math.sin(p.model.rotation.y) * p.speed * DT;
        p.model.position.z += Math.cos(p.model.rotation.y) * p.speed * DT;
        p.mixer.update(DT);
      }
      for (const p of this.people) p.hands.update(DT);
      this.scene.updateMatrixWorld(true);
      each?.();
    }
  }
  get what() { return this.told.map((e) => e.what); }
}

const CRATE: HoldFit = { both: { L: [0.2, 0, 0], R: [-0.2, 0, 0] } };

describe('hands', () => {
  it.each([['player', 0.95], ['player_f', 0.75], ['ped_stocky', 1.15], ['player', 0.12]] as const)('%s takes a mug %f m up, keeps it level on the walk, and sets it down where it is told', (name, high) => {
    const town = new Town(), { hands, model } = town.person(name), mug = town.thing(-0.15, high, 0.4, { level: true, thick: 0.02 });
    const stood = at(mug);
    expect(hands.take(mug)).toBe(true);
    let last = at(mug), jump = 0, off = NaN;
    town.run(3, () => {
      const now = at(mug);
      jump = Math.max(jump, now.distanceTo(last));
      last = now;
      if (town.what.length && Number.isNaN(off)) { off = hands.offBy; expect(now.distanceTo(stood)).toBeLessThan(0.006); }
    });
    expect(town.what).toEqual(['took']);
    expect([hands.held('R'), mug.parent!.name, hands.busy]).toEqual([mug, 'gripR', false]);
    expect(off).toBeLessThan(6);
    // No leap, not even as it changes hands: at most 2.7 m/s.
    expect(jump).toBeLessThan(0.045);
    expect(upright(mug)).toBeGreaterThan(0.999);
    const chest = at(model.getObjectByName('chest')!);
    expect(Math.abs(at(mug).y - chest.y)).toBeLessThan(0.35);
    expect(at(mug).z).toBeGreaterThan(0.15);
    const place = new Vector3(0.05, Math.max(0.3, high), 0.45);
    expect(hands.put({ on: town.table, at: place })).toBe(true);
    town.run(3);
    expect(town.what).toEqual(['took', 'put']);
    expect(mug.parent).toBe(town.table);
    expect(at(mug).distanceTo(place)).toBeLessThan(0.006);
    expect(upright(mug)).toBeGreaterThan(0.999);
    expect([hands.held('R'), hands.busy]).toEqual([undefined, false]);
  });

  it('leaves the legs to the walk, and the whole body once there is nothing to hold', () => {
    const town = new Town(), { model, hands } = town.person('player', 0, 0, 0, 'Walk'), twin = town.person('player', 5, 0, 0, 'Walk');
    const mug = town.thing(-0.15, 1, 0.45, { level: true });
    // (On a trolley that goes along.)
    const go = (each = () => {}) => () => { town.table.position.z = model.position.z; each(); };
    town.run(0.3, go());
    expect(hands.take(mug)).toBe(true);
    let legs = 0;
    const same = (names: string[]) => Math.max(...names.map((n) => model.getObjectByName(n)!.quaternion.angleTo(twin.model.getObjectByName(n)!.quaternion)));
    town.run(1.6, go(() => { legs = Math.max(legs, same(['thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'])); }));
    expect(town.what).toEqual(['took']);
    expect(legs).toBeLessThan(0.001);
    expect(same(['upperArmL', 'lowerArmL'])).toBeLessThan(0.001);
    expect(same(['upperArmR', 'lowerArmR'])).toBeGreaterThan(0.3);
    hands.drop();
    expect(town.told.at(-1)!.speed!.z).toBeGreaterThan(0.8);
    town.run(1);
    expect(same(['upperArmR', 'lowerArmR', 'handR', 'chest'])).toBeLessThan(0.001);
  });

  it.each([0, Math.PI])('carries a crate in two hands from the ground, whichever side it is taken from (%f)', (yaw) => {
    const town = new Town(), p = town.person('ped_stocky'), crate = town.thing(0, 0.2, 0.42, CRATE);
    crate.rotation.y = yaw;
    expect(p.hands.take(crate)).toBe(true);
    let worst = 0;
    const gap = () => Math.max(...(['L', 'R'] as const).map((s) => at(p.model.getObjectByName('grip' + s)!).distanceTo(crate.localToWorld(new Vector3().fromArray(CRATE.both![yaw ? (s === 'L' ? 'R' : 'L') : s] as unknown as number[])))));
    town.run(3, () => { if (town.what.length) worst = Math.max(worst, gap()); });
    expect(town.what).toEqual(['took']);
    expect(p.hands.held('L')).toBe(crate);
    expect(p.hands.held('R')).toBe(crate);
    expect(worst).toBeLessThan(0.006);
    expect(at(crate).y).toBeGreaterThan(0.8);
    p.speed = 1.4;
    town.run(1, () => { worst = Math.max(worst, gap()); });
    p.speed = 0;
    expect(worst).toBeLessThan(0.006);
    const to = at(p.model).add(new Vector3(0, 0.5, 0.42));
    expect(p.hands.put({ on: town.table, at: to })).toBe(true);
    town.run(3);
    expect(at(crate).distanceTo(to)).toBeLessThan(0.006);
    expect([p.hands.held('L'), p.hands.held('R'), p.hands.busy]).toEqual([undefined, undefined, false]);
  });

  it.each([['a mug', { level: true, second: [0, 0, 0.08] }], ['a lantern', { hangs: true }], ['a crate', CRATE]] as [string, HoldFit][])('hands %s on in one step: always with exactly one of them', (_n, fit) => {
    const town = new Town(), one = town.person('player'), two = town.person('player_f', 0, 0.95, Math.PI), thing = town.thing(-0.1, 1, 0.4, fit);
    expect(one.hands.take(thing)).toBe(true);
    town.run(2.5);
    expect(one.hands.give(two.hands)).toBe(true);
    let last = at(thing), jump = 0;
    town.run(2.5, () => {
      const has = town.people.filter((p) => p.hands.held('L') === thing || p.hands.held('R') === thing);
      expect(has).toHaveLength(1);
      expect(Wardrobe.of(thing)).toBe(has[0].hands.wardrobe);
      jump = Math.max(jump, at(thing).distanceTo(last));
      last = at(thing);
    });
    expect(town.what).toEqual(['took', 'gave', 'received']);
    expect(two.hands.held('R')).toBe(thing);
    expect([one.hands.busy, two.hands.busy]).toEqual([false, false]);
    expect(jump).toBeLessThan(0.045);
    if (fit.hangs || fit.level) expect(upright(thing)).toBeGreaterThan(0.99);
  });

  it('never loses it: whoever falls, leaves or is taken away at any moment of it', () => {
    for (const fit of [{ level: true }, CRATE] as HoldFit[]) for (const end of ['one falls', 'two falls', 'one goes', 'two goes', 'two is gone from the scene', 'two walks off', 'the thing is taken away'] as const) for (let after = 0.05; after < 1.4; after += 0.13) {
      const town = new Town(), one = town.person('player'), two = town.person('player_f', 0, 0.95, Math.PI), thing = town.thing(0, 1, 0.4, fit);
      one.hands.take(thing);
      town.run(2);
      expect(one.hands.give(two.hands)).toBe(true);
      town.run(after);
      if (end === 'one falls') one.hands.fallen = true;
      if (end === 'two falls') two.hands.fallen = true;
      if (end === 'one goes') { one.hands.dispose(); one.model.removeFromParent(); }
      if (end === 'two goes') { two.hands.dispose(); two.model.removeFromParent(); }
      if (end === 'two is gone from the scene') two.model.removeFromParent();
      if (end === 'two walks off') two.model.position.z += 4;
      if (end === 'the thing is taken away') { Wardrobe.of(thing)?.takeOff(thing); }
      town.run(3);
      const has = town.people.filter((p) => p.hands.held('R') === thing);
      const where = `${end} after ${after.toFixed(2)} s`;
      expect(has.length, where).toBeLessThan(2);
      if (end !== 'the thing is taken away' && !(end === 'two is gone from the scene' && has[0] === two)) {
        let top: Object3D = thing;
        while (top.parent) top = top.parent;
        expect(top, where).toBe(town.scene);
      }
      if (!has.length && end !== 'the thing is taken away') expect(thing.parent, where).toBe(town.scene);
      expect(Wardrobe.of(thing), where).toBe(has[0]?.hands.wardrobe);
      for (const p of town.people) if (p !== has[0]) expect(p.hands.held('L') ?? p.hands.held('R'), where).toBeUndefined();
      if (!end.endsWith('goes')) for (const p of town.people) if (p.model.parent) expect(p.hands.busy, where).toBe(false);
      // And it can be taken again.
      if (!has.length && end !== 'the thing is taken away') {
        const three = town.person('ped_stocky', 8, 0), to = new Vector3(8, 1, 0.4);
        thing.position.copy(to);
        thing.quaternion.identity();
        expect(three.hands.take(thing), where).toBe(true);
      }
    }
  }, 30_000);

  it('is for one at a time, and for free hands that reach', () => {
    const town = new Town(), one = town.person(), two = town.person('player_f', 0, 0.9, Math.PI), mug = town.thing(0, 1, 0.45, { level: true }), far = town.thing(0, 1, 3), crate = town.thing(0, 1, 0.4, CRATE);
    expect(one.hands.take(far)).toBe(false);
    expect(one.hands.put({ on: town.table, at: new Vector3() })).toBe(false);
    expect(one.hands.give(two.hands)).toBe(false);
    expect(one.hands.take(mug)).toBe(true);
    expect(two.hands.take(mug)).toBe(false);
    expect(one.hands.take(crate)).toBe(false);
    town.run(2);
    expect(two.hands.take(mug)).toBe(false);
    expect(one.hands.take(crate)).toBe(false);
    expect(one.hands.put({ on: town.table, at: new Vector3(0, 1, 2) })).toBe(false);
    const spoon = town.thing(0, 1, 0.45);
    expect(one.hands.take(spoon)).toBe(true);
    town.run(2);
    expect([one.hands.held('R'), one.hands.held('L')]).toEqual([mug, spoon]);
    expect(two.hands.take(crate)).toBe(true);
    town.run(2);
    expect(one.hands.give(two.hands)).toBe(false);
    expect(town.what).toEqual(['took', 'took', 'took']);
  });

  it('says where to stand for what is too far away', () => {
    const town = new Town(), p = town.person(), mug = town.thing(2, 0.95, 3, { level: true });
    expect(p.hands.take(mug)).toBe(false);
    const { x, z, yaw } = p.hands.standFor(mug);
    p.model.position.set(x, 0, z);
    p.model.rotation.y = yaw;
    expect(p.hands.take(mug)).toBe(true);
    town.run(2);
    expect(town.what).toEqual(['took']);
  });

  it('goes by a motion made for it: the thing is taken at its moment', () => {
    const town = new Town(), asked: string[] = [], p = town.person('player', 0, 0, 0, 'Idle', { motions: (move, _t, side) => (asked.push(`${move} ${side}`), { contact: 1, seconds: 1.5 }) });
    p.hands.take(town.thing(-0.1, 1, 0.4));
    town.run(0.9);
    expect(town.what).toEqual([]);
    town.run(0.15);
    expect([town.what, asked]).toEqual([['took'], ['take R']]);
  });
});
