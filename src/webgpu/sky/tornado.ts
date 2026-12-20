import { MathUtils, Vector4 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { StormFront } from './stormFront';

const smooth = MathUtils.smoothstep;

/**
 * One rotating updraft attached to the main cell's inflow side. All world distances
 * are metres. Use the extra wind as an input to drag or debris, never as an impulse.
 */
export class Tornado {
  enabled = false;
  /** Maintain the funnel even as the other cells cycle. */
  persistent = false;
  strength = 1;
  /** World-space centre of the damage track and radius of peak rotational wind. */
  x = 0;
  z = 0;
  radius = 0;
  height = 0;
  intensity = 0;
  private ground = 0;
  private scale = 1;
  /** @internal Normalised foot xz, core radius and intensity. */
  readonly foot = uniform(new Vector4(0, 0, 0.023, 0));
  /** @internal Displacement from foot to cloud in xz followed by mid-height bend in xz. */
  readonly lean = uniform(new Vector4(0, 0, 0, 0));
  /** @internal Vertical extent in front coordinates. */
  readonly span = uniform(1);

  /** Called after the storm updates its cell volumes, including on a seek. */
  update(front: StormFront): void {
    const main = front.cells[0];
    const phase = main.phase;
    const life = this.persistent
      ? smooth(main.growth, 0.05, 0.3)
      : smooth(phase, 0.29, 0.41) * (1 - smooth(phase, 0.65, 0.78)) * smooth(main.growth, 0.27, 0.69);
    const power = Number.isFinite(this.strength) ? MathUtils.clamp(this.strength, 0, 1) : 0;
    const scale = Math.max(1, front.controls.size.value);
    this.scale = scale;
    this.ground = front.ground;
    const span = front.volumes[0].activity.value.w - front.floor.value;
    this.height = Math.max(0, span) * scale;
    this.intensity = this.enabled && span > 0 ? life * power : 0;
    const angle = phase * Math.PI * 2;
    const px = main.x - 0.19 + 0.018 * Math.sin(3 * angle);
    const pz = main.z + 0.13 + 0.024 * Math.cos(2 * angle);
    this.x = front.center.x + scale * px;
    this.z = front.center.z + scale * pz;
    const core = 0.023 * (0.55 + 0.45 * this.intensity);
    this.radius = core * scale;
    this.foot.value.set(px, pz, core, this.intensity);
    this.lean.value.set(
      main.x - 0.06 - px,
      main.z + 0.045 - pz,
      -0.031 + 0.012 * Math.sin(5 * angle),
      0.012 * Math.cos(4 * angle),
    );
    this.span.value = Math.max(0.0001, span);
  }

  /** Vortex increment in m/s. Positive Y lifts particles, the horizontal field spirals inward. */
  windAt(x: number, z: number, y = this.ground, out = { x: 0, y: 0, z: 0 }) {
    out.x = out.y = out.z = 0;
    if (!this.intensity || y < this.ground || y >= this.ground + this.height) return out;
    const h = (y - this.ground) / this.height;
    const bend = 4 * h * (1 - h);
    const a = this.lean.value;
    const dx = x - this.x - this.scale * (a.x * h + a.z * bend);
    const dz = z - this.z - this.scale * (a.y * h + a.w * bend);
    // Use the same curved axis and flaring core as the density shader.
    const radius = this.radius * (1 + 0.22 * h + 8 * h ** 4);
    const d = Math.hypot(dx, dz) / radius;
    if (d >= 7) return out;
    const fade = this.intensity * (1 - smooth(d, 3, 7)) * (1 - smooth(h, 0.72, 1));
    // A smoothed Rankine vortex is finite on-axis and decays as 1/r.
    const circulation = (2 * fade) / (radius * (1 + d * d));
    const inflow = 18 * (1 - h);
    out.x = (-55 * dz - inflow * dx) * circulation;
    out.z = (55 * dx - inflow * dz) * circulation;
    out.y = (28 * fade) / (1 + 0.75 * d * d);
    return out;
  }

  /** Normalised debris pickup at the dusty foot. */
  debrisAt(x: number, z: number, y = this.ground): number {
    if (!this.intensity || y < this.ground || y >= this.ground + 0.2 * this.height) return 0;
    const h = (y - this.ground) / this.height;
    const a = this.lean.value;
    const bend = 4 * h * (1 - h);
    const dx = x - this.x - this.scale * (a.x * h + a.z * bend);
    const dz = z - this.z - this.scale * (a.y * h + a.w * bend);
    const r = Math.hypot(dx, dz) / this.radius;
    return this.intensity * (1 - smooth(h, 0.04, 0.2)) * (1 - smooth(r, 1, 3.6));
  }
}
