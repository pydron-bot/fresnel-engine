/**
 * People in Curbside near the camera and the police (`examples/curbside-city/people/near.ts`, `crew.ts`): nobody changes
 * when they come near or go away, feet hold, there are never more bodies than the tier allows, and officers get out of
 * their cars and hold somebody without jumping or standing in one another.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CharacterBatch, type CharacterModel } from '../src/kits/characters/index';
import { buildTaggedArchetypeGeometry } from '../src/assets/vehicleGlb';
import { Crew, type Held } from '../examples/curbside-city/people/crew';
import { boardClips } from '../examples/curbside-city/people/doors';
import { NEAR_PEOPLE, NearPeople } from '../examples/curbside-city/people/near';
import { bodySkeleton } from '../examples/curbside-city/people/skeleton';
import { Somebody } from '../examples/curbside-city/people/somebody';
import { WaysOut } from '../examples/curbside-city/people/wayOut';
import { LeafWatch } from './helpers/carDoorLeaf';

const DT = 1 / 60;
const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'upperArmL', 'lowerArmL', 'handL', 'upperArmR', 'lowerArmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
const asset = async (name: string): Promise<{ scene: THREE.Object3D; animations: THREE.AnimationClip[] }> => {
  const file = readFileSync(resolve(__dirname, `../examples/public/assets/curbside/${name}.glb`));
  return new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '');
};
let batch: CharacterBatch, cops: CharacterBatch, police: THREE.BufferGeometry;

beforeAll(async () => {
  vi.stubGlobal('ProgressEvent', class { constructor(readonly type: string) {} });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  let seed = 7;
  const rng = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const walker = await asset('ped_slim'), officer = await asset('cop');
  batch = new CharacterBatch('', 'ped_slim', 64, 192, true);
  batch.rng = rng;
  batch.useModel(walker.scene, walker.animations);
  cops = new CharacterBatch('', 'cop', 16, 192, true);
  cops.rng = rng;
  cops.moreClips = (_, rig) => boardClips(bodySkeleton(rig));
  cops.useModel(officer.scene, officer.animations);
  for (const root of (await asset('vehicles')).scene.children) if (root.name === 'police') police = buildTaggedArchetypeGeometry(root)!;
});

const M = new THREE.Matrix4();
/** Every bone in the world: its place and its turn. */
function bones(m: CharacterModel): { p: THREE.Vector3; q: THREE.Quaternion }[] {
  return BONES.map((n) => {
    expect(m.boneMatrix(n, M), n).toBe(true);
    const p = new THREE.Vector3(), q = new THREE.Quaternion();
    M.decompose(p, q, new THREE.Vector3());
    return { p, q };
  });
}

/** One person whom a script moves, drawn as the game draws them. */
class Street {
  readonly near: NearPeople;
  readonly who: Somebody;
  far = 5;
  down = false;
  constructor(readonly model = batch.create({}), underfoot: (x: number, z: number) => number = () => 0, tier: 'phone' | 'ultra' = 'phone') {
    this.near = new NearPeople(tier, underfoot);
    this.who = new Somebody(0, model);
  }
  frame(x: number, z: number, yaw: number, dt = DT): void {
    const { who, near, model } = this;
    near.begin();
    who.at(x, z, yaw, dt);
    near.see(who, this.far, true, dt);
    near.end(dt);
    model.root.position.set(who.x, who.y, who.z);
    model.root.rotation.set(0, who.yaw, 0);
    model.update(dt, who.pace, this.down, Infinity, true);
  }
}

describe('somebody who comes near', () => {
  it('is posed as from afar at that moment, and again when they go', () => {
    // Two of the same body and the same step: one stays with the clips.
    const a = new Street(), b = new Street();
    for (const m of [a.model, b.model]) Object.assign(m as object, { gait: 0.3, idleTime: 2, idleStyle: 0 });
    b.far = 1000;
    let z = 0, widest = 0;
    // A knee of a nearly straight leg swings out by 0.7 cm for a degree; everything else counts as it is.
    const apart = (): number => {
      const p = bones(a.model), q = bones(b.model);
      return Math.max(...p.map((v, i) => v.p.distanceTo(q[i].p) / (BONES[i].startsWith('shin') ? 4 : 1)));
    };
    for (let i = 0; i < 40; i++) {
      a.frame(0, (z += 1.4 * DT), 0);
      b.frame(0, z, 0);
      if (!a.who.near) expect(apart()).toBeLessThan(1e-9);
      else widest = Math.max(widest, i < 32 ? apart() : 0);
    }
    expect(a.who.near).not.toBeNull();
    // The frame they are taken over in, and the next: nothing to see.
    expect(widest).toBeLessThan(0.002);
    for (let i = 0; i < 60; i++) {
      a.frame(0, (z += 1.4 * DT), 0);
      b.frame(0, z, 0);
    }
    a.far = 20;
    let before = 0, had = true;
    for (let i = 0; i < 60; i++) {
      const last = apart();
      a.frame(0, (z += 1.4 * DT), 0);
      b.frame(0, z, 0);
      if (had && !a.who.near) before = last;
      had = a.who.near !== null;
    }
    expect(had).toBe(false);
    expect(apart()).toBeLessThan(1e-9);
    // What was left of it in the last frame before.
    expect(before).toBeLessThan(0.004);
  });

  it('keeps a foot that stands where it stands, from a walk to a stop, a turn and a push', () => {
    const s = new Street(), feet = ['footL', 'footR'].map((n) => BONES.indexOf(n));
    let x = 0, z = 0, yaw = 0, slid = 0, frames = 0, last = null as ReturnType<typeof bones> | null, widest = 0;
    for (let i = 0; i < 900; i++) {
      const t = i / 60, v = t < 4 ? 1.4 : t < 4.4 ? (1.4 * (4.4 - t)) / 0.4 : 0;
      if (i === 400) yaw = 2.4;
      // Somebody pushes past them, half a metre in a third of a second.
      const side = t > 10 && t < 10.33 ? 1.5 : 0;
      z += v * DT;
      x += side * DT;
      s.frame(x, z, yaw);
      const now = bones(s.model);
      if (last && i > 80) {
        for (const f of feet) {
          const low = now[f].p.y < 0.1 && last[f].p.y < 0.1, d = Math.hypot(now[f].p.x - last[f].p.x, now[f].p.z - last[f].p.z);
          if (low && now[f].p.distanceTo(last[f].p) < 0.012) slid += d;
        }
        frames++;
        now.forEach((b, k) => { widest = Math.max(widest, b.q.angleTo(last![k].q)); });
      }
      last = now;
    }
    // Over fourteen seconds both feet together creep less than this, m.
    expect(slid / (frames / 60)).toBeLessThan(0.12);
    expect(widest * (180 / Math.PI)).toBeLessThan(25);
    const eyes = bones(s.model)[4].q, ahead = new THREE.Vector3(0, 0, 1).applyQuaternion(eyes);
    expect(Math.abs(Math.atan2(ahead.x, ahead.z) - 2.4)).toBeLessThan(0.35);
  });

  it('breaks into a run without sinking into the ground', () => {
    for (const turn of [0, 1.6, 2.6]) {
      const a = new Street(), b = new Street();
      for (const m of [a.model, b.model]) Object.assign(m as object, { gait: 0.3, idleTime: 2, idleStyle: 0 });
      b.far = 1000;
      let x = 0, z = 0, yaw = 0, v = 1.4, foot = 1, dips = 0;
      for (let i = 0; i < 220; i++) {
        if (i === 80) yaw = turn;
        if (i > 80) v = Math.min(5.2, v + 20 * DT);
        x += Math.sin(yaw) * v * DT;
        z += Math.cos(yaw) * v * DT;
        a.frame(x, z, yaw);
        b.frame(x, z, yaw);
        const near = bones(a.model), clips = bones(b.model);
        foot = Math.min(foot, near[BONES.indexOf('footL')].p.y, near[BONES.indexOf('footR')].p.y);
        dips = Math.max(dips, clips[BONES.indexOf('head')].p.y - near[BONES.indexOf('head')].p.y);
      }
      // An ankle is 8 cm over its sole; the hips give way for the foot that pushes off, once.
      expect(foot).toBeGreaterThan(0.065);
      expect(dips).toBeLessThan(0.14);
    }
  });

  it('looks where they turn before the body is there', () => {
    const s = new Street();
    for (let i = 0; i < 90; i++) s.frame(0, 0, 0);
    const way = (i: number): number => { const v = new THREE.Vector3(0, 0, 1).applyQuaternion(bones(s.model)[i].q); return Math.atan2(v.x, v.z); };
    const head0 = way(4), hips0 = way(0);
    for (let i = 0; i < 11; i++) s.frame(0, 0, 1.8);
    expect(way(4) - head0).toBeGreaterThan(way(0) - hips0 + 0.35);
    for (let i = 0; i < 40; i++) s.frame(0, 0, 1.8);
    expect(s.who.yaw).toBeCloseTo(1.8, 1);
  });

  it('is never one too many, over 10,000 frames with 72 people walking in and out', () => {
    const near = new NearPeople('phone', () => 0), { most, from, to } = NEAR_PEOPLE.phone;
    const all = Array.from({ length: 72 }, (_, i) => new Somebody(i, batch.create({})));
    for (let i = 0; i < 20; i++) near.stock(all);
    expect(near.made).toBe(most);
    let changes = 0, held = 0;
    const had = all.map(() => false), since = all.map(() => 0);
    for (let f = 0; f < 10_000; f++) {
      near.begin(f % 3000 < 2900);
      for (const [i, who] of all.entries()) {
        const a = i * 2.4 + f * 0.0011 * (1 + (i % 5)), r = 13 + 9 * Math.sin(f * 0.004 * (1 + (i % 7)) + i);
        who.at(Math.sin(a) * r, Math.cos(a) * r, a, DT);
        near.see(who, r, (i + Math.floor(f / 700)) % 9 !== 0, DT);
      }
      near.end(DT);
      let n = 0;
      for (const [i, who] of all.entries()) {
        const has = who.near !== null;
        if (has) n++;
        if (has !== had[i]) {
          changes++;
          since[i] = f;
          if (has) expect(Math.hypot(who.x, who.z)).toBeLessThan(from);
        }
        if (has && who.near!.leaving < 0) expect(Math.hypot(who.x, who.z)).toBeLessThanOrEqual(to);
        had[i] = has;
        if (has || i % 8 === 0) {
          who.model.root.position.set(who.x, who.y, who.z);
          who.model.update(DT, who.pace, false, Infinity, true);
        }
      }
      expect(n).toBeLessThanOrEqual(most);
      expect(n).toBe(near.count);
      held += n;
    }
    expect(changes).toBeGreaterThan(200);
    expect(held / 10_000).toBeGreaterThan(most * 0.7);
    // The bodies made at the start are all there ever were.
    expect(near.made).toBe(most);
    for (const w of all) w.model.dispose();
  });
});

describe('who has a body of their own', () => {
  it('nobody after a change of tier, and then as many as that one has', () => {
    const near = new NearPeople('phone', () => 0), all = Array.from({ length: 10 }, (_, i) => new Somebody(i, batch.create({})));
    const frames = (n: number): void => {
      for (let f = 0; f < n; f++) {
        near.begin();
        for (const [i, w] of all.entries()) {
          w.at(i, 5, 0, DT);
          near.see(w, 4 + i * 0.5, true, DT);
        }
        near.end(DT);
        for (const w of all) w.model.update(DT, 0, false, Infinity, true);
      }
    };
    frames(60);
    expect(near.count).toBe(NEAR_PEOPLE.phone.most);
    near.setTier('medium');
    expect(near.count).toBe(0);
    for (const w of all) expect(w.model.poser).toBeNull();
    frames(60);
    expect(near.count).toBe(NEAR_PEOPLE.medium.most);
    near.setTier('phone');
    frames(60);
    expect(near.count).toBe(NEAR_PEOPLE.phone.most);
    for (const w of all) w.model.dispose();
  });

  it('nobody who is out of sight, or whom a ragdoll has', () => {
    for (const why of ['sight', 'ragdoll']) {
      const s = new Street();
      for (let i = 0; i < 40; i++) s.frame(0, 0, 0);
      expect(s.who.near).not.toBeNull();
      if (why === 'ragdoll') s.model.followRig(s.model.cloneRig()!);
      s.near.begin();
      s.who.at(0, 0, 0, DT);
      s.near.see(s.who, 5, why !== 'sight', DT);
      s.near.end(DT);
      expect(s.who.near, why).toBeNull();
      expect(s.model.poser, why).toBeNull();
    }
  });

  it('turns their head to a siren, one in three, and not for one behind them or far away', () => {
    const near = new NearPeople('phone', () => 0), looks = [0, 1, 2].map((id) => { const w = new Somebody(id, batch.create({})); w.at(0, 0, 0, DT); return w; });
    near.siren = { x: 8, y: 1.2, z: 8 };
    expect(looks.map((w) => near.heard(w) !== null)).toEqual([true, false, false]);
    near.siren = { x: 1, y: 1.2, z: -15 };
    expect(near.heard(looks[0])).toBeNull();
    near.siren = { x: 30, y: 1.2, z: 8 };
    expect(near.heard(looks[0])).toBeNull();
    near.siren = null;
    expect(near.heard(looks[0])).toBeNull();
    // And it is seen: the head goes round, the hips stay.
    const s = new Street();
    for (let i = 0; i < 40; i++) s.frame(0, 0, 0);
    const way = (i: number): number => { const v = new THREE.Vector3(0, 0, 1).applyQuaternion(bones(s.model)[i].q); return Math.atan2(v.x, v.z); };
    const head = way(4), hips = way(0);
    s.near.siren = { x: 8, y: 1.2, z: 8 };
    for (let i = 0; i < 60; i++) s.frame(0, 0, 0);
    expect(way(4) - head).toBeGreaterThan(0.3);
    expect(Math.abs(way(0) - hips)).toBeLessThan(0.2);
  });

  it('leans and steps after when they are pushed or struck, and is back where they stood', () => {
    for (const how of ['push', 'stagger']) {
      const s = new Street();
      for (let i = 0; i < 60; i++) s.frame(0, 0, 0);
      const was = bones(s.model), spine = (b: typeof was): number => Math.atan2(b[2].p.x - b[0].p.x, b[2].p.y - b[0].p.y);
      let lean = 0, step = 0;
      for (let i = 0; i < 100; i++) {
        if (how === 'push' && i === 0) s.who.near!.push(1, 0, 4);
        if (how === 'stagger') s.who.near!.staggered(i < 20, 4, 0);
        s.frame(0, 0, 0);
        const now = bones(s.model);
        lean = Math.max(lean, spine(now) - spine(was));
        for (const f of ['footL', 'footR']) step = Math.max(step, now[BONES.indexOf(f)].p.distanceTo(was[BONES.indexOf(f)].p));
      }
      expect(lean, how).toBeGreaterThan(0.2);
      expect(step, how).toBeGreaterThan(0.1);
      expect(bones(s.model)[0].p.distanceTo(was[0].p), how).toBeLessThan(0.05);
    }
  });

  it('is drawn between two steps of the game', () => {
    const w = new Somebody(0, batch.create({})), at = { x: 0, z: 0 };
    w.at(2, 4, 0, DT);
    w.step(2, 4);
    w.between(3, 4.5, 0.25, at);
    expect(at).toEqual({ x: 2.25, z: 4.125 });
    w.between(3, 4.5, 1, at);
    expect(at).toEqual({ x: 3, z: 4.5 });
    // Put somewhere else, they are there at once; so is whoever was not to be seen.
    w.between(30, 4, 0.25, at);
    expect(at.x).toBe(30);
    w.hide();
    w.between(3, 4.5, 0.25, at);
    expect(at).toEqual({ x: 3, z: 4.5 });
  });
});

describe('the police', () => {
  const street = (free: (x: number, z: number) => boolean = () => true, open = 4) => {
    const near = new NearPeople('phone', () => 0), ways = new WaysOut(open, () => 0, free), crew = new Crew(Array.from({ length: 5 }, () => cops.create({})), ways);
    for (const _ of ways.ready(police, 1)) { /* every door */ }
    const root = new THREE.Group(), mesh = new THREE.Mesh(police, new THREE.MeshBasicNodeMaterial());
    root.add(mesh);
    root.position.set(4, 0, 2);
    root.rotation.y = 0.7;
    const scene = new THREE.Scene();
    scene.add(root);
    const him: Held = {
      x: 0, z: 12, yaw: 0.4, kneels: true,
      left: { shoulder: new THREE.Vector3(), arm: new THREE.Vector3() }, right: { shoulder: new THREE.Vector3(), arm: new THREE.Vector3() },
    };
    for (const s of [1, -1]) {
      const side = s > 0 ? him.left : him.right, c = Math.cos(him.yaw) * s, n = -Math.sin(him.yaw) * s;
      // As the player's are in the game, on his knees with his hands behind his head.
      side.shoulder.set(him.x + c * 0.2, 1.16, him.z + n * 0.2);
      side.arm.set(him.x + c * 0.27, 1.0, him.z + n * 0.27);
    }
    return { near, crew, ways, root, mesh, him };
  };
  const frame = (s: ReturnType<typeof street>, sim: { x: number; z: number; yaw: number }[], held: Held | null, free: (x: number, z: number) => boolean = () => true): void => {
    const { near, crew, ways } = s;
    ways.swing(DT);
    crew.hold(held, free);
    near.begin();
    crew.officers.forEach((o, i) => {
      crew.draw(o, sim[i].x, sim[i].z, sim[i].yaw, 1, DT);
      near.see(o, 6 + i, true, DT);
    });
    near.end(DT);
    crew.officers.forEach((o) => {
      crew.hands(o, held);
      if (o.afoot) o.y += (0 - o.y) * (1 - Math.exp(-14 * DT));
      o.model.root.position.set(o.x, o.y, o.z);
      o.model.root.rotation.set(0, o.yaw, 0);
      o.model.update(DT, o.pace, false, Infinity, true);
      o.step(sim[i(o)].x, sim[i(o)].z);
    });
    function i(o: { id: number }): number { return o.id; }
  };

  it('get out by the doors of their car, and catch up with where the game has them', () => {
    const s = street(), { crew, ways, root, mesh } = s, sim = crew.officers.map((_, i) => ({ x: 30 + i * 2, z: 30, yaw: 0 }));
    for (const [i, side] of [[0, -1], [1, 1]] as const) {
      const at = root.localToWorld(new THREE.Vector3(side * 1.55, 0, 0));
      sim[i] = { x: at.x, z: at.z, yaw: 0 };
      ways.getsOut(crew.officers[i], { root, mesh }, at.x, at.z);
      expect(crew.officers[i].way, `door ${side}`).not.toBeNull();
    }
    const doors = [0, 1].map((i) => crew.officers[i].way!.door);
    // Off after somebody, each past their own door: ahead of the car and a little away from it.
    const way = [-1, 1].map((side) => new THREE.Vector3(side * 0.64, 0, 0.77).transformDirection(root.matrixWorld)), leaf = new LeafWatch();
    let furthest = 0, fastest = 0, slowest = Infinity, open = 0, last = null as { x: number; z: number }[] | null, there = 0;
    for (let f = 0; f < 150; f++) {
      for (const i of [0, 1]) {
        sim[i].x += way[i].x * 5 * DT;
        sim[i].z += way[i].z * 5 * DT;
      }
      frame(s, sim, null);
      for (const i of [0, 1]) for (const [k, b] of bones(crew.officers[i].model).entries()) leaf.see(doors[i], root, `${i} ${BONES[k]}`, b.p, `at ${(f * DT).toFixed(2)} s`);
      const now = [0, 1].map((i) => ({ x: crew.officers[i].x, z: crew.officers[i].z }));
      const gaps = now.map((p, i) => Math.hypot(p.x - sim[i].x, p.z - sim[i].z));
      furthest = Math.max(furthest, ...gaps);
      if (last) fastest = Math.max(fastest, ...now.map((p, i) => Math.hypot(p.x - last![i].x, p.z - last![i].z) / DT));
      // Once they run they run: no hop back into their place at the end.
      if (last && f > 45) slowest = Math.min(slowest, ...now.map((p, i) => Math.hypot(p.x - last![i].x, p.z - last![i].z) / DT));
      open = Math.max(open, ...doors.map((d) => d.angle));
      if (!there && Math.max(...gaps) < 0.1) there = f * DT;
      last = now;
    }
    expect(open).toBeGreaterThan(0.9);
    // Never through the door they opened, not with an arm either.
    expect(leaf.near, leaf.where).toBeGreaterThan(0.08);
    // From the seat: the game has them beside the car already, and running.
    expect(furthest).toBeLessThan(3.2);
    expect(fastest).toBeLessThan(9);
    expect(slowest).toBeGreaterThan(3.5);
    expect(there).toBeGreaterThan(0);
    expect(there).toBeLessThan(1.6);
    // Shut again, and nothing left on the car.
    for (const d of doors) expect(d.mesh.visible).toBe(false);
    expect(root.children[0].children.length + root.children.length).toBe(1);
  });

  it('go round the open door to a place just ahead of it, not through it', () => {
    for (const side of [1, -1]) {
      const s = street(), { crew, ways, root, mesh } = s, sim = crew.officers.map((_, i) => ({ x: 30 + i * 2, z: 30, yaw: 0 })), [o] = crew.officers, leaf = new LeafWatch();
      root.updateMatrixWorld(true);
      const at = root.localToWorld(new THREE.Vector3(side * 1.4, 0, 1.1));
      sim[0] = { x: at.x, z: at.z, yaw: 0 };
      ways.getsOut(o, { root, mesh }, at.x, at.z);
      const { door } = o.way!;
      for (let f = 0; f < 120; f++) {
        frame(s, sim, null);
        for (const [k, b] of bones(o.model).entries()) leaf.see(door, root, BONES[k], b.p, `at ${(f * DT).toFixed(2)} s`);
      }
      expect(leaf.near, `${side}: ${leaf.where}`).toBeGreaterThan(0.1);
      expect(Math.hypot(o.x - at.x, o.z - at.z)).toBeLessThan(0.05);
    }
  });

  it('stand apart from walls, and only on the side of him where there is room', () => {
    const s = street(), { crew, him } = s, free = (x: number, z: number): boolean => x < him.x + 0.35 && z > him.z - 3.2;
    const sim = [[-1.5, 11.4], [-1.2, 10.6], [-1.4, 12.9], [0.3, 11.1], [-3, 14]].map(([x, z]) => ({ x, z, yaw: Math.atan2(him.x - x, him.z - z) }));
    for (let f = 0; f < 40; f++) frame(s, sim, null, free);
    for (let f = 0; f < 200; f++) frame(s, sim, him, free);
    const parts = crew.officers.map((o) => o.part);
    expect(parts).not.toContain('left');
    expect(parts.filter((p) => p === 'right')).toHaveLength(1);
    for (const o of crew.officers) expect(free(o.x, o.z), `${o.part} at ${o.x.toFixed(2)}, ${o.z.toFixed(2)}`).toBe(true);
  });

  it('have no more doors open than there may be, and none where there is no room', () => {
    const s = street(undefined, 1), { crew, ways, root, mesh } = s, at = (side: number): THREE.Vector3 => root.localToWorld(new THREE.Vector3(side * 1.55, 0, 0));
    root.updateMatrixWorld(true);
    expect(ways.getsOut(crew.officers[0], { root, mesh }, at(1).x, at(1).z)).toBe(true);
    expect(ways.getsOut(crew.officers[1], { root, mesh }, at(-1).x, at(-1).z)).toBe(false);
    expect(ways.opened).toBe(1);
    expect(crew.officers[1].way).toBeNull();
    ways.setOpen(2);
    expect(ways.getsOut(crew.officers[1], { root, mesh }, at(-1).x, at(-1).z)).toBe(true);
    for (let i = 0; i < 12; i++) ways.swing(DT);
    expect(root.children.filter((o) => o.name === 'car-door' && o.visible)).toHaveLength(2);
    // A smaller tier: one is gone at once, and whoever used it is out.
    ways.setOpen(1);
    expect(ways.opened).toBe(1);
    expect(root.children.filter((o) => o.name === 'car-door')).toHaveLength(1);
    expect(crew.officers.filter((o) => o.way)).toHaveLength(1);
    const walls = street(() => false);
    walls.root.updateMatrixWorld(true);
    expect(walls.ways.getsOut(walls.crew.officers[0], walls, at(1).x, at(1).z)).toBe(false);
  });

  it('come after without their car when it is gone', () => {
    const s = street(), { crew, ways, root, mesh } = s, sim = crew.officers.map((_, i) => ({ x: 30 + i * 2, z: 30, yaw: 0 })), [o] = crew.officers;
    root.updateMatrixWorld(true);
    const at = root.localToWorld(new THREE.Vector3(1.55, 0, 0));
    sim[0] = { x: at.x, z: at.z, yaw: 0 };
    ways.getsOut(o, { root, mesh }, at.x, at.z);
    const { door } = o.way!;
    for (let f = 0; f < 15; f++) frame(s, sim, null);
    expect(door.mesh.visible).toBe(true);
    root.removeFromParent();
    frame(s, sim, null);
    expect(o.way).toBeNull();
    expect(door.angle).toBe(0);
    expect(door.mesh.parent).toBeNull();
    expect(ways.opened).toBe(0);
    let fast = 0;
    for (let f = 0; f < 90; f++) {
      const { x, z } = o;
      frame(s, sim, null);
      fast = Math.max(fast, Math.hypot(o.x - x, o.z - z) / DT);
    }
    expect(Math.hypot(o.x - at.x, o.z - at.z)).toBeLessThan(0.05);
    expect(fast).toBeLessThan(9);
  });

  it('throw a driver out: by the door, and with a stumble', () => {
    // How far sideways from the car they lean once they are out.
    const leans = (thrown: boolean): number[] => {
      const s = street(), { crew, ways, root, mesh } = s, sim = crew.officers.map((_, i) => ({ x: 30 + i * 2, z: 30, yaw: 0 })), [o] = crew.officers, way = new THREE.Vector3(-1, 0, 0);
      root.updateMatrixWorld(true);
      way.transformDirection(root.matrixWorld);
      const at = root.localToWorld(new THREE.Vector3(-1.65, 0, 0));
      sim[0] = { x: at.x, z: at.z, yaw: 0 };
      ways.getsOut(o, { root, mesh }, at.x, at.z, thrown);
      const lean: number[] = [];
      for (let f = 0; f < 90; f++) {
        frame(s, sim, null);
        if (o.way || !o.near) continue;
        const { tipAhead, tipLeft } = o.near.character, sn = Math.sin(o.yaw), cs = Math.cos(o.yaw);
        lean.push((tipAhead * sn + tipLeft * cs) * way.x + (tipAhead * cs - tipLeft * sn) * way.z);
      }
      return lean;
    };
    const walks = leans(false);
    expect(Math.max(...leans(true).map((v, i) => v - walks[i]))).toBeGreaterThan(0.2);
    const s = street(), { crew, ways, root, mesh } = s, sim = crew.officers.map((_, i) => ({ x: 30 + i * 2, z: 30, yaw: 0 })), [o] = crew.officers;
    root.updateMatrixWorld(true);
    const at = root.localToWorld(new THREE.Vector3(-1.65, 0, 0));
    sim[0] = { x: at.x, z: at.z, yaw: 0 };
    expect(ways.getsOut(o, { root, mesh }, at.x, at.z, true)).toBe(true);
    frame(s, sim, null);
    // In the seat at first, on the side they come out by.
    const seat = root.worldToLocal(new THREE.Vector3(o.x, 0, o.z));
    expect(seat.x).toBeLessThan(-0.2);
    expect(seat.x).toBeGreaterThan(-0.7);
    let open = 0;
    const { door } = o.way!;
    for (let f = 0; f < 90; f++) {
      frame(s, sim, null);
      open = Math.max(open, door.angle);
    }
    expect(open).toBeGreaterThan(1);
    expect(Math.hypot(o.x - at.x, o.z - at.z)).toBeLessThan(0.05);
    expect(door.mesh.visible).toBe(false);
  });

  it('leave a door alone that somebody else opens for the same way out', () => {
    const s = street(undefined, 0), { crew, ways, root, mesh } = s, [o] = crew.officers;
    root.updateMatrixWorld(true);
    const at = root.localToWorld(new THREE.Vector3(1.65, 0, 0));
    // None may be open, but this one is another's.
    expect(ways.getsOut(o, { root, mesh }, at.x, at.z, true, 1)).toBe(true);
    expect(o.way!.shared).toBe(true);
    expect(ways.opened).toBe(0);
    const sim = crew.officers.map((_, i) => ({ x: 30 + i * 2, z: 30, yaw: 0 }));
    sim[0] = { x: at.x, z: at.z, yaw: 0 };
    for (let f = 0; f < 90; f++) {
      frame(s, sim, null);
      expect(root.children.some((c) => c.name === 'car-door')).toBe(false);
    }
    expect(o.way).toBeNull();
    expect(Math.hypot(o.x - at.x, o.z - at.z)).toBeLessThan(0.05);
  });

  it('hold nothing out while they are at an open door', () => {
    const s = street(), { crew, ways, root, mesh } = s, sim = crew.officers.map((_, i) => ({ x: 30 + i * 2, z: 30, yaw: 0 })), [o] = crew.officers;
    root.updateMatrixWorld(true);
    const at = root.localToWorld(new THREE.Vector3(1.55, 0, 0));
    sim[0] = { x: at.x, z: at.z, yaw: 0 };
    expect(ways.busy(o)).toBe(false);
    ways.getsOut(o, { root, mesh }, at.x, at.z);
    const { door } = o.way!;
    for (let f = 0; f < 90; f++) {
      frame(s, sim, null);
      const l = root.worldToLocal(new THREE.Vector3(o.x, 0, o.z)), p = door.place;
      if (p && door.angle > 0.1 && Math.hypot(l.x - p.out, l.z - p.front) < p.front - p.rear + 0.6) expect(ways.busy(o), `frame ${f}`).toBe(true);
    }
    expect(ways.busy(o)).toBe(false);
  });

  it('hold somebody: two beside him with their hands on him, the others apart from one another', () => {
    const s = street(), { crew, him } = s;
    const sim = [[-1.5, 11.4], [1.2, 10.6], [1.4, 10.9], [0.4, 9.8], [-3, 14]].map(([x, z]) => ({ x, z, yaw: Math.atan2(him.x - x, him.z - z) }));
    for (let f = 0; f < 40; f++) frame(s, sim, null);
    let last = crew.officers.map((o) => bones(o.model)), widest = 0;
    for (let f = 0; f < 200; f++) {
      frame(s, sim, him);
      const now = crew.officers.map((o) => bones(o.model));
      now.forEach((b, k) => b.forEach((v, j) => { widest = Math.max(widest, v.q.angleTo(last[k][j].q)); }));
      last = now;
    }
    expect(widest * (180 / Math.PI)).toBeLessThan(25);
    const parts = crew.officers.map((o) => o.part);
    expect(parts.filter((p) => p === 'left')).toHaveLength(1);
    expect(parts.filter((p) => p === 'right')).toHaveLength(1);
    expect(parts.filter((p) => p === 'ring')).toHaveLength(3);
    for (const [i, a] of crew.officers.entries()) {
      expect(Math.hypot(a.x - a.post.x, a.z - a.post.z)).toBeLessThan(0.05);
      if (a.part === 'ring') expect(Math.hypot(a.x - him.x, a.z - him.z)).toBeGreaterThan(1.2);
      for (const b of crew.officers.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.7);
      if (a.part === 'left' || a.part === 'right') {
        expect(a.near).not.toBeNull();
        // By their hands themselves: one on his shoulder, the other on his arm.
        const at = bones(a.model), hands = [at[BONES.indexOf('handL')].p, at[BONES.indexOf('handR')].p], { shoulder, arm } = him[a.part];
        const [on, by] = a.part === 'left' ? [hands[1], hands[0]] : hands;
        expect(on.distanceTo(shoulder), `${a.part}: the shoulder`).toBeLessThan(0.03);
        expect(by.distanceTo(arm), `${a.part}: the arm`).toBeLessThan(0.03);
      }
    }
    // Let go: they stand where the game has them again.
    for (let f = 0; f < 200; f++) frame(s, sim, null);
    crew.officers.forEach((o, i) => expect(Math.hypot(o.x - sim[i].x, o.z - sim[i].z)).toBeLessThan(0.05));
  });
});
