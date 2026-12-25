/** Everyone you can see: the ones to fetch, the ones already aboard, and the village going about its evening. */
import * as THREE from 'three/webgpu';
import { CharacterBodies, HumanoidPuppet, type CharacterModel } from 'fresnel-engine/characters';
import { Boarding, type Passenger } from './boarding';
import type { Boat } from './boat';
import { Crew, fendOff } from './crew';
import { assemble, instanced, uTime, type Kit } from './kit';
import * as L from './layout';
import { person, type Look, type PersonId } from './people';
import type { Story } from './story';
import type { World } from './world';

interface Figure {
  model: CharacterModel;
  size: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Walking: where to. */
  path: L.Spot[];
  speed: number;
}
/** Somebody the story is about. */
interface Rescued extends Figure {
  who: Passenger;
  /** Walking up from the jetty, or standing on it in the morning. */
  on: 'boat' | 'jetty' | 'dawn';
}
interface Villager extends Figure {
  home: L.Spot[];
  wait: number;
  leg: number;
  lantern: THREE.Color | null;
  /** 0 … 1 lit. */
  glow: number;
  glowAt: number;
}

const VILLAGE_LOOKS: readonly Look[] = [
  { body: 'woman', skin: '#e9c0a0', hair: '#5b3420', shirt: '#7a2f3a', pants: '#2b2f38', accent: '#e8d9b0' },
  { body: 'sailor', skin: '#d9a681', hair: '#3a2c20', shirt: '#e0b62f', pants: '#2f3c4a' },
  { body: 'keeper', skin: '#e2b698', hair: '#c9c6bf', shirt: '#4f5f4a', pants: '#4a3f36' },
  { body: 'sailor', skin: '#7a5238', hair: '#17120f', shirt: '#2f6f8a', pants: '#3a3630' },
  { body: 'woman', skin: '#d8a582', hair: '#1f1814', shirt: '#cf6a34', pants: '#30363a', accent: '#f2ede0' },
  { body: 'woman', skin: '#f0cdb0', hair: '#d8a94e', shirt: '#3f5f7c', pants: '#4a3f4c', accent: '#d9c27a' },
];
/** Maren runs the harbour from the end of the jetty. */
const MAREN: Look = { body: 'woman', skin: '#dcae8c', hair: '#6d6a66', shirt: '#f0b52c', pants: '#23303c', accent: '#f4f1e6' };

export class Actors {
  readonly bodies: CharacterBodies;
  /** Lanterns carried along the harbour wall, 0 … 1 each: for halos. */
  readonly villagers: Villager[] = [];
  /** Splashes and drips, for whoever draws them. */
  onSplash: (x: number, y: number, z: number, strength: number) => void = () => {};
  onDrip: (x: number, y: number, z: number) => void = () => {};
  readonly boarding: Boarding;
  private readonly rescued = new Map<PersonId, Rescued>();
  private readonly crew: Crew;
  private readonly jackets: THREE.InstancedMesh[];
  private readonly dinghy: THREE.Group;
  /** Where Ida's dinghy floats, and where the story had her when it was last moved. */
  private readonly drifting = { x: 0, z: 0, wasX: 0, wasZ: 0 };
  private readonly raft: THREE.Group;
  private readonly v = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly sample = { height: 0, normal: new THREE.Vector3(), foam: 0 };
  private lanternsUp = false;
  private lanternClock = 0;

  constructor(
    private readonly scene: THREE.Scene,
    kit: Kit,
    private readonly world: World,
    private readonly boat: Boat,
    base: string,
    version: string,
    phone: boolean,
  ) {
    this.bodies = new CharacterBodies(scene, `${base}people`, { bodies: ['sailor', 'woman', 'keeper'], castShadows: !phone, cacheBust: version, shadowCapacity: 48, lod: { distance: 34, split: true } });
    this.jackets = instanced(kit.get('lifejacket'), world.skins, GEAR.length, 'drifting-gear', false);
    for (const mesh of this.jackets) scene.add(mesh);
    this.dinghy = assemble(kit.get('dinghy'), world.skins, 'dinghy');
    this.raft = assemble(kit.get('liferaft'), world.skins, 'liferaft');
    scene.add(this.dinghy, this.raft);
    this.dinghy.visible = this.raft.visible = false;
    this.populate(phone);
    this.boarding = new Boarding({
      surface: (x, z) => world.sea.sample(x, z, this.sample).height,
      footing: L.footing,
      splash: (x, y, z, k) => {
        world.foam.splash(x, z, 0.5 + k * 0.9, Math.min(0.8, 0.15 + k * 0.6));
        this.onSplash(x, y, z, k);
      },
      drip: (x, y, z) => this.onDrip(x, y, z),
    });
    this.crew = new Crew(this.boarding, world.wreck.matrixWorld, (id) => this.get(id).who);
  }

  private figure(look: Look): Figure {
    const model = this.bodies.create(look.body, { skin: look.skin, hair: look.hair, shirt: look.shirt, pants: look.pants, shoes: look.shoes ?? '#2a2c2e', accent: look.accent ?? look.shirt });
    const size = look.size ?? 1;
    model.root.scale.setScalar(size);
    model.root.visible = false;
    this.scene.add(model.root);
    return { model, size, x: 0, y: 0, z: 0, yaw: 0, path: [], speed: 0 };
  }
  private get(id: PersonId): Rescued {
    const known = this.rescued.get(id);
    if (known) return known;
    const f = this.figure(person(id).look);
    const who = this.boarding.person(id, () => ({ puppet: new HumanoidPuppet(f.model.cloneRig()!, f.size), bone: (name, out) => void f.model.boneMatrix(name, out) }));
    const made: Rescued = { ...f, who, on: 'boat' };
    this.rescued.set(id, made);
    return made;
  }

  /** The village: a few people with somewhere to be, and Maren on the jetty. */
  private populate(phone: boolean): void {
    const walks: L.Spot[][] = [
      [{ x: 6, z: 140 }, { x: 74, z: 139 }], [{ x: -14, z: 141 }, { x: -76, z: 140 }], [{ x: 29.2, z: 150 }, { x: 29.2, z: 177 }],
      [{ x: 52, z: 102 }, { x: 24, z: 104 }], [{ x: 2, z: 139 }, { x: -50, z: 142 }],
    ];
    const add = (look: Look, home: L.Spot[]): Villager => {
      const v: Villager = { ...this.figure(look), home, wait: this.villagers.length * 1.7, leg: 0, lantern: null, glow: 0, glowAt: 0 };
      v.x = home[0].x;
      v.z = home[0].z;
      this.villagers.push(v);
      return v;
    };
    add(MAREN, [{ x: 28.9, z: 196.5 }]).yaw = -Math.PI / 2 - 0.4;
    walks.slice(0, phone ? 3 : 5).forEach((home, i) => add(VILLAGE_LOOKS[i], home));
  }

  /** Every lantern in the village comes down to the harbour wall, one after another. */
  raiseLanterns(count: number): void {
    if (this.lanternsUp) return;
    this.lanternsUp = true;
    this.lanternClock = 0;
    const spots: L.Spot[] = [];
    for (const arm of L.BREAKWATERS) {
      for (let i = 0; i < arm.length - 1; i++) {
        const a = arm[i], b = arm[i + 1];
        const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / 9));
        for (let k = 0; k < n; k++) spots.push({ x: a.x + ((b.x - a.x) * (k + 0.5)) / n, z: a.z + ((b.z - a.z) * (k + 0.5)) / n });
      }
    }
    for (let z = 150; z < 188; z += 9) spots.push({ x: 28.6, z });
    const step = Math.max(1, spots.length / count);
    for (let i = 0; i < count && Math.floor(i * step) < spots.length; i++) {
      const s = spots[Math.floor(i * step)];
      const look = VILLAGE_LOOKS[(i * 5) % VILLAGE_LOOKS.length];
      const v: Villager = { ...this.figure({ ...look, size: 0.9 + ((i * 37) % 17) / 100 }), home: [s], wait: 0, leg: 0, lantern: new THREE.Color(1, 0.55 + ((i * 13) % 10) * 0.014, 0.2), glow: 0, glowAt: 0.8 + i * 0.42 };
      v.x = s.x;
      v.z = s.z;
      v.yaw = Math.atan2(-s.x * 0.6, 420 - s.z);
      this.villagers.push(v);
      this.world.lampSpots.push({ position: new THREE.Vector3(s.x, L.footing(s.x, s.z) + 1.35, s.z), color: v.lantern!, level: () => v.glow * 1.5 });
    }
  }
  private lowerLanterns(): void {
    if (!this.lanternsUp) return;
    this.lanternsUp = false;
    for (let i = this.villagers.length - 1; i >= 0; i--) {
      const v = this.villagers[i];
      if (!v.lantern) continue;
      v.model.root.removeFromParent();
      v.model.dispose();
      this.villagers.splice(i, 1);
      this.world.lampSpots.pop();
    }
  }

  /** Nobody is aboard or waiting: before a new game, or a checkpoint taken up again. */
  clear(): void {
    this.boarding.clear();
    for (const f of this.rescued.values()) {
      f.on = 'boat';
      f.path = [];
    }
  }

  /** Put everyone where the story says they are: a new stage, or a checkpoint taken up again. */
  arrange(story: Story): void {
    // They come out during the last stage only: any other start, or that one taken up again, finds the village dark.
    if (story.stage !== 'end') this.lowerLanterns();
    for (const id of [...story.aboard, ...story.holds.flatMap((h) => h.people)]) this.get(id).on = 'boat';
    this.world.wreck.updateMatrixWorld();
    this.crew.arrange(story);
    this.dinghy.visible = story.stage === 'ida' || story.stage === 'teeth';
    if (story.stage === 'ida') {
      const { x, z } = story.holds[0];
      Object.assign(this.drifting, { x, z, wasX: x, wasZ: z });
    }
    this.raft.visible = story.stage === 'adrift' || (story.stage === 'return' && story.route === 'light');
  }

  /** World anchor for the boarding ring & text: beside the active person, not over the cabin. */
  holdAnchor(story: Story, out: THREE.Vector3): boolean {
    const h = story.active;
    if (!h) return false;
    if (h.kind === 'pickup' && h.people.length) {
      const { who } = this.get(h.people[0]);
      out.set(who.x, Math.max(who.y, this.world.sea.sample(who.x, who.z, this.sample).height - 0.5) + 1.95, who.z);
      return true;
    }
    if (h.kind === 'drop') {
      out.set(L.JETTY.x - 1.4, L.JETTY.deck + 2.0, L.DROP_OFF.z);
      return true;
    }
    out.set(L.LIGHT_LANDING.x + 1.4, 3.6, L.LIGHT_LANDING.z + 8.4);
    return true;
  }

  /** The story has somebody aboard. */
  board(id: PersonId): void {
    this.boarding.board(id);
  }
  /** Another ship has them. */
  picked(id: PersonId): void {
    this.boarding.gone(this.get(id).who);
  }
  /** Everyone aboard climbs the steps at the jetty and walks up to the station. */
  ashore(ids: readonly PersonId[]): void {
    this.boarding.leave(ids);
  }

  /** The morning after: all of them on the jetty, in a row, looking out. */
  gather(ids: readonly PersonId[]): void {
    this.lowerLanterns();
    this.clear();
    this.dinghy.visible = this.raft.visible = false;
    ids.forEach((id, i) => {
      const f = this.get(id);
      f.on = 'dawn';
      f.model.followRig(null, 0);
      f.x = 28.9 + (i % 2) * 1.5;
      f.z = 197.5 - i * 1.25;
      f.y = L.JETTY.deck;
      f.yaw = -0.5 + (i % 3) * 0.35;
      f.model.cheer(i % 3 === 0 ? 3 : 0);
    });
  }

  update(dt: number, story: Story): void {
    this.props(dt, story);
    this.dinghy.updateMatrixWorld();
    this.crew.dinghy.from(this.dinghy);
    this.world.wreck.updateMatrixWorld();
    this.crew.call(story, this.boat.hull.renderPosition, this.boat.hull.speed, uTime.value);
    for (const [id, c] of this.crew.calls) if (c.wave && !c.come && !this.get(id).who.posed) this.get(id).model.hail(0.4);
    this.boat.root.updateMatrixWorld();
    this.boarding.update(dt, this.boat.root.matrixWorld, this.crew.calls);
    this.boat.load = THREE.MathUtils.clamp(this.boarding.load, -1, 1);
    for (const f of this.rescued.values()) this.show(f, dt);
    if (this.lanternsUp) this.lanternClock += dt;
    for (const v of this.villagers) this.villager(v, dt);
  }

  private show(f: Rescued, dt: number): void {
    const { who, model } = f;
    if (f.on === 'boat' && who.doing === 'off') {
      // Up on the jetty: each in a lane of their own, past Maren and on to the station.
      f.on = 'jetty';
      f.x = who.x;
      f.y = who.y;
      f.z = who.z;
      f.yaw = who.yaw;
      f.speed = 0;
      const lane = 29.95 + (who.wait % 4) * 0.45;
      f.path = [{ x: lane, z: who.z - 1.6 }, { x: lane, z: 145 }, { x: 10, z: 142.6 }, { x: -28, z: 141.4 }];
    }
    if (f.on === 'jetty') this.walk(f, dt, 1.45);
    else if (f.on === 'boat') {
      f.x = who.x;
      f.y = who.y;
      f.z = who.z;
      f.yaw = who.yaw;
      f.speed = who.speed;
    }
    const posed = f.on === 'boat' && who.posed;
    model.root.visible = f.on === 'boat' ? who.doing !== 'gone' : f.on === 'dawn' || f.path.length > 0;
    model.riding = posed;
    model.followRig(posed ? who.body.puppet.rig : null, 0.35);
    model.root.position.set(f.x, f.y, f.z);
    model.root.rotation.set(0, f.yaw, 0);
    model.update(dt, posed || f.on === 'dawn' ? 0 : f.speed);
  }

  /** Hand the bodies to the GPU: after everything has moved, with the camera in place. */
  draw(camera: THREE.Camera): void {
    const { sky, dusk } = this.world;
    this.bodies.setLighting(dusk * 0.6, sky.skyHorizon, '#ffb866');
    this.bodies.flushAll(undefined, undefined, camera.position);
  }

  private walk(f: Figure, dt: number, pace: number): void {
    const to = f.path[0];
    if (!to) {
      f.speed = 0;
      return;
    }
    const dx = to.x - f.x, dz = to.z - f.z, d = Math.hypot(dx, dz);
    if (d < 0.5) f.path.shift();
    else {
      f.speed += (pace * (0.6 + 0.4 * f.size) - f.speed) * (1 - Math.exp(-dt * 5));
      f.x += (dx / d) * f.speed * dt;
      f.z += (dz / d) * f.speed * dt;
      const yaw = Math.atan2(dx, dz);
      f.yaw += Math.atan2(Math.sin(yaw - f.yaw), Math.cos(yaw - f.yaw)) * Math.min(1, dt * 6);
    }
    f.y = L.footing(f.x, f.z);
  }

  private villager(v: Villager, dt: number): void {
    v.model.root.visible = Math.hypot(v.x - this.boat.hull.renderPosition.x, v.z - this.boat.hull.renderPosition.z) < (v.lantern ? 400 : 170);
    if (v.lantern) {
      v.glow += ((this.lanternClock > v.glowAt ? 0.9 + Math.sin(uTime.value * 7 + v.glowAt * 9) * 0.06 : 0) - v.glow) * Math.min(1, dt * 2.2);
      if (v.glow < 0.02) v.model.root.visible = false;
      if (Math.sin(uTime.value * 0.4 + v.glowAt * 3) > 0.75) v.model.hail(0.3);
      v.y = L.footing(v.x, v.z);
    } else if (v.home.length > 1) {
      v.wait -= dt;
      if (v.wait <= 0) {
        if (!v.path.length) v.path = [v.home[(v.leg = 1 - v.leg)]];
        this.walk(v, dt, 1.15);
        if (!v.path.length) v.wait = 4 + ((v.leg + v.home[0].x) % 5 + 5) % 5;
      }
    } else v.y = L.footing(v.x, v.z);
    if (!v.model.root.visible) return;
    v.model.root.position.set(v.x, v.y || L.footing(v.x, v.z), v.z);
    v.model.root.rotation.set(0, v.yaw, 0);
    v.model.update(dt, v.home.length > 1 && v.wait <= 0 && v.path.length ? v.speed : 0);
  }

  /** Ida's dinghy on its side, and the Solveig's raft, both at the mercy of the sea. */
  private props(dt: number, story: Story): void {
    const drift = (group: THREE.Group, x: number, z: number, yaw: number, roll: number, sink: number): void => {
      const s = this.world.sea.sample(x, z, this.sample);
      group.position.set(x, s.height - sink, z);
      this.q.setFromUnitVectors(this.up, s.normal);
      group.quaternion.setFromEuler(EULER.set(0, yaw, roll, 'YXZ')).premultiply(this.q);
    };
    if (this.dinghy.visible) {
      const h = story.stage === 'ida' ? story.holds[0] : null, d = this.drifting, { hull } = this.boat;
      if (h) {
        d.x += h.x - d.wasX;
        d.z += h.z - d.wasZ;
        d.wasX = h.x;
        d.wasZ = h.z;
      }
      fendOff(d, { x: hull.renderPosition.x, z: hull.renderPosition.z, yaw: hull.renderYaw }, dt);
      drift(this.dinghy, d.x, d.z, 0.7 + Math.sin(uTime.value * 0.2) * 0.2, 0, 0.12);
    }
    // What the sea has taken off the Solveig.
    const gear = story.stage === 'adrift' || story.stage === 'wreck' || story.stage === 'edda';
    for (const mesh of this.jackets) mesh.visible = gear;
    if (gear) {
      GEAR.forEach(([gx, gz], i) => {
        const x = 110 + gx + Math.sin(uTime.value * 0.11 + i) * 4, z = -500 + gz + Math.cos(uTime.value * 0.09 + i * 2) * 4;
        const s = this.world.sea.sample(x, z, this.sample);
        this.q.setFromUnitVectors(this.up, s.normal).multiply(Q.setFromAxisAngle(this.up, i * 1.3 + uTime.value * 0.05));
        this.m.compose(this.v.set(x, s.height + 0.02, z), this.q, ONE);
        for (const mesh of this.jackets) {
          mesh.setMatrixAt(i, this.m);
          mesh.instanceMatrix.needsUpdate = true;
        }
      });
    }
    if (this.raft.visible) drift(this.raft, 188 + Math.sin(uTime.value * 0.07) * 4, -455, uTime.value * 0.05, 0, 0.05);
  }
}

const EULER = new THREE.Euler();
const Q = new THREE.Quaternion();
const ONE = new THREE.Vector3(1, 1, 1);
/** Drifting lifejackets, metres from a point north-east of Hammer Rock. */
const GEAR: readonly [number, number][] = [[-38, 22], [-20, -14], [4, 9], [22, -32], [46, 18], [62, -8], [84, 40], [30, 52], [-8, -48], [70, 78]];
