/** The rest of the living world: gulls, dolphins that race the bow, and the Nordlys going by. */
import * as THREE from 'three/webgpu';
import { abs, instanceIndex, positionLocal, sin, vec3 } from 'three/tsl';
import type { Boat } from './boat';
import { assemble, instanced, paintMaterial, uTime, type Kit } from './kit';
import { depthAt, heightAt, shelterAt } from './layout';
import type { World } from './world';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Where the gulls circle: the harbour, the lighthouse, the skerries, and one flock that follows the boat. */
const FLOCKS: readonly { x: number; z: number; y: number; r: number }[] = [
  { x: 10, z: 190, y: 17, r: 34 }, { x: 470, z: -130, y: 31, r: 30 }, { x: -470, z: 20, y: 20, r: 42 }, { x: 0, z: 0, y: 9, r: 15 },
];
const PER_FLOCK = 6;

export class Life {
  private readonly gulls: THREE.InstancedMesh[];
  private readonly dolphins: THREE.InstancedMesh[];
  private readonly ship: THREE.Group;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly none = new THREE.Vector3(0, 0, 0);
  private readonly sample = { height: 0, normal: new THREE.Vector3(), foam: 0 };
  /** Seconds the dolphins have been alongside; negative when they are elsewhere. */
  private pod = -1;
  private readonly leaps = [0, 0, 0, 0].map((_, i) => ({ t: i * 0.48, x: 0, z: 0, yaw: 0, side: i % 2 ? 1 : -1, up: false, there: false, wakeT: 0 }));
  /** Seconds since the Nordlys left the southern horizon. */
  private voyage = 60;

  constructor(scene: THREE.Scene, kit: Kit, private readonly world: World, private readonly onLeap: (x: number, y: number, z: number) => void) {
    const wings = paintMaterial();
    const beat: N = sin(uTime.mul(7).add((instanceIndex as N).toFloat().mul(1.7)));
    // Beat for a while, then glide.
    const effort: N = sin(uTime.mul(0.7).add((instanceIndex as N).toFloat().mul(2.3))).mul(0.5).add(0.62).clamp(0.12, 1);
    wings.positionNode = positionLocal.add(vec3(0, (abs(positionLocal.x) as N).pow(1.25).mul(beat).mul(effort).mul(0.62), 0)) as N;
    this.gulls = instanced(kit.get('gull'), { ...world.skins, paint: wings }, FLOCKS.length * PER_FLOCK, 'gulls', false);
    this.dolphins = instanced(kit.get('dolphin'), world.skins, this.leaps.length, 'dolphins', false);
    this.ship = assemble(kit.get('coaster'), world.skins, 'nordlys', false);
    scene.add(...this.gulls, ...this.dolphins, this.ship);
    for (const mesh of this.dolphins) mesh.visible = false;
  }

  race(): void {
    this.pod = 0;
  }

  /** Exposed for automated checks: how many dolphins are currently leaping alongside. */
  get dolphinsActive(): number {
    return this.leaps.reduce((n, d) => n + (d.there ? 1 : 0), 0);
  }

  /** Nobody alongside: a new game, or back to the title. */
  settle(): void {
    this.pod = -1;
    for (const d of this.leaps) d.there = false;
  }

  /** 0 … 1: gulls within earshot. */
  gullsNear(eye: THREE.Vector3): number {
    const calm = 1 - this.world.now.sea * 0.6;
    return calm * (1 - this.world.dusk * 0.7) * Math.max(...FLOCKS.map((f, i) => (i === 3 ? 0.4 : Math.max(0, 1 - Math.hypot(eye.x - f.x, eye.z - f.z) / 150))));
  }

  update(dt: number, boat: Boat): void {
    const t = uTime.value, hull = boat.hull;
    FLOCKS.forEach((f, k) => {
      const follow = k === 3;
      const cx = follow ? hull.renderPosition.x : f.x, cz = follow ? hull.renderPosition.z : f.z;
      for (let i = 0; i < PER_FLOCK; i++) {
        const w = (0.16 + (i % 3) * 0.045) * (i % 2 ? 1 : -1), a = t * w + i * 1.9 + k;
        const r = f.r * (0.55 + ((i * 7) % 5) * 0.16) + Math.sin(t * 0.23 + i) * 4;
        const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
        const y = Math.max(heightAt(x, z), 0) + f.y + Math.sin(t * 0.5 + i * 2) * 2.4 + i * 0.7;
        const heading = Math.atan2(-Math.sin(a) * Math.sign(w), Math.cos(a) * Math.sign(w));
        this.e.set(0, heading, -0.35 * Math.sign(w));
        this.m.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e), this.one);
        for (const mesh of this.gulls) mesh.setMatrixAt(k * PER_FLOCK + i, this.m);
      }
    });
    for (const mesh of this.gulls) mesh.instanceMatrix.needsUpdate = true;
    this.leap(dt, boat);
    this.sail(dt);
  }

  /** Four of them, arcing out of the bow wave in turn, for as long as you keep your speed up in open water. */
  private leap(dt: number, boat: Boat): void {
    if (this.pod >= 0) this.pod += dt;
    if (this.pod > 38) this.pod = -1;
    const on = this.pod >= 0 || this.leaps.some((d) => d.there);
    for (const mesh of this.dolphins) mesh.visible = on;
    if (!on) return;
    const h = boat.hull, s = Math.sin(h.renderYaw), c = Math.cos(h.renderYaw);
    const px = h.renderPosition.x, pz = h.renderPosition.z;
    // Dolphins stay away in the worst of the storm (`sea >= 0.65`).
    const join = this.pod >= 0 && h.speed > 4 && shelterAt(px, pz) > 0.7 && this.world.now.sea < 0.65;
    this.leaps.forEach((d, i) => {
      d.t += dt;
      const span = 2.15 + (i % 3) * 0.25;
      const airFrac = 0.76;
      if (d.t > span) {
        d.t -= span;
        const side = i % 2 ? 1 : -1, out = 4.6 + (i % 2) * 1.4 + (i >> 1) * 1.8, ahead = 5.0 + (i % 3) * 2.6;
        d.side = side;
        d.x = px + s * ahead + c * side * out;
        d.z = pz + c * ahead - s * side * out;
        d.yaw = h.renderYaw;
        d.up = false;
        d.wakeT = 0;
        // Whoever is mid-arc finishes the leap, then they are gone.
        d.there = join && depthAt(d.x, d.z) > 3;
      }
      const pace = Math.max(5.5, h.speed * 1.04), k = d.t / span;
      // Gently stay aligned with the bow wave as the boat turns.
      d.yaw += Math.atan2(Math.sin(h.renderYaw - d.yaw), Math.cos(h.renderYaw - d.yaw)) * Math.min(1, dt * 2.8);
      d.x += Math.sin(d.yaw) * pace * dt;
      d.z += Math.cos(d.yaw) * pace * dt;
      const water = this.world.sea.sample(d.x, d.z, this.sample).height;
      let y = water - 1.3;
      let pitch = 0;
      let roll = 0;
      if (k <= airFrac) {
        const u = k / airFrac;
        const arc = Math.sin(u * Math.PI);
        y = water - 0.56 + arc * 1.62;
        // Follow the real tangent of the leap arc so they curve smoothly up, crest flat, and dive head-first back in.
        const vy = ((1.62 * Math.PI) / (span * airFrac)) * Math.cos(u * Math.PI);
        pitch = Math.max(-0.56, Math.min(0.56, Math.atan2(-vy, pace)));
        roll = arc * 0.14 * d.side;
      }
      const out = d.there && k <= airFrac && y > water - 0.08;
      if (out !== d.up) {
        d.up = out;
        this.onLeap(d.x, water, d.z);
        this.world.foam.splash(d.x, d.z, 1.9, 1.0);
        this.world.foam.splash(d.x - Math.sin(d.yaw) * 0.7, d.z - Math.cos(d.yaw) * 0.7, 1.2, 0.75);
      } else if (d.there && k > airFrac && k < airFrac + 0.14) {
        d.wakeT -= dt;
        if (d.wakeT <= 0) {
          d.wakeT = 0.09;
          this.world.foam.splash(d.x, d.z, 1.0, 0.45);
        }
      }
      this.e.set(pitch, d.yaw, roll);
      this.m.compose(this.p.set(d.x, y, d.z), this.q.setFromEuler(this.e), d.there ? this.one : this.none);
      for (const mesh of this.dolphins) mesh.setMatrixAt(i, this.m);
    });
    for (const mesh of this.dolphins) mesh.instanceMatrix.needsUpdate = true;
  }

  /** The Nordlys keeps her own timetable, up the east side and away. */
  private sail(dt: number): void {
    this.voyage = (this.voyage + dt) % 420;
    const z = 900 - this.voyage * 4.6, x = 640 + Math.sin(this.voyage * 0.008) * 60;
    const s = this.world.sea.sample(x, z, this.sample);
    this.ship.position.set(x, s.height * 0.35, z);
    this.ship.rotation.set(Math.sin(uTime.value * 0.5) * 0.02 * (1 + this.world.now.sea * 2), Math.PI, Math.sin(uTime.value * 0.42) * 0.03 * (1 + this.world.now.sea * 2));
  }
}
