import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { CloudFormation, type CloudShape, type CloudFormationOptions } from './formation';
import { Tornado } from './tornado';
import { StormBudget } from './stormBudget';
import { StormSurface, type StormWeather } from './stormWeather';
import { StormModel, type StormCellState } from './stormModel';

/** A moving cloud bank. Centres are in metres, model and shader coordinates in hero cube widths. */
export class StormFront extends CloudFormation {
  /** The two flanking cells share the main march. Smaller cells need fewer light voxels. */
  readonly companions: readonly [CloudFormation, CloudFormation];
  private model: StormModel;
  private state: readonly StormCellState[];
  get cells() {
    return this.state;
  }
  readonly tornado = new Tornado();
  readonly budget = new StormBudget();
  readonly stepScale = uniform(1);
  readonly ice = uniform(0);
  readonly solarDirection = new THREE.Vector3(0, 1, 0);
  private readonly surface = new StormSurface();
  adaptive = true;
  private lastLighting = -Infinity;
  snowFraction = 0;
  time = 0;
  autoAdvance = true;
  wind = 1;
  humidity = 0.8;
  precipitation = 1;
  lightning = false;
  /** Lower boundary of the rain volume in world metres. Terrain also clips the view rays. */
  ground = 0;
  /** Optional live WeatherCycle or interpolated zone snapshot. A wet spell feeds the front. */
  weather?: { readonly rain: number; readonly snow?: number };
  /** @internal Bound once by the shader, refreshed without allocations on each update. */
  readonly volumes = [0, 1, 2].map(() => ({
    center: uniform(new THREE.Vector3()),
    extent: uniform(new THREE.Vector3()),
    // xy ground footprint (xz), z radius, w intensity.
    shower: uniform(new THREE.Vector4()),
    // growth, flash, external sun transmission, rain ceiling.
    activity: uniform(new THREE.Vector4()),
  }));
  readonly floor = uniform(0);
  readonly clock = uniform(0);
  flash = 0;
  constructor(options: CloudFormationOptions = {}) {
    super({ shape: 'anvil', ...options });
    const quality = this.quality === 'fine' ? 'balanced' : 'phone';
    this.companions = [
      new CloudFormation({ shape: 'cumulus', seed: this.seed ^ 0x19375, quality }),
      new CloudFormation({ shape: 'cumulus', seed: this.seed ^ 0xa9f40, quality }),
    ];
    this.model = new StormModel(this.seed);
    this.state = this.model.sample(0, this.humidity, this.wind);
    this.advance(0);
  }
  override regenerate(shape: CloudShape, seed: number) {
    const changed = this.seed !== seed >>> 0;
    super.regenerate(shape, seed);
    this.surface.reset();
    this.lastLighting = -Infinity;
    if (changed) {
      this.model = new StormModel(this.seed);
      this.companions[0].regenerate('cumulus', this.seed ^ 0x19375);
      this.companions[1].regenerate('cumulus', this.seed ^ 0xa9f40);
    }
    this.advance(0);
  }
  /** GameSky calls this before sampling local weather. Use dt=0 after seeking. */
  advance(dt: number) {
    if (this.autoAdvance) this.time += Math.max(0, dt);
    const snow = this.weather?.snow ?? 0;
    const forcing = this.weather ? THREE.MathUtils.clamp(this.weather.rain + snow, 0, 1) : 1;
    this.ice.value = THREE.MathUtils.clamp(
      snow > 0 ? snow / (snow + this.weather!.rain) : this.snowFraction,
      0,
      1,
    );
    this.stepScale.value = this.adaptive ? this.budget.samples : 1;
    const wet = this.weather ? 0.3 + this.humidity * 0.8 * forcing : this.humidity;
    this.state = this.model.sample(this.time, wet, this.wind);
    this.clock.value = this.time;
    this.controls.time.value = this.time * this.wind;
    this.floor.value = (this.ground - this.center.y) / Math.max(1, this.controls.size.value);
    this.flash = 0;
    for (let i = 0; i < 3; i++) {
      const cell = this.state[i],
        binding = this.volumes[i];
      if (i === 0 && this.tornado.enabled && this.tornado.persistent)
        cell.growth = Math.max(cell.growth, 0.84 * THREE.MathUtils.smoothstep(wet, 0, 0.7));
      const width = cell.size * (0.73 + 0.27 * cell.growth);
      const height = cell.size * (0.33 + 0.67 * cell.growth);
      const base = cell.y - 0.35 * cell.size;
      binding.center.value.set(cell.x, base + 0.35 * height, cell.z);
      binding.extent.value.set(width, height, width);
      const flash = this.lightning ? cell.flash : 0;
      this.flash = Math.max(this.flash, flash);
      binding.activity.value.set(cell.growth, flash, 1, base + 0.16 * height);
      binding.shower.value.set(
        cell.rainX,
        cell.rainZ,
        cell.rainRadius,
        THREE.MathUtils.clamp(this.precipitation * cell.rain * forcing, 0, 1),
      );
    }
    this.tornado.update(this);
    this.surface.record(this);
  }
  /** Wind, gusts, precipitation and lingering surface conditions at one world point. */
  weatherAt(x: number, z: number, y = this.ground, out = {} as StormWeather): StormWeather {
    return this.surface.sample(this, x, z, y, out);
  }
  /** Rain fraction at a point in the scene, accounting for fall height and wind shear. */
  rainAt(x: number, z: number, y = this.ground): number {
    return this.precipitationAt(x, z, y) * (1 - this.ice.value);
  }
  /** Combined water equivalent (rain plus snow). */
  precipitationAt(x: number, z: number, y = this.ground) {
    const width = Math.max(1, this.controls.size.value);
    const px = (x - this.center.x) / width,
      pz = (z - this.center.z) / width,
      h = (y - this.center.y) / width;
    if (h < this.floor.value) return 0;
    let dry = 1;
    for (const v of this.volumes) {
      const { x, z } = v.center.value,
        r = v.shower.value,
        top = v.activity.value.w;
      if (h >= top || r.w <= 0) continue;
      const u = (h - this.floor.value) / Math.max(0.001, top - this.floor.value);
      const dist =
        Math.hypot(px - THREE.MathUtils.lerp(r.x, x, u), pz - THREE.MathUtils.lerp(r.y, z, u)) /
        Math.max(0.001, r.z);
      dry *=
        1 - r.w * (1 - THREE.MathUtils.smoothstep(dist, 0.15, 1)) * (1 - THREE.MathUtils.smoothstep(u, 0.76, 1));
    }
    return 1 - dry;
  }
  /** Directional overlap between cells attenuates sunlight without a second march per sample. */
  override illuminate(direction: THREE.Vector3): boolean {
    this.solarDirection.copy(direction);
    let updated = false;
    if (
      !this.adaptive ||
      this.time <= this.lastLighting ||
      this.time - this.lastLighting >= this.budget.lightingInterval
    ) {
      this.lastLighting = this.time;
      updated = super.illuminate(direction);
      for (const cloud of this.companions) updated = cloud.illuminate(direction) || updated;
    }
    for (const cell of this.volumes) {
      let transmission = 1;
      for (const other of this.volumes) {
        if (other === cell) continue;
        const a = other.center.value,
          b = cell.center.value;
        const dx = a.x - b.x,
          dy = a.y - b.y,
          dz = a.z - b.z;
        const along = dx * direction.x + dy * direction.y + dz * direction.z;
        if (along <= 0) continue;
        const lateral = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - along * along));
        const width = 0.45 * other.extent.value.x + 0.32 * cell.extent.value.x;
        transmission *=
          1 -
          0.77 *
            other.activity.value.x *
            (1 - THREE.MathUtils.smoothstep(lateral, 0, width)) *
            THREE.MathUtils.smoothstep(along, 0, 0.3);
      }
      cell.activity.value.z = transmission;
    }
    return updated;
  }
  override dispose() {
    for (const cloud of this.companions) cloud.dispose();
    super.dispose();
  }
}
