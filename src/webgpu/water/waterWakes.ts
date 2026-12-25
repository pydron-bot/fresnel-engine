/**
 * What anything moving through shallow or open water leaves on it (`WaterWakes`), over a {@link FoamField}:
 *
 *  - wheels at the water's edge throw sheets of spray sideways and back and leave a broken track of foam behind each
 *    tyre, more with speed and depth; only the wheels that stand in water do anything;
 *  - where the water reaches the body, the nose pushes a bow wave, two arms of foam run off it in a V and the churned
 *    water behind closes slowly: patches laid along the path really driven, so a turn bends the wake;
 *  - standing still, small foam laps round the outline; going under, air boils up;
 *  - driving in is a splash, bigger the faster;
 *  - a hull does the same without wheels, a swimmer kicks up a thin trail, a buoy only gets the lapping.
 *
 * Nothing here draws: the foam is a texture for the water's own shader, the spray goes wherever `spray` sends it.
 */
import { FoamField } from './foamField';

export type WakeKind = 'wheels' | 'hull' | 'swimmer' | 'float';

export interface WakeBody {
  id: string;
  kind: WakeKind;
  x: number;
  z: number;
  /** Heading: the nose points along (sin yaw, cos yaw). */
  yaw: number;
  /** Velocity, m/s. */
  vx: number;
  vz: number;
  /** Whole length and width, m. */
  length: number;
  beam: number;
  /** Axles from the middle and half the track, m, for `wheels` (default from the size; a track of 0: one wheel each). */
  axle?: number;
  track?: number;
  /** How far under it has gone, 0 afloat … 1 out of sight. */
  sunk?: number;
}

/** A drop, or a puff of fine spray, thrown up; `alpha` over 1 fills a soft round sprite closer to its edge. */
export interface WakeSpray {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  grow: number;
  life: number;
  alpha: number;
}

export interface WaterWakesOptions {
  /** Metres of water at a point now, 0 where it is dry. */
  depth: (x: number, z: number) => number;
  /** Where the spray goes (the object is reused: copy it). */
  spray?: (s: WakeSpray) => void;
  /** Something came into the water, `strength` 0 … 1. */
  splash?: (x: number, z: number, strength: number, kind: WakeKind) => void;
  /** Side of the square of water that remembers foam, m (default 48), and its cells (default 128). */
  span?: number;
  resolution?: number;
  /** Most patches of foam at once (default 200). */
  patches?: number;
  /** The water's height, m (default 0). */
  y?: number;
  rand?: () => number;
}

interface Track {
  /** Metres to go to the next patches, and seconds to the next lap of foam or drop of bow foam. */
  step: number;
  lap: number;
  roll: number;
  spray: number;
  /** Seconds since any of it was in water. */
  dry: number;
  deep: boolean;
  side: number;
  seen: number;
  prevX: number;
  prevZ: number;
}

const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Metres driven between one row of patches and the next. */
const EVERY = 0.55;
/** Out of the water at least this long before coming back in counts as a splash, s. */
const DRY = 0.8;
/** The water reaches the bodywork between these depths, m. */
const BODY = [0.16, 0.42] as const;
const DEEP = 0.27;
/** The arms of a wake open at about 19.5° each side. */
const V = 0.35;

export class WaterWakes {
  readonly field: FoamField;
  /** How much water is being thrown up now, 0 … 1 (for its sound). */
  effort = 0;
  private readonly tracks = new Map<string, Track>();
  private readonly drop: WakeSpray = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, grow: 0, life: 0, alpha: 0 };
  private readonly rand: () => number;
  private readonly y: number;
  private tick = 0;

  constructor(private readonly o: WaterWakesOptions) {
    this.field = new FoamField({ span: o.span ?? 48, resolution: o.resolution ?? 128, life: 1.5, patches: o.patches ?? 200 });
    this.rand = o.rand ?? Math.random;
    this.y = o.y ?? 0;
  }

  /** Bodies in the water at the last step. */
  get active(): number {
    return this.tracks.size;
  }

  /** `density`: the share of the spray to throw (1 all of it). */
  step(dt: number, focusX: number, focusZ: number, bodies: readonly WakeBody[], density = 1): void {
    this.tick++;
    let effort = 0;
    if (dt > 0) {
      const reach = this.field.span / 2;
      for (const b of bodies) {
        if (Math.max(Math.abs(b.x - focusX), Math.abs(b.z - focusZ)) > reach + b.length) continue;
        effort = Math.max(effort, this.body(b, Math.min(dt, 0.1), density));
      }
      // Out of the water, but remembered a moment: a swell drawing back is not a way out.
      for (const [id, t] of this.tracks) if (t.seen !== this.tick && (t.dry += dt) > DRY) this.tracks.delete(id);
    }
    this.effort = effort;
    this.field.update(dt, focusX, focusZ);
  }

  dispose(): void {
    this.field.dispose();
    this.tracks.clear();
  }

  private body(b: WakeBody, dt: number, density: number): number {
    const speed = Math.hypot(b.vx, b.vz);
    const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
    // The way it moves, not the way it points: a sliding car pushes water sideways.
    const tx = speed > 0.6 ? b.vx / speed : fx, tz = speed > 0.6 ? b.vz / speed : fz;
    const middle = this.o.depth(b.x, b.z);
    const wheels = b.kind === 'wheels';
    const axle = b.axle ?? b.length * 0.31, half = b.track ?? b.beam * 0.42;
    let wet = middle;
    if (wheels) for (const e of [-1, 1]) for (const s of [-1, 1]) wet = Math.max(wet, this.o.depth(b.x + fx * axle * e + fz * half * s, b.z + fz * axle * e - fx * half * s));
    let t = this.tracks.get(b.id);
    if (wet <= 0.004) {
      // Across a dry stretch: the foam goes on where the water does.
      if (t) {
        t.prevX = b.x;
        t.prevZ = b.z;
      }
      return 0;
    }
    if (!t) {
      t = { step: 0, lap: 0, roll: 0, spray: 0, dry: 0, deep: false, side: 1, seen: 0, prevX: b.x, prevZ: b.z };
      this.tracks.set(b.id, t);
      if (speed > 1.2) this.enter(b, clamp(speed / 15), tx, tz, density);
    }
    t.dry = 0;
    t.seen = this.tick;
    if (b.kind !== 'float') {
      // The second splash: from the shallows into water that reaches the body.
      if (!t.deep && middle > DEEP) {
        t.deep = true;
        if (speed > (wheels ? 4 : 1)) this.enter(b, clamp(0.3 + speed / 16), tx, tz, density);
      } else if (middle < BODY[0] / 2) t.deep = false;
    }
    const sunk = b.sunk ?? 0;
    if (sunk > 0.5) {
      this.boil(b, t, dt, 1 - smooth(0.85, 1, sunk));
      return 0.2;
    }
    if (b.kind === 'float') {
      this.lap(b, t, dt, 0.32);
      return 0;
    }
    if (b.kind === 'swimmer') {
      this.swim(b, t, dt, speed, tx, tz);
      return 0;
    }
    const run = clamp(speed / 15);
    const deep = wheels ? smooth(BODY[0], BODY[1], middle) : 1;
    if (speed < 1.4) {
      this.lap(b, t, dt, 0.5);
      if (speed < 0.5) return 0;
    }

    const prevX = t.prevX, prevZ = t.prevZ;
    t.prevX = b.x;
    t.prevZ = b.z;
    const travel = speed * dt;
    t.step -= travel;
    let rows = 0;
    while (t.step <= 0 && rows < 4) {
      rows++;
      t.step += EVERY * (0.8 + this.rand() * 0.4);
      t.side = -t.side;
    }
    if (t.step < 0) t.step = 0;
    t.spray += dt * density * run * 330;
    if (wheels) {
      const drops = Math.floor(t.spray);
      for (const e of [-1, 1]) {
        for (const s of half > 0 ? [-1, 1] : [t.side]) {
          const ox = fx * axle * e + fz * half * s, oz = fz * axle * e - fx * half * s;
          const x = b.x + ox, z = b.z + oz;
          const d = this.o.depth(x, z);
          if (d <= 0.004) continue;
          const full = clamp(d / 0.12, 0.25);
          for (let ri = 0; ri < rows; ri++) {
            // Interpolate along this frame's motion segment so slow frames never break into dots behind tyres.
            const frac = rows === 1 ? 1 : (ri + 1) / rows;
            const px = prevX + (b.x - prevX) * frac + ox, pz = prevZ + (b.z - prevZ) * frac + oz;
            this.field.patch({
              x: px - tx * 0.2, z: pz - tz * 0.2,
              vx: fz * s * (0.18 + speed * 0.08) + tx * speed * 0.05, vz: -fx * s * (0.18 + speed * 0.08) + tz * speed * 0.05,
              radius: 0.25 + run * 0.24 + this.rand() * 0.1, grow: 0.12 + run * 0.12,
              life: (0.8 + run * 1.7) * (0.75 + this.rand() * 0.5), strength: (0.4 + 0.48 * run) * full, churn: 0.48 * full,
            });
          }
          // A quarter each, and the front tyres throw the most.
          for (let i = 0; i < drops; i++) if (this.rand() < (e > 0 ? 0.34 : 0.2) * full) this.sheet(x, z, fz * s, -fx * s, tx, tz, speed, run, full);
        }
      }
      t.spray -= drops;
    }
    if (deep > 0.02 && speed > 0.6) {
      if (rows === 0) this.plough(b, t, dt, false, speed, run, deep, tx, tz, wheels, b.x, b.z, t.side);
      for (let ri = 0; ri < rows; ri++) {
        const frac = rows === 1 ? 1 : (ri + 1) / rows;
        const sideSign = ((rows - 1 - ri) & 1) ? -t.side : t.side;
        this.plough(b, t, ri === 0 ? dt : 0, true, speed, run, deep, tx, tz, wheels, prevX + (b.x - prevX) * frac, prevZ + (b.z - prevZ) * frac, sideSign);
      }
    }
    return clamp(run * 1.2) * clamp(wet / 0.12, 0.3);
  }

  /** One drop of the sheet a tyre throws: tighter crisp droplets plus a softer, smaller mist veil. */
  private sheet(x: number, z: number, sx: number, sz: number, tx: number, tz: number, speed: number, run: number, full: number): void {
    const d = this.drop;
    const r = this.rand(), q = this.rand();
    const out = speed * (0.1 + 0.3 * r) + 0.45, on = speed * (0.1 + 0.28 * q), mist = this.rand() < 0.35;
    d.x = x + sx * 0.1 + (this.rand() - 0.5) * 0.18;
    d.y = this.y + (mist ? 0.15 + run * 0.08 : 0.06);
    d.z = z + sz * 0.1 + (this.rand() - 0.5) * 0.18;
    d.vx = sx * out + tx * on;
    d.vz = sz * out + tz * on;
    d.vy = (mist ? 0.6 + speed * 0.085 : 1.0 + speed * 0.16) * (0.45 + 0.7 * (1 - r)) * (0.6 + 0.4 * full);
    const ds = this.rand();
    d.size = mist ? 0.22 + run * 0.15 : 0.1 + ds ** 1.7 * 0.14 + run * 0.05;
    d.grow = mist ? 0.28 + run * 0.24 : 0.08;
    d.life = (mist ? 0.32 : 0.34) + run * 0.22 + this.rand() * 0.12;
    // Soft translucent mist veil + feathered droplets (alpha <= ~0.82 avoids hard round polka-dot clipping).
    d.alpha = mist ? 0.2 + 0.14 * run : 0.58 + 0.24 * run;
    this.o.spray?.(d);
  }

  /** The bow wave, the two arms of the V and the churned water behind. */
  private plough(b: WakeBody, t: Track, dt: number, row: boolean, speed: number, run: number, deep: number, tx: number, tz: number, wheels: boolean, bx = b.x, bz = b.z, sideSign = t.side): void {
    const sx = tz, sz = -tx;
    // Half its length and width as the water meets them, however it is turned.
    const c = Math.abs(Math.sin(b.yaw) * tx + Math.cos(b.yaw) * tz), k = Math.sqrt(Math.max(0, 1 - c * c));
    const nose = (b.length * c + b.beam * k) / 2, side = (b.beam * c + b.length * k) / 2;
    t.roll -= dt;
    if (t.roll <= 0) {
      t.roll = 0.07;
      const u = this.rand() * 2 - 1;
      this.field.patch({
        x: bx + tx * (nose + 0.12 - 0.3 * u * u) + sx * side * u, z: bz + tz * (nose + 0.12 - 0.3 * u * u) + sz * side * u,
        vx: b.vx * 0.95 + sx * u * speed * 0.3, vz: b.vz * 0.95 + sz * u * speed * 0.3,
        radius: 0.26 + 0.28 * run, grow: 0.45, life: 0.34, strength: (0.52 + 0.44 * run) * deep, churn: 0.58 * deep,
      });
    }
    if (!row) return;
    for (const s of [-1, 1]) {
      const out = speed * V * (0.75 + this.rand() * 0.35) + 0.22;
      this.field.patch({
        x: bx + tx * nose * 0.7 + sx * s * side, z: bz + tz * nose * 0.7 + sz * s * side,
        vx: sx * s * out + tx * speed * 0.1, vz: sz * s * out + tz * speed * 0.1,
        radius: 0.2 + run * 0.22 + this.rand() * 0.12, grow: 0.16,
        life: (1.1 + run * 2.5) * (0.75 + this.rand() * 0.5), strength: (0.38 + 0.5 * run) * deep, churn: 0.25 * deep,
      });
      if (!wheels && run > 0.15) this.sheet(bx + tx * nose * 0.8 + sx * s * side, bz + tz * nose * 0.8 + sz * s * side, sx * s, sz * s, tx, tz, speed, run, 1);
    }
    // Alternate left/right across the stern within one patch budget so wide hulls fill smoothly without evicting the trail.
    const u = sideSign * 0.28 + (this.rand() - 0.5) * 0.28;
    this.field.patch({
      x: bx - tx * nose + sx * side * u, z: bz - tz * nose + sz * side * u,
      vx: tx * speed * 0.12 + sx * u * 0.4, vz: tz * speed * 0.12 + sz * u * 0.4,
      radius: side * (0.3 + this.rand() * 0.2), grow: 0.26,
      life: (1.4 + run * 2.8) * (0.75 + this.rand() * 0.5), strength: (0.32 + 0.48 * run) * deep, churn: (0.58 + 0.38 * run) * deep,
    });
  }

  /** Small foam breaking along the outline of something that stands in the water. */
  private lap(b: WakeBody, t: Track, dt: number, strength: number): void {
    t.lap -= dt;
    if (t.lap > 0) return;
    const l = b.length / 2, w = b.beam / 2;
    t.lap = clamp(0.9 / (l + w), 0.16, 0.6) * (0.6 + this.rand() * 0.8);
    // Somewhere on the outline: an ellipse for a buoy or a hull's ends, squarer for a car.
    const a = this.rand() * Math.PI * 2;
    const power = b.kind === 'wheels' ? 0.45 : 0.8;
    const u = Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** power, v = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** power;
    const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
    const ox = fx * l * v + fz * w * u, oz = fz * l * v - fx * w * u;
    const x = b.x + ox, z = b.z + oz;
    if (this.o.depth(x, z) <= 0.01) return;
    const d = Math.hypot(ox, oz) || 1, out = 0.08 + this.rand() * 0.16;
    this.field.patch({
      x, z, vx: (ox / d) * out, vz: (oz / d) * out, radius: 0.14 + this.rand() * 0.16, grow: 0.1,
      life: 0.8 + this.rand() * 1.1, strength: strength * (0.7 + this.rand() * 0.5), churn: 0.15,
    });
  }

  private swim(b: WakeBody, t: Track, dt: number, speed: number, tx: number, tz: number): void {
    if (speed < 0.35) return this.lap(b, t, dt, 0.4);
    t.step -= speed * dt;
    if (t.step > 0) return;
    t.step = 0.42;
    t.side = -t.side;
    // The arm that goes in ahead, and the kick behind.
    for (const [on, off, r, s] of [[0.45, 0.32 * t.side, 0.15, 0.62], [-0.75, 0.12 * t.side, 0.2, 0.5]] as const) {
      this.field.patch({
        x: b.x + tx * on + tz * off, z: b.z + tz * on - tx * off, vx: tz * off * 0.8, vz: -tx * off * 0.8,
        radius: r + this.rand() * 0.08, grow: 0.14, life: 0.7 + this.rand() * 0.9, strength: s, churn: 0.3,
      });
    }
  }

  /** Air coming up from something going under. */
  private boil(b: WakeBody, t: Track, dt: number, left: number): void {
    t.lap -= dt;
    if (t.lap > 0 || left <= 0) return;
    t.lap = 0.12;
    const u = this.rand() - 0.5, v = this.rand() - 0.5;
    const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
    this.field.patch({
      x: b.x + fx * b.length * 0.7 * v + fz * b.beam * u, z: b.z + fz * b.length * 0.7 * v - fx * b.beam * u,
      radius: 0.2 + this.rand() * 0.35, grow: 0.3, life: 0.7 + this.rand() * 0.8, strength: 0.75 * left, churn: left,
    });
  }

  /** Into the water at speed: the water in front is thrown on and to both sides. */
  private enter(b: WakeBody, strength: number, tx: number, tz: number, density: number): void {
    const small = b.kind === 'swimmer' || b.kind === 'float';
    const nose = small ? 0 : b.length * 0.42;
    const x = b.x + tx * nose, z = b.z + tz * nose;
    const speed = Math.hypot(b.vx, b.vz);
    const n = small ? 5 : 9;
    for (let i = 0; i < n; i++) {
      // Most of it to the sides, some ahead, none behind.
      const a = ((i + this.rand()) / n - 0.5) * Math.PI * 1.15;
      const ax = tx * Math.cos(a) + tz * Math.sin(a), az = tz * Math.cos(a) - tx * Math.sin(a);
      const out = (small ? 0.7 : 1.1 + speed * 0.24) * (0.6 + this.rand() * 0.7);
      this.field.patch({
        x: x + ax * b.beam * 0.4, z: z + az * b.beam * 0.4, vx: ax * out, vz: az * out,
        radius: (small ? 0.15 : 0.28 + 0.3 * strength) * (0.7 + this.rand() * 0.6), grow: small ? 0.2 : 0.4,
        life: (0.8 + strength * 1.4) * (0.7 + this.rand() * 0.6), strength: 0.6 + 0.4 * strength, churn: 0.7,
      });
    }
    const drops = Math.round((small ? 10 : 14 + 30 * strength) * Math.min(1, density));
    const d = this.drop;
    for (let i = 0; i < drops; i++) {
      const a = (this.rand() - 0.5) * Math.PI * 1.3;
      const ax = tx * Math.cos(a) + tz * Math.sin(a), az = tz * Math.cos(a) - tx * Math.sin(a);
      const out = (small ? 1.2 : 1.4 + speed * 0.28) * (0.4 + this.rand() * 0.8), mist = this.rand() < 0.45;
      d.x = x + ax * b.beam * 0.45 * this.rand();
      d.y = this.y + (mist && !small ? 0.4 : 0.08);
      d.z = z + az * b.beam * 0.45 * this.rand();
      d.vx = ax * out + b.vx * 0.2;
      d.vz = az * out + b.vz * 0.2;
      d.vy = (small ? 1.8 : 2.2 + 3.4 * strength) * (0.45 + this.rand() * 0.7);
      d.size = small ? 0.14 : mist ? 0.34 : 0.12 + this.rand() ** 1.6 * 0.22;
      d.grow = small ? 0.18 : mist ? 0.5 : 0.12;
      d.life = 0.45 + this.rand() * 0.25 + strength * 0.2;
      d.alpha = mist ? 0.26 : 0.68;
      this.o.spray?.(d);
    }
    this.o.splash?.(x, z, strength, b.kind);
  }
}
