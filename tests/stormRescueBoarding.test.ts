/** Storm Rescue: people climb aboard and step ashore. Every hip, hand and foot is watched from frame to frame. */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildHumanoidRig, humanoidDims, HUMANOID_LIMB_NAMES, HumanoidFrame, HumanoidPuppet, HumanoidStance } from 'fresnel-engine/characters';
import { StormSea } from 'fresnel-engine/webgpu';
import { Boarding, type Passenger } from '../external/storm-rescue/src/boarding';
import { Crew, fendOff } from '../external/storm-rescue/src/crew';
import { DECK } from '../external/storm-rescue/src/deck';
import { Handling, type Helm } from '../external/storm-rescue/src/handling';
import * as L from '../external/storm-rescue/src/layout';
import { person, type PersonId } from '../external/storm-rescue/src/people';
import { Pilot } from '../external/storm-rescue/src/pilot';
import { Story, type Checkpoint, type Stage, type StoryEvent } from '../external/storm-rescue/src/story';
import { WIND_ANGLE } from '../external/storm-rescue/src/wind';

const STEP = 1 / 60;
const PARTS = ['hips', ...HUMANOID_LIMB_NAMES] as const;
type Part = (typeof PARTS)[number];

/** Somebody without a picture: the clips' part is played by a rig standing where they are. */
class Dummy {
  readonly puppet: HumanoidPuppet;
  readonly standing = buildHumanoidRig(humanoidDims()).root;
  readonly now = new HumanoidStance();
  readonly at = new Map<Part, THREE.Vector3>();
  /** The last step of each part over the ground, and against the boat. */
  readonly step = new Map<Part, [THREE.Vector3, THREE.Vector3]>();
  constructor(readonly id: PersonId) {
    this.puppet = new HumanoidPuppet(buildHumanoidRig(humanoidDims()).root, person(id).look.size ?? 1);
    this.standing.scale.setScalar(person(id).look.size ?? 1);
  }
  bone(name: string, out: THREE.Matrix4): void {
    out.copy(this.standing.getObjectByName(name)!.matrixWorld);
  }
  /** Where hips, grips and soles are as drawn, whoever poses them. */
  read(p: Passenger): HumanoidStance {
    this.standing.position.set(p.x, p.y, p.z);
    this.standing.rotation.set(0, p.yaw, 0);
    this.standing.updateMatrixWorld(true);
    const rig = p.posed ? this.puppet.rig : this.standing;
    rig.updateMatrixWorld(true);
    this.puppet.read((name, out) => void out.copy((rig.name === name ? rig : rig.getObjectByName(name)!).matrixWorld), this.now);
    return this.now;
  }
}

/** The worst of something for each person, body part and thing they were doing. */
class Worst {
  readonly of = new Map<string, { v: number; when: string }>();
  add(key: string, v: number, when: string): void {
    const was = this.of.get(key);
    if (!was || was.v < v) this.of.set(key, { v, when });
  }
  /** The worst few, worst first. */
  top(n = 1): string[] {
    return [...this.of].sort((a, b) => b[1].v - a[1].v).slice(0, n).map(([k, o]) => `${o.v.toFixed(3)} ${k} at ${o.when}`);
  }
  get max(): number {
    return Math.max(...[...this.of.values()].map((o) => o.v));
  }
}
interface Watch {
  /** How much further (or the other way) a part went in one frame than in the frame before, m. */
  jerk: Worst;
  /** How fast anything went against the boat (or the ground, off her), m/s. */
  fast: Worst;
  /** How far a firm hold was from what it holds, m. */
  slip: Worst;
  /** How far the body had to go to keep its holds, m. */
  gave: Worst;
  /** How far a foot was under the deck, m. */
  through: Worst;
  /** How far two people's middles came inside half a metre of each other, m. */
  close: Worst;
}
interface Options {
  /** 0 flat calm … 1 storm; undefined: as the story has it. */
  sea?: number;
  route: 'light' | 'lanterns';
  from?: Checkpoint;
  until?: Stage;
  /** Steps of the world to a picture: 1 is sixty a second. */
  every?: number;
  /** What the player does with the boat for a while after somebody is aboard, whoever is still climbing. */
  after?: Helm;
  frame?: (t: number, people: Map<PersonId, Dummy>, boarding: Boarding, story: Story) => void;
}

/** The night as the game plays it, with everybody's body in it. */
function night(o: Options) {
  const sea = new StormSea({ windAngle: WIND_ANGLE, depthAt: L.depthAt, shelterAt: L.shelterAt, coastSize: L.MAP_SIZE, coastResolution: 160 });
  const boat = new Handling(sea), pilot = new Pilot(), root = new THREE.Object3D(), wreck = new THREE.Object3D(), dinghy = new THREE.Object3D();
  wreck.rotation.order = 'YXZ';
  const people = new Map<PersonId, Dummy>(), sample = { height: 0, normal: new THREE.Vector3(), foam: 0 };
  let splashes = 0, drips = 0;
  const boarding = new Boarding({ surface: (x, z) => sea.sample(x, z, sample).height, footing: L.footing, splash: () => void splashes++, drip: () => void drips++ });
  const crew = new Crew(boarding, wreck.matrixWorld, (id) => boarding.person(id, () => {
    const d = new Dummy(id);
    people.set(id, d);
    return { puppet: d.puppet, bone: (name, out) => d.bone(name, out) };
  }));
  const events: (StoryEvent & { at: number })[] = [], every = o.every ?? 1;
  let t = 0, boardedAt = -9, landing = false, wreckGone = false;
  const story = new Story((e) => {
    events.push({ ...e, at: t });
    if (e.type === 'stage') {
      place();
      crew.arrange(story);
    } else if (e.type === 'boarded') {
      boarding.board(e.id);
      boardedAt = t;
    } else if (e.type === 'ashore') {
      boarding.leave(e.ids);
      landing = true;
    } else if (e.type === 'wreckSinks') wreckGone = true;
  });
  const afloat = { ...L.IDA_START };
  const place = (): void => {
    const surge = sea.sample(L.TRAWLER.x, L.TRAWLER.z + 8, sample).height;
    wreck.position.set(L.TRAWLER.x, 0.9 + surge * 0.16, L.TRAWLER.z);
    wreck.rotation.set(-0.13 + surge * 0.015, L.TRAWLER.yaw, 0.3 + surge * 0.03);
    wreck.updateMatrixWorld();
    const h = story?.stage === 'ida' ? story.holds[0] : null;
    if (!h) return;
    fendOff(afloat, { x: boat.hull.position.x, z: boat.hull.position.z, yaw: boat.hull.yaw }, STEP);
    const s = sea.sample(afloat.x, afloat.z, sample);
    dinghy.position.set(afloat.x, s.height - 0.12, afloat.z);
    dinghy.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7 + Math.sin(t * 0.2) * 0.2).premultiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), s.normal));
    dinghy.updateMatrixWorld();
    crew.dinghy.from(dinghy);
  };
  const watch: Watch = { jerk: new Worst(), fast: new Worst(), slip: new Worst(), gave: new Worst(), through: new Worst(), close: new Worst() };
  const seats: string[] = [], took = new Map<PersonId, number>(), off = new Map<PersonId, number>();
  const toBoat = new THREE.Matrix4(), carried = new THREE.Vector3(), now = new THREE.Vector3(), wasBoat = new THREE.Matrix4();
  const doing = new Map<PersonId, string>();

  const look = (): void => {
    toBoat.copy(root.matrixWorld).invert();
    for (const p of boarding.people.values()) {
      const d = people.get(p.id)!;
      if (p.doing === 'gone' || p.doing === 'off') {
        if (p.doing === 'off' && !off.has(p.id)) off.set(p.id, t);
        d.at.clear();
        d.step.clear();
        continue;
      }
      if (p.boarded && p.doing === 'seated' && !took.has(p.id)) took.set(p.id, t);
      const s = d.read(p), was0 = doing.get(p.id), what = `${p.id} ${was0 && was0 !== p.doing ? `${was0}>` : ''}${p.doing}`, when = `${t.toFixed(2)} (${p.t.toFixed(2)})`;
      doing.set(p.id, p.doing);
      if (p.posed) watch.gave.add(`${what} ${Math.floor(p.t * 4) / 4}`, d.puppet.gave, when);
      for (const part of PARTS) {
        now.copy(part === 'hips' ? s.hips : s[part].at);
        const was = d.at.get(part);
        if (was) {
          // What the boat did isn't theirs: how far they went against her.
          const on = p.carrierName === 'boat' ? 1 : 0;
          carried.copy(was).applyMatrix4(wasBoat).applyMatrix4(root.matrixWorld);
          const steps: [THREE.Vector3, THREE.Vector3] = [now.clone().sub(was), now.clone().sub(carried)], before = d.step.get(part);
          watch.fast.add(`${part} of ${what}`, steps[on].length() / (STEP * every), when);
          if (before) watch.jerk.add(`${part} of ${what}`, before[on].distanceTo(steps[on]), when);
          d.step.set(part, steps);
          was.copy(now);
        } else d.at.set(part, now.clone());
        if (!p.posed || part === 'hips') continue;
        const want = p.stance[part];
        if (want.hold >= 0.99 && !p.handover.busy) watch.slip.add(`${part} of ${what}`, want.at.distanceTo(now), when);
        if (part.startsWith('leg') && (p.doing === 'seated' || p.doing === 'move')) {
          const local = now.clone().applyMatrix4(toBoat);
          if (p.carrierName === 'boat' && Math.abs(local.x) < 1.05) watch.through.add(`${part} of ${what}`, DECK - local.y, when);
        }
      }
    }
    const bodies = [...boarding.people.values()].filter((p) => p.doing !== 'gone' && p.doing !== 'off');
    for (const a of bodies) for (const b of bodies) {
      if (a.id >= b.id) continue;
      const between = people.get(a.id)!.now.hips.distanceTo(people.get(b.id)!.now.hips), size = (a.size + b.size) / 2;
      watch.close.add(`${a.id} ${a.doing} and ${b.id} ${b.doing}`, 0.5 * size - between, `${t.toFixed(2)} (${a.t.toFixed(2)}, ${b.t.toFixed(2)})`);
    }
    wasBoat.copy(toBoat);
    const taken = [...boarding.people.values()].filter((p) => p.seat >= 0 && p.doing !== 'gone' && p.doing !== 'off').map((p) => p.seat);
    if (new Set(taken).size !== taken.length) seats.push(`${t.toFixed(1)}: ${taken}`);
  };

  boat.place(o.from ? L.DROP_OFF : L.START, 0.1);
  let state = o.sea ?? 0.16;
  sea.state = state;
  if (o.from) story.resume(o.from);
  else story.begin();
  let after = 0, step = 0;
  for (; t < 1500 && after < 26; t += STEP) {
    if (story.stage === 'end' || (o.until && story.stage === o.until)) after += STEP;
    state = o.sea ?? state + (story.mood.sea - state) * (1 - Math.exp(-STEP * 0.055));
    sea.state = state;
    sea.time = t;
    const p = boat.hull.position, at = { x: p.x, z: p.z, yaw: boat.hull.yaw, speed: boat.hull.speed };
    let helm: Helm = { throttle: 0, steer: 0, boost: false };
    if (story.stage === 'choice') {
      if (!o.until && events[events.length - 1]?.type === 'choice') story.choose(o.route);
    } else if (story.stage !== 'end') helm = pilot.steer(STEP, at, story.target(p) ?? story.holds[0] ?? null, story.rogueIn !== null);
    if (o.after && t - boardedAt < 9 && story.stage !== 'return' && story.stage !== 'end') helm = o.after;
    if (landing && !boarding.leaving) landing = false;
    if (landing) {
      helm = { throttle: 0, steer: 0, boost: false };
      if (boat.moor(STEP, boarding.berth(at))) boarding.berthed = true;
    } else {
      boat.castOff();
      boarding.castOff();
      const most = t - boardedAt < 8 ? boarding.throttle(story.rogueIn !== null) : 1;
      if (most < 1) helm = { ...helm, throttle: Math.min(most, helm.throttle), boost: false };
    }
    boat.step(STEP, helm, state, { slam: () => {}, hit: () => {} }, !wreckGone);
    story.update(STEP, at);
    if (story.lampOn && Math.floor(t / 11) !== Math.floor((t - STEP) / 11)) story.reveal(() => true);
    boat.hull.interpolate(1);
    root.position.copy(boat.hull.renderPosition);
    root.quaternion.copy(boat.hull.renderQuaternion);
    root.updateMatrixWorld();
    place();
    crew.call(story, p, boat.hull.speed, t);
    if (step++ % every) continue;
    boarding.update(STEP * every, root.matrixWorld, crew.calls);
    look();
    o.frame?.(t, people, boarding, story);
  }
  sea.dispose();
  return { story, events, watch, seats, took, off, splashes, drips, boarding };
}

/** What a frame at sixty a second may do: 0.1 m is a hand that starts or stops at 6 m/s, 9 m/s a drop of four metres. */
const expectSmooth = (w: Watch): void => {
  expect(w.jerk.max, `a jump: ${w.jerk.top(3)}`).toBeLessThan(0.1);
  expect(w.fast.max, `too fast: ${w.fast.top(3)}`).toBeLessThan(10.5);
  expect(w.slip.max, `a hold slips: ${w.slip.top(3)}`).toBeLessThan(0.01);
  expect(w.gave.max, `dragged by the holds: ${w.gave.top(3)}`).toBeLessThan(0.3);
  expect(w.through.max, `through the deck: ${w.through.top(3)}`).toBeLessThan(0.02);
  expect(w.close.max, `through each other: ${w.close.top(3)}`).toBeLessThan(0);
};

describe('Storm Rescue boarding', () => {
  it.each([['in a calm', 0.05, 'light'], ['in a calm, off the wreck', 0.05, 'lanterns'], ['in a storm', 1, 'light'], ['in a storm, off the wreck', 1, 'lanterns']] as const)('%s nobody jumps, slips or falls through the deck', (_, sea, route) => {
    const run = night({ sea, route });
    expect(run.story.stage).toBe('end');
    expectSmooth(run.watch);
    expect(run.seats, 'two on one seat').toEqual([]);
    const boarded = run.events.filter((e) => e.type === 'boarded'), ashore = run.events.filter((e) => e.type === 'ashore');
    for (const e of boarded) {
      // The last of three waits for the line and swims there first.
      const seconds = run.took.get(e.id)! - e.at;
      expect(seconds, `${e.id} to a seat`).toBeGreaterThan(4);
      expect(seconds, `${e.id} to a seat`).toBeLessThan(13);
    }
    for (const e of ashore) for (const id of e.ids) expect(run.off.get(id)! - e.at, `${id} to the jetty`).toBeLessThan(16);
    // No two of them set foot on it at once.
    const steps = [...run.off.values()].sort((a, b) => a - b);
    for (let i = 1; i < steps.length; i++) expect(steps[i] - steps[i - 1]).toBeGreaterThan(1);
    expect(run.splashes).toBeGreaterThan(20);
    expect(run.drips).toBeGreaterThan(50);
  }, 120_000);

  it('puts everybody on a seat when a checkpoint is taken up in the middle of a boarding', () => {
    // The game saves the moment the story has somebody: they are still in the water then.
    const before = night({ sea: 0.6, route: 'light', until: 'home' });
    const kept = before.events.filter((e) => e.type === 'checkpoint').at(-1)!;
    expect(kept.data.aboard).toHaveLength(4);
    expect(kept.data.aboard.filter((id) => before.took.get(id)! > kept.at).length).toBeGreaterThan(0);
    const first = new Map<PersonId, string>();
    const run = night({ sea: 0.6, route: 'light', from: kept.data, until: 'choice', frame: (t, _, boarding) => {
      if (t === 0) for (const p of boarding.people.values()) first.set(p.id, `${p.doing} ${p.seat}`);
    } });
    expect([...first.values()].sort()).toEqual(['seated 0', 'seated 1', 'seated 2', 'seated 3']);
    expect(run.off.size, 'and they all go ashore').toBe(4);
    expect(run.seats).toEqual([]);
    expectSmooth(run.watch);
  }, 120_000);

  it('goes on whatever the player does with the boat, and at thirty pictures a second', () => {
    const run = night({ sea: 1, route: 'lanterns', after: { throttle: 1, steer: 0, boost: true } });
    expect(run.took.size).toBe(8);
    expect(run.seats).toEqual([]);
    expectSmooth(run.watch);
    // At half the rate a hand goes twice as far from picture to picture; what is held stays held.
    const slow = night({ sea: 1, route: 'light', every: 2 });
    expect(slow.took.size).toBe(7);
    expect(slow.watch.slip.max, slow.watch.slip.top(3).join()).toBeLessThan(0.01);
    expect(slow.watch.through.max, slow.watch.through.top(3).join()).toBeLessThan(0.02);
    expect(slow.watch.close.max, slow.watch.close.top(3).join()).toBeLessThan(0);
    expect(slow.watch.fast.max, slow.watch.fast.top(3).join()).toBeLessThan(10.5);
  }, 120_000);

  it('lies at the nearest steps every time she comes in, and goes round the end of the jetty rather than into it', () => {
    const sea = new StormSea({ windAngle: WIND_ANGLE, depthAt: L.depthAt, shelterAt: L.shelterAt, coastSize: L.MAP_SIZE, coastResolution: 160 });
    const boarding = new Boarding({ surface: () => 0, footing: L.footing, splash: () => {}, drip: () => {} });
    sea.state = 0.7;
    let t = 0;
    const arrive = (x: number, z: number, yaw: number): number => {
      const boat = new Handling(sea);
      let hits = 0;
      boat.place({ x, z }, yaw);
      for (let s = 0; s < 12; s += STEP) {
        sea.time = t += STEP;
        const p = boat.hull.position;
        if (boat.moor(STEP, boarding.berth({ x: p.x, z: p.z, yaw: boat.hull.yaw }))) {
          boarding.castOff();
          expect(hits, `bumps on the way in from ${x}, ${z}`).toBe(0);
          return Math.sign(p.x - L.JETTY.x);
        }
        boat.step(STEP, { throttle: 0, steer: 0, boost: false }, 0.7, { slam: () => {}, hit: () => void hits++ }, true);
      }
      throw new Error(`never alongside from ${x}, ${z}`);
    };
    expect(arrive(23, 190, 0)).toBe(-1);
    expect(arrive(36, 190, 0)).toBe(1);
    expect(arrive(29, 203, 0)).toBe(-1);
    expect(arrive(31, 203, 3.1)).toBe(1);
    sea.dispose();
  }, 60_000);

  it('pushes what floats out from under the boat, and leaves alone what is clear of her', () => {
    const boat = { x: 10, z: 20, yaw: 0.6 }, clear = { x: 20, z: 20 };
    fendOff(clear, boat, STEP);
    expect(clear).toEqual({ x: 20, z: 20 });
    for (const [x, z] of [[10, 20], [11, 21], [9, 16], [12, 23]]) {
      const at = { x, z };
      for (let t = 0; t < 4; t += STEP) fendOff(at, boat, STEP);
      const s = Math.sin(boat.yaw), c = Math.cos(boat.yaw), side = (at.x - boat.x) * c - (at.z - boat.z) * s, ahead = (at.x - boat.x) * s + (at.z - boat.z) * c;
      expect(Math.abs(side) > 3.5 || Math.abs(ahead) > 6.5, `${side.toFixed(2)} beside, ${ahead.toFixed(2)} ahead`).toBe(true);
    }
  });

  it('keeps a slow one and a quick one out of each other’s way between the benches', () => {
    const boarding = new Boarding({ surface: () => 0, footing: L.footing, splash: () => {}, drip: () => {} }), root = new THREE.Matrix4(), calls = new Map();
    const crew = (['ida', 'liv', 'tor', 'edda'] as const).map((id) => boarding.person(id, () => ({ puppet: new Dummy(id).puppet, bone: () => {} })));
    for (const p of crew) boarding.seated(p);
    const at = boarding.berth({ x: 26, z: 194, yaw: 0 });
    root.makeTranslation(at.x, 0, at.z);
    boarding.berthed = true;
    boarding.leave(crew.map((p) => p.id));
    let least = Infinity, t = 0;
    for (; boarding.leaving && t < 20; t += STEP) {
      boarding.update(STEP, root, calls);
      for (const a of crew) for (const b of crew) if (a !== b && a.posed && b.posed) least = Math.min(least, a.stance.hips.distanceTo(b.stance.hips));
    }
    expect(crew.map((p) => p.doing)).toEqual(['off', 'off', 'off', 'off']);
    expect(t).toBeLessThan(14);
    expect(least).toBeGreaterThan(0.55);
  });

  it('forgets a boarding when the boat is put somewhere else', () => {
    let seen = 0;
    const run = night({ sea: 0.3, route: 'light', until: 'teeth', frame: (_t, __, boarding) => {
      const p = boarding.people.get('ida');
      if (p?.doing !== 'move' || seen++ !== 40) return;
      boarding.clear();
      expect(p.doing).toBe('gone');
      expect(boarding.outside).toBe(0);
      boarding.seated(p);
      expect(p.doing).toBe('seated');
    } });
    expect(seen).toBeGreaterThan(40);
    expect(run.boarding.load).toBe(0);
  }, 60_000);
});
