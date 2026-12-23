import * as THREE from 'three/webgpu';
import { WeatherSound } from '../../src/audio/weatherSound';
import type { AudioBus } from '../../src/core/audio';
import { StormFront } from '../../src/webgpu/sky/stormFront';

type Weather = ReturnType<StormFront['weatherAt']>;
type Car = { vx: number; vz: number; airborne: boolean; vy: number; yawRate: number; heading: number };

export function localStormMode(q: URLSearchParams) {
  // Keep dedicated benchmark, Bay and roadmap routes deterministic.
  if (q.has('bench') || q.get('bay') === '1' || q.get('roadmap') === '1' || q.get('afterhours') === '1')
    return null;
  return q.get('tornado') === '1' ? 'tornado' : q.get('storm') === '1' ? 'storm' : null;
}

/** The loose-ground sampler already accounts for snow and mud on unpaved routes. */
export function stormGrip(w: Weather, base?: { grip: number; top: number }) {
  const snow = base ? 0 : w.cover;
  return { grip: (base?.grip ?? 1) * (1 - w.wetness * 0.22 - snow * 0.34), top: base?.top ?? 1 };
}

/** Bounded crosswind force in the vehicle frame. A parked car holds against ordinary gusts. */
export function windForce(car: Car, w: Pick<Weather, 'windX' | 'windY' | 'windZ' | 'tornado'>, dt: number) {
  const speed = Math.hypot(car.vx, car.vz);
  const moving = Math.min(1, speed / 9);
  const k = car.airborne ? 1 : Math.max(moving, w.tornado);
  if (!k) return;
  const side = w.windX * Math.cos(car.heading) - w.windZ * Math.sin(car.heading);
  const impulse = Math.min(0.24, 0.026 + 0.002 * Math.abs(side) + 0.15 * w.tornado) * k * dt;
  car.vx += w.windX * impulse;
  car.vz += w.windZ * impulse;
  car.yawRate += Math.max(-0.55, Math.min(0.55, side * (0.005 + 0.02 * w.tornado))) * k * dt;
  if (car.airborne) car.vy += Math.min(6, Math.max(0, w.windY) * 0.3) * dt;
}

/** A fixed world-space route. The first pass sweeps the avenue, then rain follows the funnel.
 * One full turn matches the 90 s convective cycle. Driving away leaves the road wet behind you. */
export class CurbsideStorm {
  readonly front: StormFront;
  readonly sample: Weather;
  private readonly contact: Weather;
  private readonly path: THREE.CatmullRomCurve3;
  private sound?: WeatherSound;
  private flashing = false;
  private readonly point = new THREE.Vector3();

  constructor(q: URLSearchParams, phone: boolean, tornado: boolean, origin: { x: number; z: number }) {
    const size = 245;
    const f = (this.front = new StormFront({
      shape: tornado ? 'supercell' : 'anvil',
      seed: 18,
      size,
      center: new THREE.Vector3(origin.x, 130, origin.z - 140),
      quality: phone ? 'phone' : 'balanced',
    }));
    f.autoAdvance = false;
    f.tornado.enabled = tornado;
    f.tornado.persistent = tornado;
    f.lightning =
      q.get('lightning') === '1' && !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    f.snowFraction = q.get('rain') === 'snow' ? 1 : 0;
    f.humidity = 0.93;
    f.wind = 1;
    f.advance(0);
    const point = (x: number, z: number) => new THREE.Vector3(origin.x + x, 130, origin.z + z);
    const firstX = tornado ? f.center.x - f.tornado.x + 3 : -10;
    const firstZ = tornado ? f.center.z - f.tornado.z - 126 : -116;
    // Fifteen waypoints, six seconds apart. The path is anchored once at launch.
    this.path = new THREE.CatmullRomCurve3(
      [
        point(firstX, firstZ),
        tornado ? point(firstX + 1, firstZ + 43) : point(-10, -78),
        tornado ? point(firstX - 2, -30) : point(-14, -42),
        point(-20, -8),
        point(-61, 66),
        point(-82, 162),
        point(-136, 228),
        point(-235, 272),
        point(-307, 208),
        point(-365, 108),
        point(-330, -32),
        point(-274, -154),
        point(-164, -237),
        point(-45, -245),
        point(firstX - 4, firstZ - 61),
      ],
      true,
      'catmullrom',
      0.45,
    );
    this.seek(0);
    this.sample = f.weatherAt(origin.x, origin.z);
    this.contact = f.weatherAt(origin.x, origin.z);
  }
  seek(time: number) {
    if (!Number.isFinite(time)) return;
    const f = this.front;
    f.time = Math.max(0, time);
    f.center.copy(this.path.getPoint((f.time % 90) / 90, this.point));
    f.advance(0);
  }
  step(dt: number, x: number, z: number) {
    this.seek(this.front.time + dt);
    this.front.weatherAt(x, z, this.front.ground, this.sample);
  }
  road(x: number, z: number) {
    return this.front.weatherAt(x, z, this.front.ground, this.contact);
  }
  audio(bus: AudioBus, dt: number, x: number, z: number) {
    const f = this.front,
      w = this.sample;
    if (!this.sound && bus.context && bus.output) this.sound = new WeatherSound(bus.context, bus.output);
    if (this.sound && bus.isEnabled) {
      this.sound.setVolume(dt > 0 ? 1 : 0);
      this.sound.rain = w.rain;
      this.sound.wind = Math.min(2, Math.hypot(w.windX, w.windZ) / 6);
      this.sound.update(dt);
      if (dt > 0 && f.flash > 0 && !this.flashing) {
        const cell = f.cells.find((c) => c.flash > 0);
        if (cell) {
          const size = f.controls.size.value;
          this.sound.thunder(
            Math.hypot(x - f.center.x - size * cell.x, z - f.center.z - size * cell.z, f.center.y + size * cell.y),
          );
        }
      }
    }
    this.flashing = f.flash > 0;
  }
  dispose() {
    this.sound?.dispose();
    this.front.dispose();
  }
}
