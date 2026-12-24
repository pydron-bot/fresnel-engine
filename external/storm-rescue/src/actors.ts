/** Everyone you can see: the ones to fetch, the ones already aboard, and the village going about its evening. */
import * as THREE from 'three/webgpu';
import { CharacterBodies, type CharacterModel } from 'fresnel-engine/characters';
import { SEATS, type Boat } from './boat';
import { assemble, instanced, uTime, type Kit } from './kit';
import * as L from './layout';
import { person, type Look, type PersonId } from './people';
import type { Story } from './story';
import type { World } from './world';

type Pose = 'gone' | 'waiting' | 'wading' | 'swimming' | 'clinging' | 'pulling' | 'hopping' | 'seated' | 'walking' | 'standing';

interface Figure {
  model: CharacterModel;
  size: number;
  pose: Pose;
  x: number;
  y: number;
  z: number;
  yaw: number;
  homeX: number;
  homeY: number;
  homeZ: number;
  onShore: boolean;
  onWreck: boolean;
  /** Walking: where to, and what then. */
  path: L.Spot[];
  hop: number;
  pull: number;
  pullSide: number;
  pullFrom: THREE.Vector3;
  wadeSplash: number;
  seat: number;
  speed: number;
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

const smooth = THREE.MathUtils.smoothstep;
const HOP_SECONDS = 1.15;
const PULL_SECONDS = 1.05;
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
  private readonly figures = new Map<PersonId, Figure>();
  private readonly jackets: THREE.InstancedMesh[];
  private readonly dinghy: THREE.Group;
  private readonly raft: THREE.Group;
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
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
  }

  private figure(look: Look): Figure {
    const model = this.bodies.create(look.body, { skin: look.skin, hair: look.hair, shirt: look.shirt, pants: look.pants, shoes: look.shoes ?? '#2a2c2e', accent: look.accent ?? look.shirt });
    const size = look.size ?? 1;
    model.root.scale.setScalar(size);
    model.root.visible = false;
    this.scene.add(model.root);
    return {
      model, size, pose: 'gone', x: 0, y: 0, z: 0, yaw: 0,
      homeX: 0, homeY: 0, homeZ: 0, onShore: false, onWreck: false,
      path: [], hop: 0, pull: 0, pullSide: 1, pullFrom: new THREE.Vector3(), wadeSplash: 0, seat: -1, speed: 0,
    };
  }
  private get(id: PersonId): Figure {
    let f = this.figures.get(id);
    if (!f) this.figures.set(id, (f = this.figure(person(id).look)));
    return f;
  }

  /** The village: a few people with somewhere to be, and Maren on the jetty. */
  private populate(phone: boolean): void {
    const walks: L.Spot[][] = [
      [{ x: 6, z: 140 }, { x: 74, z: 139 }], [{ x: -14, z: 141 }, { x: -76, z: 140 }], [{ x: 29, z: 150 }, { x: 29.4, z: 182 }],
      [{ x: 52, z: 102 }, { x: 24, z: 104 }], [{ x: 2, z: 139 }, { x: -50, z: 142 }],
    ];
    const add = (look: Look, home: L.Spot[]): Villager => {
      const v: Villager = { ...this.figure(look), home, wait: this.villagers.length * 1.7, leg: 0, lantern: null, glow: 0, glowAt: 0 };
      v.x = home[0].x;
      v.z = home[0].z;
      v.pose = 'standing';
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
      v.pose = 'standing';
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

  /** Put everyone where the story says they are: a new stage, or a checkpoint taken up again. */
  arrange(story: Story): void {
    // They come out during the last stage only: any other start, or that one taken up again, finds the village dark.
    if (story.stage !== 'end') this.lowerLanterns();
    const seated = new Set(story.aboard);
    const waiting = new Set(story.holds.flatMap((h) => h.people));
    for (const [id, f] of this.figures) {
      if (seated.has(id) || waiting.has(id) || f.pose === 'walking' || f.pose === 'hopping') continue;
      this.setPose(f, 'gone');
    }
    story.aboard.forEach((id, i) => {
      const f = this.get(id);
      if (f.pose === 'pulling') return;
      f.seat = i % SEATS.length;
      this.setPose(f, 'seated');
    });
    for (const h of story.holds) {
      h.people.forEach((id, i) => {
        const f = this.get(id);
        f.onShore = false;
        f.onWreck = false;
        f.wadeSplash = 0;
        if (story.stage === 'ida' || story.stage === 'adrift') {
          this.setPose(f, story.stage === 'ida' ? 'clinging' : 'swimming');
          f.x = h.x;
          f.z = h.z;
        } else if (story.stage === 'wreck') {
          this.setPose(f, 'waiting');
          f.onWreck = true;
          this.world.wreck.add(f.model.root);
          f.homeX = -1.5 + i * 0.5;
          f.homeY = 1.28;
          f.homeZ = -6.6 + i * 1.15;
          f.model.root.position.set(f.homeX, f.homeY, f.homeZ);
          f.model.root.rotation.set(-this.world.wreck.rotation.x * 0.6, -Math.PI / 2 - 0.3, 0);
        } else {
          this.setPose(f, 'waiting');
          f.onShore = true;
          const spot = story.stage === 'edda' ? { x: L.LIGHT_LANDING.x + 1.4, z: L.LIGHT_LANDING.z + 8.4 } : this.shoreNear(h, L.ISLES[1], i);
          f.homeX = f.x = spot.x;
          f.homeZ = f.z = spot.z;
          f.homeY = f.y = L.footing(f.x, f.z);
          f.yaw = Math.atan2(h.x - f.x, h.z - f.z);
        }
      });
    }
    this.dinghy.visible = story.stage === 'ida' || story.stage === 'teeth';
    this.raft.visible = story.stage === 'adrift' || (story.stage === 'return' && story.route === 'light');
  }

  /** The nearest dry beach just above the swash, spaced along the shore. */
  private shoreNear(h: L.Spot, isle: L.Spot, i: number): L.Spot {
    const bearing = Math.atan2(h.x - isle.x, h.z - isle.z) + (i - 1) * 0.14;
    for (let r = 44; r > 2; r -= 0.5) {
      const x = isle.x + Math.sin(bearing) * r, z = isle.z + Math.cos(bearing) * r;
      if (L.heightAt(x, z) > 0.72) return { x, z };
    }
    return isle;
  }

  /** The side of the boat (1 or -1) that faces a point. */
  private boardSide(wx: number, wz: number): number {
    const bx = this.boat.hull.renderPosition.x, bz = this.boat.hull.renderPosition.z;
    const rx = Math.cos(this.boat.hull.renderYaw), rz = -Math.sin(this.boat.hull.renderYaw);
    return (wx - bx) * rx + (wz - bz) * rz >= 0 ? 1 : -1;
  }

  /** World anchor for the boarding ring & text: beside the active person, not over the cabin. */
  holdAnchor(story: Story, out: THREE.Vector3): boolean {
    const h = story.active;
    if (!h) return false;
    if (h.kind === 'pickup' && h.people.length) {
      const f = this.get(h.people[0]);
      if (f.onWreck && f.model.root.parent === this.world.wreck) {
        f.model.root.getWorldPosition(out);
        out.y += 1.95;
        return true;
      }
      const seaY = this.world.sea.sample(f.x, f.z, this.sample).height;
      out.set(f.x, Math.max(f.y, seaY - 0.5) + 1.95, f.z);
      return true;
    }
    if (h.kind === 'drop') {
      out.set(L.JETTY.x - 1.4, L.JETTY.deck + 2.0, L.DROP_OFF.z);
      return true;
    }
    out.set(L.LIGHT_LANDING.x + 1.4, 3.6, L.LIGHT_LANDING.z + 8.4);
    return true;
  }

  private setPose(f: Figure, pose: Pose): void {
    f.pose = pose;
    f.model.root.visible = pose !== 'gone';
    f.model.riding = pose === 'seated' || pose === 'swimming' || pose === 'clinging';
    f.model.cowering = false;
    if (pose === 'seated') {
      this.boat.root.add(f.model.root);
      const s = SEATS[f.seat];
      f.model.root.position.set(s.at.x, s.at.y - RIDE_HIP * f.size, s.at.z);
      f.model.root.rotation.set(0, s.yaw, 0);
    } else if (f.model.root.parent !== this.scene) {
      f.model.root.getWorldPosition(this.v);
      this.scene.add(f.model.root);
      f.x = this.v.x;
      f.y = this.v.y;
      f.z = this.v.z;
      f.model.root.rotation.set(0, f.yaw, 0);
    }
  }

  /** Someone is hauled in over the tube and sits down on their seat. */
  board(id: PersonId, seat: number): void {
    const f = this.get(id);
    f.model.root.getWorldPosition(this.v);
    f.onShore = false;
    f.onWreck = false;
    f.pullSide = this.boardSide(this.v.x, this.v.z);
    f.pullFrom.copy(this.v);
    this.setPose(f, 'pulling');
    f.x = this.v.x;
    f.y = this.v.y;
    f.z = this.v.z;
    f.pull = 0;
    f.seat = seat % SEATS.length;
    const seaY = this.world.sea.sample(this.v.x, this.v.z, this.sample).height;
    if (this.v.y < seaY + 0.35) this.world.foam.splash(this.v.x, this.v.z, 1.35, 0.72);
  }

  /** Everyone aboard climbs out onto the jetty and walks up to the station. */
  ashore(ids: readonly PersonId[]): void {
    ids.forEach((id, i) => {
      const f = this.get(id);
      f.model.root.getWorldPosition(this.v);
      this.setPose(f, 'hopping');
      f.x = this.v.x;
      f.y = this.v.y;
      f.z = this.v.z;
      f.hop = -i * 0.8;
      f.path = [{ x: 29.4, z: 186 - i }, { x: 29.6, z: 145 }, { x: 10, z: 140 }, { x: -28, z: 139 }];
    });
  }

  /** The morning after: all of them on the jetty, in a row, looking out. */
  gather(ids: readonly PersonId[]): void {
    this.lowerLanterns();
    for (const f of this.figures.values()) this.setPose(f, 'gone');
    this.dinghy.visible = this.raft.visible = false;
    ids.forEach((id, i) => {
      const f = this.get(id);
      this.setPose(f, 'standing');
      f.x = 28.9 + (i % 2) * 1.5;
      f.z = 197.5 - i * 1.25;
      f.y = L.JETTY.deck;
      f.yaw = -0.5 + (i % 3) * 0.35;
      f.model.cheer(i % 3 === 0 ? 3 : 0);
    });
  }

  /** People wave when the boat is close enough to see them. */
  update(dt: number, story: Story): void {
    const eye = this.boat.hull.renderPosition;
    for (const h of story.holds) {
      h.people.forEach((id, i) => {
        const f = this.get(id);
        const d = Math.hypot(eye.x - h.x, eye.z - h.z);
        const isLead = i === 0 && (story.active === h || h.progress > 0 || (f.onShore && d < 32));
        if (f.pose === 'swimming' || f.pose === 'clinging') this.float(f, h, id, story.active === h && i === 0 ? h.progress : 0, dt);
        else if (f.onShore && (f.pose === 'waiting' || f.pose === 'wading')) {
          this.approachShore(f, dt, isLead, story.active === h ? h.progress : 0, d);
        } else if (f.onWreck && f.pose === 'waiting' && story.active === h && i === 0) {
          const t = Math.min(1, h.progress);
          f.model.root.position.set(f.homeX + t * 0.9, f.homeY - t * 0.2, f.homeZ + t * 0.8);
        }
        if (d < 150 && Math.sin(uTime.value * 0.35 + f.seat + id.length) > -0.2) f.model.hail(0.4);
      });
    }
    for (const f of this.figures.values()) {
      if (f.pose === 'gone') continue;
      if (f.pose === 'pulling') this.pulling(f, dt);
      else if (f.pose === 'hopping') this.hopping(f, dt);
      else if (f.pose === 'walking') this.walk(f, dt);
      if (f.pose === 'waiting' && f.model.root.parent !== this.scene) {
        // On the wreck: her deck carries them.
      } else if (f.pose !== 'seated' && f.pose !== 'swimming' && f.pose !== 'clinging' && f.pose !== 'pulling') {
        f.model.root.position.set(f.x, f.y, f.z);
        f.model.root.rotation.set(0, f.yaw, 0);
      }
      f.model.update(dt, f.pose === 'walking' || f.pose === 'wading' || f.pose === 'pulling' ? f.speed : 0);
    }
    if (this.lanternsUp) this.lanternClock += dt;
    for (const v of this.villagers) this.villager(v, dt);
    this.props(story);
  }

  /** Hand the bodies to the GPU: after everything has moved, with the camera in place. */
  draw(camera: THREE.Camera): void {
    const { sky, dusk } = this.world;
    this.bodies.setLighting(dusk * 0.6, sky.skyHorizon, '#ffb866');
    this.bodies.flushAll(undefined, undefined, camera.position);
  }

  private float(f: Figure, h: L.Spot, id: PersonId, progress: number, dt: number): void {
    const clinging = f.pose === 'clinging';
    let tx = h.x, tz = h.z;
    if (progress > 0.01) {
      this.boat.root.localToWorld(this.w.set(this.boardSide(f.x, f.z) * 2.15, 0, SEATS[Math.max(0, f.seat)].at.z));
      const k = smooth(Math.min(1, progress * 1.08), 0, 1);
      const e = clinging ? Math.max(0, (k - 0.12) / 0.88) : k;
      tx += (this.w.x - h.x) * e;
      tz += (this.w.z - h.z) * e;
    }
    // Alongside while the boat holds; when it leaves them, they drift back, a stroke at a time.
    const dx = tx - f.x, dz = tz - f.z, stroke = ((progress > 0.01 ? 8 : 1.6) * dt) / Math.max(1e-6, Math.hypot(dx, dz));
    tx = f.x + dx * Math.min(1, stroke);
    tz = f.z + dz * Math.min(1, stroke);
    const s = this.world.sea.sample(tx, tz, this.sample);
    const root = f.model.root;
    // Up on what floats, or in the water to the shoulders.
    const afloat = clinging ? 1 - smooth(Math.hypot(tx - h.x, tz - h.z), 0.1, 1.4) : 0;
    const low = Math.sin(uTime.value * 1.3 + id.length) * 0.07 - 0.96 * f.size;
    root.position.set(tx, s.height + low + (0.42 - RIDE_HIP * f.size - low) * afloat, tz);
    if (progress > 0.05 && afloat < 0.5) {
      f.wadeSplash -= dt;
      if (f.wadeSplash <= 0) {
        f.wadeSplash = 0.65;
        this.world.foam.splash(tx, tz, 0.75, 0.35);
      }
    }
    f.yaw = Math.atan2(this.boat.hull.renderPosition.x - tx, this.boat.hull.renderPosition.z - tz);
    f.x = root.position.x;
    f.y = root.position.y;
    f.z = root.position.z;
    root.rotation.set(Math.sin(uTime.value * 1.1) * 0.08, f.yaw, Math.sin(uTime.value * 0.9 + 1) * 0.08);
  }

  /** Walk from the shore down to the waterline and wade out to the boat's side while boarding. */
  private approachShore(f: Figure, dt: number, isLead: boolean, progress: number, boatDist: number): void {
    const bx = this.boat.hull.renderPosition.x, bz = this.boat.hull.renderPosition.z;
    if (!isLead) {
      f.speed = 0;
      f.yaw = Math.atan2(bx - f.x, bz - f.z);
      f.y = L.footing(f.x, f.z);
      return;
    }
    const side = this.boardSide(f.homeX, f.homeZ);
    this.boat.root.localToWorld(this.w.set(side * 2.15, 0, -1.6));
    const k = progress > 0 ? Math.min(1, 0.22 + progress * 0.88) : 0.22 * Math.max(0, 1 - (boatDist - 13) / 19);
    const e = smooth(k, 0, 1);
    const tx = f.homeX + (this.w.x - f.homeX) * e;
    const tz = f.homeZ + (this.w.z - f.homeZ) * e;
    const dx = tx - f.x, dz = tz - f.z, dist = Math.hypot(dx, dz);
    const ground = L.footing(f.x, f.z);
    const seaH = this.world.sea.sample(f.x, f.z, this.sample).height;
    const inWater = ground < seaH - 0.06;
    const pace = inWater ? 1.8 : 2.8;
    if (dist > 0.06) {
      const step = Math.min(dist, pace * dt);
      f.x += (dx / dist) * step;
      f.z += (dz / dist) * step;
      f.speed = pace;
      const yaw = Math.atan2(dx, dz);
      f.yaw += Math.atan2(Math.sin(yaw - f.yaw), Math.cos(yaw - f.yaw)) * Math.min(1, dt * 8);
      f.pose = 'wading';
    } else {
      f.speed = 0;
      f.yaw = Math.atan2(bx - f.x, bz - f.z);
      f.pose = inWater ? 'wading' : 'waiting';
    }
    const nextGround = L.footing(f.x, f.z);
    const nextSea = this.world.sea.sample(f.x, f.z, this.sample).height;
    if (nextGround < nextSea - 0.06) {
      // Wade up to waist depth; deep water floats shoulders above the surface.
      // Off the lighthouse steps it is a drop, not a cut.
      f.y = Math.max(nextGround, nextSea - 0.96 * f.size, f.y - 4 * dt);
      f.wadeSplash -= dt;
      if (f.wadeSplash <= 0 && (f.speed > 0.15 || progress > 0.2)) {
        f.wadeSplash = 0.55;
        this.world.foam.splash(f.x, f.z, 0.85, 0.42);
      }
    } else {
      f.y = nextGround;
    }
  }

  /** Haul a survivor over the side tube, onto the deck, and lower them into their seat. */
  private pulling(f: Figure, dt: number): void {
    const s = SEATS[f.seat];
    const rail = this.w.set(f.pullSide * 1.48, 1.12, s.at.z);
    this.boat.root.localToWorld(rail);
    const dx = rail.x - f.x, dz = rail.z - f.z, far = Math.hypot(dx, dz);
    // Taken up again at a checkpoint in the middle of it, the boat is somewhere else.
    if (far > 40) return this.setPose(f, 'seated');
    if (f.pull === 0 && far > 2.2) {
      // Whoever wasn't at her side yet runs and swims the last of it, faster than she can leave.
      const step = Math.min(1, (Math.max(7, Math.abs(this.boat.hull.speed) + 4) * dt) / far);
      f.x += dx * step;
      f.z += dz * step;
      const seaY = this.world.sea.sample(f.x, f.z, this.sample).height;
      f.y = Math.max(L.footing(f.x, f.z), seaY - 0.96 * f.size, f.y - 4 * dt);
      f.speed = 2.8;
      f.wadeSplash -= dt;
      if (f.wadeSplash <= 0 && f.y < seaY - 0.2) {
        f.wadeSplash = 0.3;
        this.world.foam.splash(f.x, f.z, 0.85, 0.42);
      }
      const yaw = Math.atan2(dx, dz);
      f.yaw += Math.atan2(Math.sin(yaw - f.yaw), Math.cos(yaw - f.yaw)) * Math.min(1, dt * 8);
      f.model.root.position.set(f.x, f.y, f.z);
      f.model.root.rotation.set(0, f.yaw, 0);
      f.pullFrom.set(f.x, f.y, f.z);
      return;
    }
    f.speed = 0;
    f.pull += dt / PULL_SECONDS;
    const deckX = this.boat.root.localToWorld(this.v.set(s.at.x * 0.72, 0.98, s.at.z)).x;
    const deckY = this.v.y;
    const deckZ = this.v.z;
    const seatW = this.boat.root.localToWorld(this.v.set(s.at.x, s.at.y - RIDE_HIP * f.size, s.at.z));
    const t = Math.min(1, f.pull);
    if (t >= 1) return this.setPose(f, 'seated');
    let lean = 0;
    if (t < 0.45) {
      const k = smooth(t, 0, 0.45);
      f.x = f.pullFrom.x + (rail.x - f.pullFrom.x) * k;
      f.y = f.pullFrom.y + (rail.y - f.pullFrom.y) * k + Math.sin(k * Math.PI) * 0.22;
      f.z = f.pullFrom.z + (rail.z - f.pullFrom.z) * k;
      lean = Math.sin(k * Math.PI) * 0.34;
      f.model.riding = false;
    } else if (t < 0.72) {
      const k = smooth(t, 0.45, 0.72);
      f.x = rail.x + (deckX - rail.x) * k;
      f.y = rail.y + (deckY - rail.y) * k + Math.sin(k * Math.PI) * 0.12;
      f.z = rail.z + (deckZ - rail.z) * k;
      lean = (1 - k) * 0.18;
      f.model.riding = false;
    } else {
      const k = smooth(t, 0.72, 1);
      f.x = deckX + (seatW.x - deckX) * k;
      f.y = deckY + (seatW.y - deckY) * k;
      f.z = deckZ + (seatW.z - deckZ) * k;
      f.model.riding = true;
    }
    const targetYaw = this.boat.hull.renderYaw + (t < 0.65 ? Math.atan2(-f.pullSide, 0) : s.yaw);
    f.yaw += Math.atan2(Math.sin(targetYaw - f.yaw), Math.cos(targetYaw - f.yaw)) * Math.min(1, dt * 10);
    f.model.root.position.set(f.x, f.y, f.z);
    f.model.root.rotation.set(lean, f.yaw, 0);
  }

  private hopping(f: Figure, dt: number): void {
    f.hop += dt / HOP_SECONDS;
    if (f.hop < 0) {
      // Still sitting down, waiting for a turn on the ladder.
      this.boat.root.localToWorld(this.w.copy(SEATS[Math.max(0, f.seat)].at));
      f.x = this.w.x;
      f.y = this.w.y - 0.5;
      f.z = this.w.z;
      return;
    }
    const k = Math.min(1, f.hop), e = k * k * (3 - 2 * k);
    this.w.set(f.path[0].x, L.JETTY.deck, f.path[0].z);
    const arc = Math.sin(k * Math.PI) * 0.9;
    if (f.hop >= 1) {
      f.x = this.w.x;
      f.y = this.w.y;
      f.z = this.w.z;
      return this.setPose(f, 'walking');
    }
    const rate = 1 - Math.pow(1 - e, dt * 6);
    f.x += (this.w.x - f.x) * Math.max(rate, k > 0.92 ? 0.4 : 0);
    f.z += (this.w.z - f.z) * Math.max(rate, k > 0.92 ? 0.4 : 0);
    f.y += (this.w.y + arc - f.y) * Math.max(rate, 0.12);
    f.yaw = Math.atan2(this.w.x - f.x, this.w.z - f.z);
  }

  private walk(f: Figure, dt: number, pace = 1.7): boolean {
    const to = f.path[0];
    if (!to) {
      this.setPose(f, 'gone');
      return true;
    }
    const dx = to.x - f.x, dz = to.z - f.z, d = Math.hypot(dx, dz);
    if (d < 0.5) f.path.shift();
    else {
      f.speed = pace * f.size;
      f.x += (dx / d) * f.speed * dt;
      f.z += (dz / d) * f.speed * dt;
      const yaw = Math.atan2(dx, dz);
      f.yaw += Math.atan2(Math.sin(yaw - f.yaw), Math.cos(yaw - f.yaw)) * Math.min(1, dt * 6);
    }
    f.y = L.footing(f.x, f.z);
    return false;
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
  private props(story: Story): void {
    const drift = (group: THREE.Group, x: number, z: number, yaw: number, roll: number, sink: number): void => {
      const s = this.world.sea.sample(x, z, this.sample);
      group.position.set(x, s.height - sink, z);
      this.q.setFromUnitVectors(this.up, s.normal);
      group.quaternion.setFromEuler(EULER.set(0, yaw, roll, 'YXZ')).premultiply(this.q);
    };
    if (this.dinghy.visible) {
      const h = story.stage === 'ida' ? story.holds[0] : null;
      if (h) {
        this.dinghy.userData.x = h.x;
        this.dinghy.userData.z = h.z;
      }
      drift(this.dinghy, (this.dinghy.userData.x as number) ?? L.IDA_START.x, (this.dinghy.userData.z as number) ?? L.IDA_START.z, 0.7 + Math.sin(uTime.value * 0.2) * 0.2, 0, 0.12);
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
/** Height of the hips over the feet when sitting, as `rideHip` in scripts/people.mjs. */
const RIDE_HIP = 0.62;
