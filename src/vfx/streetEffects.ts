/**
 * The original Curbside's shared one-shot effects (`render/effects.ts` `sparks`, `dustRing`, `puff`, and the debris
 * chips' `throw`) on Fresnel's pooled particles and debris: what knocked-over furniture, snapped poles and wall
 * breaches emit. Same counts, speeds, lifetimes and sizes as the original; the pools are Fresnel's
 * (`ParticleSystem`: soft smoke and additive glow, one draw each; `DebrisSystem`: one draw), so nothing here adds a
 * draw call.
 */
import type { ParticleSystem } from './particles';
import type { DebrisSystem } from '../physics/debris';

/** Linear colour. */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface StreetEffects {
  /** `count` sparks at (x, y, z), `lo`..`hi` m/s, fanned round (dirX, dirZ) (any way when it's zero). */
  sparks(x: number, y: number, z: number, count: number, lo: number, hi: number, dirX: number, dirZ: number): void;
  /** A ring of low dust spreading from (x, z) (someone hitting the ground, a landing). */
  dustRing(x: number, z: number, count: number, radius: number, speed: number): void;
  /**
   * One soft puff (original `Effects.puff`): grey `shade`, `size0`→`size1` m, peak `alpha`, moving (vx, vy, vz),
   * `life` s (±20%), drag 2; `rgb` replaces the shade's grey (a tinted puff: water, brick dust).
   */
  puff(x: number, y: number, z: number, shade: number, size0: number, size1: number, alpha: number, vx?: number, vy?: number, vz?: number, life?: number, rgb?: Rgb): void;
  /** A debris chip (no physics but its own bounce): size (sx, sy, sz) m, colour, life `lifeMin`..`lifeMax` s. */
  chip(x: number, y: number, z: number, vx: number, vy: number, vz: number, sx: number, sy: number, sz: number, rgb: Rgb, lifeMin: number, lifeMax: number): void;
  /** The breeze the smoke drifts on, m/s. */
  readonly windX: number;
  readonly windZ: number;
}

/** The original puff's colour for a grey `shade` (`r = shade·1.06`, `b = shade·0.9`). */
export function puffShade(shade: number, out: Rgb): Rgb {
  out.r = shade * 1.06;
  out.g = shade;
  out.b = shade * 0.9;
  return out;
}

/** `StreetEffects` on a `ParticleSystem` (and a `DebrisSystem` for chips). */
export class ParticleStreetEffects implements StreetEffects {
  windX = 0;
  windZ = 0;
  private readonly grey: Rgb = { r: 0, g: 0, b: 0 };

  constructor(
    private readonly particles: ParticleSystem,
    private readonly debris: DebrisSystem | null = null,
    /** Share of the sparks and puffs emitted (a phone's smaller pools). */
    private readonly scale = 1,
  ) {}

  sparks(x: number, y: number, z: number, count: number, lo: number, hi: number, dirX: number, dirZ: number): void {
    const dl = Math.hypot(dirX, dirZ);
    const n = Math.max(1, Math.round(count * this.scale));
    for (let k = 0; k < n; k++) {
      let a = Math.random() * Math.PI * 2;
      if (dl > 0) a = Math.atan2(dirZ, dirX) + (Math.random() - 0.5) * 2.2;
      const sp = lo + Math.random() * (hi - lo);
      const up = 0.15 + Math.random() * 0.6;
      this.particles.emit({
        x, y, z,
        vx: Math.cos(a) * sp, vy: sp * up, vz: Math.sin(a) * sp,
        gravity: -22, drag: 1.2,
        life: 0.22 + Math.random() * 0.4,
        sizeStart: 0.1 + Math.random() * 0.06, sizeEnd: 0.06,
        colorStart: 0xfff1c4, colorEnd: 0xff8a2a,
        additive: true,
      });
    }
  }

  dustRing(x: number, z: number, count: number, radius: number, speed: number): void {
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 + Math.random() * 0.5;
      this.puff(x + Math.cos(a) * radius, 0.3, z + Math.sin(a) * radius, 0.55, 0.5, 1.6, 0.45, Math.cos(a) * speed, 0.3, Math.sin(a) * speed, 0.7);
    }
  }

  puff(x: number, y: number, z: number, shade: number, size0: number, size1: number, alpha: number, vx = 0, vy = 0.4, vz = 0, life = 0.9, rgb?: Rgb): void {
    if (this.scale < 1 && Math.random() > this.scale) return;
    this.particles.emit({
      x, y, z,
      vx: vx + (Math.random() - 0.5) * 0.5, vy, vz: vz + (Math.random() - 0.5) * 0.5,
      gravity: 0, drag: 2,
      life: life * (0.8 + Math.random() * 0.4),
      sizeStart: size0, sizeEnd: size1,
      rgb: rgb ?? puffShade(shade, this.grey),
      alpha,
    });
  }

  chip(x: number, y: number, z: number, vx: number, vy: number, vz: number, sx: number, sy: number, sz: number, rgb: Rgb, lifeMin: number, lifeMax: number): void {
    this.debris?.throwChunk(x, y, z, vx, vy, vz, sx, sy, sz, rgb, lifeMin, lifeMax);
  }
}
