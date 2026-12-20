import { MathUtils } from 'three/webgpu';
import type { StormFront } from './stormFront';

/** Local precipitation and surface fractions in [0,1]. Wind components are m/s, Y up. */
export interface StormWeather {
  rain: number;
  snow: number;
  wetness: number;
  cover: number;
  windX: number;
  windY: number;
  windZ: number;
  gust: number;
  tornado: number;
  cloudShadow: number;
  flash: number;
}
const smooth = MathUtils.smoothstep;
const slots = 40;

/** A short, world-space history of shower footprints. Moving into a dry street
 * must not carry a wet surface along with the player. Rewinding drops the history. */
export class StormSurface {
  private samples = Array.from({ length: slots }, () => ({
    time: -Infinity,
    cells: Array.from({ length: 3 }, () => ({ x: 0, z: 0, radius: 1, rain: 0, snow: 0 })),
  }));
  private next = 0;
  private last = -Infinity;
  private spin = { x: 0, y: 0, z: 0 };
  reset() {
    this.last = -Infinity;
    for (const s of this.samples) s.time = -Infinity;
  }
  record(f: StormFront) {
    if (f.time < this.last || f.time - this.last > 1) this.reset();
    if (f.time === this.last) this.next = (this.next + slots - 1) % slots;
    else if (f.time - this.last < 0.5) return;
    this.last = f.time;
    const s = this.samples[this.next];
    this.next = (this.next + 1) % slots;
    s.time = f.time;
    const size = f.controls.size.value;
    for (let i = 0; i < 3; i++) {
      const r = f.volumes[i].shower.value,
        cell = s.cells[i];
      cell.x = f.center.x + size * r.x;
      cell.z = f.center.z + size * r.y;
      cell.radius = size * r.z;
      cell.snow = r.w * f.ice.value;
      cell.rain = r.w - cell.snow;
    }
  }
  sample(f: StormFront, x: number, z: number, y: number, out: StormWeather): StormWeather {
    const water = f.precipitationAt(x, z, y);
    out.snow = water * f.ice.value;
    out.rain = water - out.snow;
    // A lingering footprint fades over 20 s in accelerated weather time.
    let cover = 0,
      wetness = 0;
    for (const s of this.samples) {
      const age = f.time - s.time;
      if (age <= 0 || age >= 20) continue;
      const remaining = 1 - smooth(age, 0, 20);
      for (const cell of s.cells) {
        const dx = x - cell.x,
          dz = z - cell.z;
        if (Math.abs(dx) > cell.radius || Math.abs(dz) > cell.radius) continue;
        const strength = remaining * (1 - smooth(Math.sqrt(dx * dx + dz * dz) / cell.radius, 0.15, 1));
        wetness = Math.max(wetness, cell.rain * strength);
        cover = Math.max(cover, cell.snow * strength);
      }
    }
    const ground = y === f.ground ? water : f.precipitationAt(x, z, f.ground);
    out.wetness = Math.max(wetness, ground * (1 - f.ice.value));
    out.cover = Math.max(cover, ground * f.ice.value);
    const speed = MathUtils.clamp(f.wind, 0, 3);
    const gust =
      0.5 +
      0.3 * Math.sin(x * 0.008 + z * 0.003 - f.time * 1.14) +
      0.2 * Math.sin(x * 0.019 - z * 0.013 - f.time * 0.61);
    const base = speed * (3.3 + 3.8 * gust);
    let wx = base,
      wz = base * 0.34,
      shade = 1;
    const size = f.controls.size.value;
    const dir = f.solarDirection;
    const px = (x - f.center.x) / size,
      pz = (z - f.center.z) / size,
      h = (y - f.center.y) / size;
    for (const v of f.volumes) {
      const r = v.shower.value;
      const dx = px - r.x,
        dz = pz - r.y,
        dist = Math.hypot(dx, dz);
      // Diverging wind under the downdraft peaks around the rain boundary.
      const edge = dist / r.z;
      const push =
        speed *
        r.w *
        5 *
        (1 - smooth(Math.abs(edge - 0.87), 0, 1.1)) *
        (1 - smooth(h, f.floor.value, v.activity.value.w));
      wx += (push * dx) / Math.max(0.04, dist);
      wz += (push * dz) / Math.max(0.04, dist);
      const height = v.center.value.y - h;
      if (dir.y > 0 && height > 0) {
        const k = height / Math.max(0.03, dir.y);
        const d =
          Math.hypot(px + dir.x * k - v.center.value.x, pz + dir.z * k - v.center.value.z) / v.extent.value.x;
        shade *= 1 - v.activity.value.x * (1 - smooth(d, 0.08, 0.46)) * smooth(dir.y, 0, 0.15);
      }
    }
    const spin = f.tornado.windAt(x, z, y, this.spin);
    out.windX = wx + spin.x;
    out.windZ = wz + spin.z;
    out.windY = spin.y;
    out.tornado = f.tornado.debrisAt(x, z, y);
    out.gust = Math.min(1, speed * gust * 0.65 + out.tornado);
    out.cloudShadow = MathUtils.clamp((1 - shade) * f.controls.shadow.value * f.controls.density.value, 0, 1);
    out.flash = f.flash / (1 + px * px + pz * pz + h * h);
    return out;
  }
}
