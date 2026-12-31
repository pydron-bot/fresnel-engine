/** Everything thrown into the air: spray, spindrift, rain, flares, smoke from the chimneys, and halos round lamps. */
import * as THREE from 'three/webgpu';
import { GLOW, GlowSprites, ParticleSystem, WeatherSystem } from 'fresnel-engine';
import type { GamePipeline } from 'fresnel-engine/webgpu';
import type { Boat } from './boat';
import { uTime } from './kit';
import { COTTAGES, heightAt } from './layout';
import type { Tier } from './tiers';
import { WIND } from './wind';
import type { Lamp, World } from './world';

interface Flare {
  x: number;
  z: number;
  age: number;
  y: number;
  lamp: Lamp;
}
const FLARE_SECONDS = 17;

export class Effects {
  readonly particles: ParticleSystem;
  readonly halos = new GlowSprites(220);
  readonly weather: WeatherSystem;
  private readonly flares: Flare[] = [];
  private readonly spray = { r: 1, g: 1, b: 1 };
  private readonly eye = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly sample = { height: 0, normal: new THREE.Vector3(), foam: 0 };
  private bow = 0;
  private boatRain = 0;
  private drift = 0;
  private smoke = 0;
  private readonly searchCones = [{
    x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1, range: 58, cosOuter: Math.cos(0.32), r: 0.92, g: 0.96, b: 1, strength: 1.0,
  }];

  constructor(private readonly scene: THREE.Scene, pipeline: GamePipeline, private readonly tier: Tier) {
    this.particles = new ParticleSystem(scene, tier.spray, 48);
    this.weather = new WeatherSystem(scene, tier.rain, 1, { rainStyle: 'fine', headlightCones: 1 });
    scene.add(this.halos.mesh);
    pipeline.hideFromPrePass(this.halos.mesh, this.weather.rainMesh, ...this.particles.meshes);
  }

  /** Water flung out at (x, z): a slam, a hit, somebody landing in the sea. */
  splash(x: number, y: number, z: number, strength: number, vx = 0, vz = 0): void {
    const n = Math.round((this.tier.name === 'phone' ? 9 : 18) * Math.min(1.6, strength));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, out = (1.4 + Math.random() * 3.4) * strength;
      this.particles.emit({
        x: x + Math.cos(a) * 0.8, y, z: z + Math.sin(a) * 0.8, vx: Math.cos(a) * out + vx * 0.5, vy: (2.4 + Math.random() * 3.6) * strength, vz: Math.sin(a) * out + vz * 0.5,
        gravity: 9.8, drag: 0.7, life: 0.7 + Math.random() * 0.7, sizeStart: 0.28, sizeEnd: 1.5 * strength, rgb: this.spray, alpha: 0.55, spinSpeed: 1.5,
      });
    }
  }

  /** A drop or two running off somebody. */
  drip(x: number, y: number, z: number): void {
    this.particles.emit({ x, y, z, vx: 0, vy: -0.2, vz: 0, gravity: 9.8, drag: 0.1, life: 0.5, sizeStart: 0.045, sizeEnd: 0.06, rgb: this.spray, alpha: 0.7, spinSpeed: 0 });
  }

  flare(world: World, x: number, z: number): void {
    const flare: Flare = { x, z, age: 0, y: 3, lamp: { position: new THREE.Vector3(x, 3, z), color: new THREE.Color(1, 0.16, 0.08), level: () => this.flareLevel(flare) * 7 } };
    this.flares.push(flare);
    world.lampSpots.unshift(flare.lamp);
  }
  private flareLevel(f: Flare): number {
    return THREE.MathUtils.smoothstep(f.age, 0, 0.4) * (1 - THREE.MathUtils.smoothstep(f.age, FLARE_SECONDS - 4, FLARE_SECONDS)) * (0.86 + Math.random() * 0.14);
  }

  update(dt: number, camera: THREE.PerspectiveCamera, world: World, boat: Boat, heightPx: number): void {
    camera.getWorldPosition(this.eye);
    const n = world.now;
    this.lightSpray(world);
    this.boatSpray(dt, boat, n.sea);
    this.boatRainSplashes(dt, boat, n.rain);
    this.spindrift(dt, world, n.sea);
    this.chimneys(dt, world);
    for (let i = this.flares.length - 1; i >= 0; i--) this.burn(this.flares[i], dt, world, i);
    const blow = 2 + n.sea * 9;
    this.particles.update(dt, WIND.x * blow * 0.5, WIND.z * blow * 0.5);
    this.weather.drive({ rain: n.rain, snow: 0, wetness: 0, cover: 0 });
    const sl = boat.searchlight;
    if (sl.on > 0.02 && n.rain > 0.02) {
      const c0 = this.searchCones[0];
      c0.x = sl.at.x; c0.y = sl.at.y; c0.z = sl.at.z;
      c0.dx = sl.dir.x; c0.dy = sl.dir.y; c0.dz = sl.dir.z;
      c0.strength = sl.on * 1.15;
      this.weather.setHeadlightCones(this.searchCones, { gain: Math.min(1, 0.35 + world.dusk * 0.85), fog: n.rain * 0.45 });
    } else {
      this.weather.setHeadlightCones([], { gain: 0 });
    }
    this.weather.update(dt, this.eye, WIND.x * blow, WIND.z * blow, { night: world.dusk, heightPx, fovDeg: camera.fov });
    this.glow(world, boat);
  }

  /** Spray is as bright as what falls on it. */
  private lightSpray(world: World): void {
    const s = world.sky, k = 0.5 + 0.5 * Math.min(1, s.sun.intensity * 0.3);
    const lit = 0.09 + (1 - world.dusk) * 0.5;
    this.spray.r = s.skyHorizon.r * k + lit * 0.9;
    this.spray.g = s.skyHorizon.g * k + lit * 0.96;
    this.spray.b = s.skyHorizon.b * k + lit;
    const top = Math.max(this.spray.r, this.spray.g, this.spray.b, 1);
    this.spray.r /= top;
    this.spray.g /= top;
    this.spray.b /= top;
  }

  private boatSpray(dt: number, boat: Boat, sea: number): void {
    const h = boat.hull;
    const pace = Math.max(0, h.speed / h.spec.topSpeed);
    if (h.wet < 0.12 || pace < 0.2) return;
    this.bow += dt * pace * (this.tier.name === 'phone' ? 34 : 74) * (0.6 + sea);
    const s = Math.sin(h.renderYaw), c = Math.cos(h.renderYaw);
    while (this.bow > 1) {
      this.bow--;
      const side = Math.random() < 0.5 ? -1 : 1, along = 0.6 + Math.random() * 2.4;
      h.toWorld(this.v.set(side * 1.45, 0.05, along), this.v);
      const out = side * (1.6 + Math.random() * 2.6) * pace;
      this.particles.emit({
        x: this.v.x, y: this.v.y, z: this.v.z, vx: s * h.speed * 0.55 + c * out, vy: (0.9 + Math.random() * 2.3) * pace, vz: c * h.speed * 0.55 - s * out,
        gravity: 8.5, drag: 1, life: 0.42 + Math.random() * 0.4, sizeStart: 0.18, sizeEnd: 0.95, rgb: this.spray, alpha: 0.42, spinSpeed: 1.2,
      });
    }
  }

  /** Crisp rain splashes kicking off the cabin roof, side tubes, and deck. */
  private boatRainSplashes(dt: number, boat: Boat, rain: number): void {
    if (rain < 0.08) return;
    this.boatRain += dt * rain * (this.tier.name === 'phone' ? 22 : 62);
    const h = boat.hull;
    while (this.boatRain > 1) {
      this.boatRain--;
      const spot = Math.random();
      if (spot < 0.32) {
        // Cabin roof.
        this.v.set((Math.random() - 0.5) * 1.4, 2.52, 0.3 + Math.random() * 1.15);
      } else if (spot < 0.68) {
        // Inflatable side tubes.
        const side = Math.random() < 0.5 ? -1 : 1;
        this.v.set(side * (1.28 + Math.random() * 0.2), 0.92, -2.5 + Math.random() * 4.8);
      } else {
        // Foredeck and aft deck.
        this.v.set((Math.random() - 0.5) * 1.6, 0.98, -2.5 + Math.random() * 1.5);
      }
      boat.root.localToWorld(this.v);
      const a = Math.random() * Math.PI * 2;
      const out = 0.25 + Math.random() * 0.7;
      this.particles.emit({
        x: this.v.x, y: this.v.y, z: this.v.z,
        vx: h.velocity.x * 0.35 + Math.cos(a) * out, vy: 0.75 + Math.random() * 1.1, vz: h.velocity.z * 0.35 + Math.sin(a) * out,
        gravity: 7.5, drag: 0.8, life: 0.16 + Math.random() * 0.14, sizeStart: 0.07, sizeEnd: 0.24, rgb: this.spray, alpha: 0.52 * rain, spinSpeed: 2,
      });
    }
  }

  /** Tops of the waves torn off by the wind. */
  private spindrift(dt: number, world: World, sea: number): void {
    if (sea < 0.55) return;
    this.drift += dt * (sea - 0.5) * (this.tier.name === 'phone' ? 16 : 46);
    while (this.drift > 1) {
      this.drift--;
      const a = Math.random() * Math.PI * 2, r = 9 + Math.random() * 46;
      const x = this.eye.x + Math.cos(a) * r, z = this.eye.z + Math.sin(a) * r;
      const s = world.sea.sample(x, z, this.sample);
      if (s.foam < 0.35 || heightAt(x, z) > -1.5) continue;
      this.particles.emit({
        x, y: s.height + 0.15, z, vx: WIND.x * (5 + Math.random() * 6) * sea, vy: 0.7 + Math.random(), vz: WIND.z * (5 + Math.random() * 6) * sea,
        gravity: 3, drag: 0.4, life: 0.8 + Math.random() * 0.8, sizeStart: 0.5, sizeEnd: 2.6, rgb: this.spray, alpha: 0.2 * sea, spinSpeed: 0.6,
      });
    }
  }

  private chimneys(dt: number, world: World): void {
    this.smoke += dt * 1.6;
    if (this.smoke < 1) return;
    this.smoke = 0;
    const c = COTTAGES[Math.floor(Math.random() * COTTAGES.length)];
    if (Math.hypot(c.x - this.eye.x, c.z - this.eye.z) > 220) return;
    const grey = 0.05 + (1 - world.dusk) * 0.4;
    const y = heightAt(c.x, c.z) + 7.2;
    for (let i = 0; i < 2; i++) {
      this.particles.emit({ x: c.x + Math.random() * 0.4, y: y + i * 0.5, z: c.z, vx: WIND.x * 0.8, vy: 1.1, vz: WIND.z * 0.8, gravity: -0.12, drag: 0.4, life: 4.5, sizeStart: 0.5, sizeEnd: 3.4, rgb: { r: grey, g: grey, b: grey * 1.04 }, alpha: 0.2, spinSpeed: 0.3 });
    }
  }

  /** Up on a thread of sparks, then down slowly under its parachute. */
  private burn(f: Flare, dt: number, world: World, i: number): void {
    f.age += dt;
    const up = Math.min(1, f.age / 1.6);
    f.y = 3 + 74 * (1 - (1 - up) ** 2) - Math.max(0, f.age - 1.6) * 2.6;
    f.x += WIND.x * dt * (f.age > 1.6 ? 3 : 1);
    f.z += WIND.z * dt * (f.age > 1.6 ? 3 : 1);
    f.lamp.position.set(f.x, f.y, f.z);
    if (Math.random() < dt * (up < 1 ? 60 : 12)) {
      this.particles.emit({ x: f.x, y: f.y, z: f.z, vy: -1.5, gravity: 1.5, drag: 0.5, life: 1.1, sizeStart: 0.7, sizeEnd: 0.1, colorStart: 0xffb090, colorEnd: 0xff2a10, alpha: 0.9, additive: true });
      this.particles.emit({ x: f.x, y: f.y + 1, z: f.z, vy: 1, drag: 0.3, life: 3.4, sizeStart: 0.8, sizeEnd: 4.4, rgb: { r: 0.42, g: 0.13, b: 0.11 }, alpha: 0.2 });
    }
    if (f.age < FLARE_SECONDS) return;
    this.flares.splice(i, 1);
    const at = world.lampSpots.indexOf(f.lamp);
    if (at >= 0) world.lampSpots.splice(at, 1);
  }

  /** Halos: the wet air round every lamp near enough to have one. */
  private glow(world: World, boat: Boat): void {
    const g = this.halos;
    g.begin();
    g.setEye(this.eye.x, this.eye.y, this.eye.z);
    const thick = 0.5 + world.now.rain * 0.7;
    for (const l of world.lampSpots) {
      const p = l.position, d = p.distanceTo(this.eye);
      if (d > 620) continue;
      const k = l.level() * Math.max(world.dusk, l.level() > 3 ? 0.5 : 0) * thick;
      if (k < 0.02) continue;
      const size = (2.6 + d * 0.016) * (l.level() > 3 ? 4 : 1);
      g.addFacing(p.x, p.y, p.z, 0, size, size, l.color.r * k * 0.55, l.color.g * k * 0.55, l.color.b * k * 0.55, GLOW.disc, 'both');
    }
    // The big light, and the flash when the beam comes round to you.
    const top = world.lightAt, dx = this.eye.x - top.x, dz = this.eye.z - top.z, far = Math.hypot(dx, dz);
    const toward = (Math.sin(world.beamYaw) * dx + Math.cos(world.beamYaw) * dz) / Math.max(1, far);
    const flash = Math.max(0, toward) ** 90;
    const lit = world.lightLevel * (0.25 + world.dusk * 0.75);
    if (lit > 0.01) {
      const size = 5 + far * 0.035 + flash * (16 + far * 0.07);
      const k = lit * (0.4 + flash * 1.6);
      g.addFacing(top.x, top.y, top.z, 0, size, size, k, k * 0.86, k * 0.6, GLOW.disc, 'both');
    }
    const s = boat.searchlight;
    if (s.on > 0.02) {
      this.v.subVectors(this.eye, s.at).normalize();
      const face = Math.max(0, this.v.dot(s.dir)) ** 6;
      const size = 0.9 + face * 4;
      g.addFacing(s.at.x, s.at.y, s.at.z, 0, size, size, s.on * (0.3 + face), s.on * (0.28 + face * 0.95), s.on * (0.22 + face * 0.8), GLOW.disc, 'both');
    }
    // Her navigation lights and the blue lamp.
    const blink = uTime.value % 1.1 < 0.12 || (uTime.value % 1.1 > 0.22 && uTime.value % 1.1 < 0.34);
    for (const [x, y, z, r, gr, b] of NAV) {
      boat.root.localToWorld(this.v.set(x, y, z));
      const isNav = Math.abs(x) > 0.8;
      const k = (b > 1 ? (blink ? 1.3 : 0) : isNav ? 0.86 : 0.62) * (0.25 + world.dusk * 0.75);
      const size = isNav ? 0.72 + k * 0.62 : 0.55 + k;
      if (k > 0.02) g.addFacing(this.v.x, this.v.y, this.v.z, 0, size, size, r * k, gr * k, b * k, GLOW.disc, 'both');
    }
    g.end();
  }

  dispose(): void {
    this.particles.dispose();
    this.halos.dispose();
    this.weather.dispose();
    this.scene.remove(this.halos.mesh);
  }
}

/** Boat space, then colour. */
const NAV: readonly [number, number, number, number, number, number][] = [
  [1.12, 2.42, 0.82, 1, 0.06, 0.04], [-1.12, 2.42, 0.82, 0.04, 1, 0.22], [0, 4.1, -2.5, 1, 0.94, 0.8], [0.5, 2.6, 0.7, 0.15, 0.4, 1.2],
];
