/**
 * Pure TypeScript deterministic CPU simulation runner for `fresnel-effect` v1 files.
 *
 * Used by:
 *   - WebGL 2 and Phone tiers (where compute is unavailable or slower)
 *   - Headless Vitest determinism / curve / behavior / zero-NaN tests
 *   - Side-by-side parity verification against the WebGPU compute runner (`gpuRunner.ts`)
 *
 * Zero Three.js, WebGPU, or DOM imports. Zero per-frame heap allocations after construction.
 */
import {
  EFFECT_TIER_BUDGETS,
  makeEffectRng,
  sampleColorCurve,
  sampleLifeCurve,
  type BehaviorSpec,
  type EffectFile,
  type EffectTier,
  type EmitterSpec,
  type Range,
  type Vec3,
} from './format';

export interface ActiveLightCue {
  readonly emitterId: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly intensity: number;
  readonly range: number;
}

export interface EmittedEvent {
  readonly kind: 'sub_emit' | 'decal' | 'sound';
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly scale: number;
}

export interface EmitterSimState {
  readonly spec: EmitterSpec;
  readonly capacity: number;
  readonly posLife: Float32Array; // [x, y, z, ageNorm (-1 = dead)]
  readonly velSeed: Float32Array; // [vx, vy, vz, seed01]
  readonly colSize: Float32Array; // [r, g, b, alpha]
  readonly sizeRot: Float32Array; // [size, rotRad, lifeSec, sizeMul]
  liveCount: number;
  spawnAccum: number;
  cursor: number;
  elapsed: number;
  burstFired: Uint8Array;
}

const rangeLerp = (r: Range | undefined, u: number, fallback = 1): number =>
  r ? r[0] + (r[1] - r[0]) * u : fallback;

function curlNoise3(x: number, y: number, z: number, t: number, out: [number, number, number]): void {
  // Smooth divergence-free trigonometric curl field (identical formula on GPU compute runner -> zero clumping!).
  const s1 = Math.sin(y * 1.7 + t * 1.1) * Math.cos(z * 1.3 - t * 0.7);
  const s2 = Math.sin(z * 1.9 + t * 0.9) * Math.cos(x * 1.5 + t * 0.6);
  const s3 = Math.sin(x * 1.6 - t * 0.8) * Math.cos(y * 1.8 + t * 0.5);
  out[0] = s1 - Math.cos(z * 1.4 + t * 0.8) * 0.45;
  out[1] = s2 + Math.sin(x * 1.3 - t * 0.6) * 0.45;
  out[2] = s3 - Math.cos(y * 1.5 + t * 0.7) * 0.45;
}

/** Deterministic CPU particle simulator running any `EffectFile` identically across Node, WebGL 2, and Phone. */
export class CpuEffectRunner {
  readonly file: EffectFile;
  readonly tier: EffectTier;
  readonly emitters: EmitterSimState[] = [];
  readonly wind: [number, number, number];
  readonly lights: ActiveLightCue[] = [];
  readonly events: EmittedEvent[] = [];
  private rng: () => number;
  private time = 0;
  private readonly tmpCurl: [number, number, number] = [0, 0, 0];
  private readonly tmpRgb: [number, number, number] = [1, 1, 1];

  constructor(file: EffectFile, tier: EffectTier = 'high', overrideCount?: number) {
    this.file = file;
    this.tier = tier;
    this.rng = makeEffectRng(file.seed);
    const dw = file.defaultWind ?? [0, 0, 0];
    this.wind = [dw[0], dw[1], dw[2]];
    const budget = EFFECT_TIER_BUDGETS[tier];
    const scale = file.tierScale?.[tier] ?? budget.defaultScale;

    let remaining = budget.maxParticles;
    const enabledCount = Math.max(1, file.emitters.filter((e) => e.enabled).length);
    for (const spec of file.emitters) {
      if (!spec.enabled) continue;
      const target = overrideCount
        ? Math.max(1, Math.round(overrideCount / enabledCount))
        : Math.max(1, Math.round(spec.maxParticles * scale));
      const cap = Math.max(1, Math.min(target, overrideCount ? overrideCount : remaining));
      remaining = Math.max(1, remaining - cap);
      const posLife = new Float32Array(cap * 4);
      for (let i = 0; i < cap; i++) posLife[i * 4 + 3] = -1; // dead
      this.emitters.push({
        spec,
        capacity: cap,
        posLife,
        velSeed: new Float32Array(cap * 4),
        colSize: new Float32Array(cap * 4),
        sizeRot: new Float32Array(cap * 4),
        liveCount: 0,
        spawnAccum: 0,
        cursor: 0,
        elapsed: -(spec.delay ?? 0),
        burstFired: new Uint8Array(spec.bursts?.length ?? 0),
      });
    }

    // Deterministic prewarm so continuous effects look alive immediately on frame 0.
    const maxPrewarm = this.emitters.reduce((m, e) => Math.max(m, e.spec.prewarm ?? 0), 0);
    if (maxPrewarm > 0) {
      const steps = Math.min(90, Math.ceil(maxPrewarm / 0.05));
      const dt = maxPrewarm / steps;
      for (let s = 0; s < steps; s++) this.step(dt);
    }
  }

  get totalLive(): number {
    let n = 0;
    for (const e of this.emitters) n += e.liveCount;
    return n;
  }

  get totalCapacity(): number {
    let n = 0;
    for (const e of this.emitters) n += e.capacity;
    return n;
  }

  reset(seed = this.file.seed): void {
    this.rng = makeEffectRng(seed);
    this.time = 0;
    this.lights.length = 0;
    this.events.length = 0;
    for (const em of this.emitters) {
      em.liveCount = 0;
      em.spawnAccum = 0;
      em.cursor = 0;
      em.elapsed = -(em.spec.delay ?? 0);
      em.burstFired.fill(0);
      for (let i = 0; i < em.capacity; i++) em.posLife[i * 4 + 3] = -1;
    }
  }

  private spawnOne(em: EmitterSimState, ox: number, oy: number, oz: number): void {
    const s = em.spec;
    const cap = em.capacity;
    const i = em.cursor;
    em.cursor = (i + 1) % cap;
    const wasAlive = em.posLife[i * 4 + 3] >= 0;
    const off = s.offset ?? [0, 0, 0];

    let px = ox + off[0];
    let py = oy + off[1];
    let pz = oz + off[2];
    let rx = 0, ry = 0, rz = 0;

    const sh = s.shape;
    if (sh.kind === 'line') {
      const u = this.rng();
      rx = sh.from[0] + (sh.to[0] - sh.from[0]) * u;
      ry = sh.from[1] + (sh.to[1] - sh.from[1]) * u;
      rz = sh.from[2] + (sh.to[2] - sh.from[2]) * u;
    } else if (sh.kind === 'disc') {
      const a = this.rng() * Math.PI * 2;
      const rIn = sh.innerRadius ?? 0;
      const rad = Math.sqrt(rIn * rIn + this.rng() * (sh.radius * sh.radius - rIn * rIn));
      const n = sh.normal ?? [0, 1, 0];
      if (Math.abs(n[2]) > 0.7) {
        rx = Math.cos(a) * rad; ry = Math.sin(a) * rad; rz = 0;
      } else {
        rx = Math.cos(a) * rad; ry = 0; rz = Math.sin(a) * rad;
      }
    } else if (sh.kind === 'sphere') {
      const u = this.rng() * 2 - 1;
      const a = this.rng() * Math.PI * 2;
      const rr = sh.shell ? sh.radius : sh.radius * Math.cbrt(this.rng());
      const c = Math.sqrt(Math.max(0, 1 - u * u));
      rx = Math.cos(a) * c * rr; ry = u * rr; rz = Math.sin(a) * c * rr;
    } else if (sh.kind === 'box') {
      rx = (this.rng() * 2 - 1) * sh.halfExtents[0];
      ry = (this.rng() * 2 - 1) * sh.halfExtents[1];
      rz = (this.rng() * 2 - 1) * sh.halfExtents[2];
    } else if (sh.kind === 'path' && sh.points.length >= 2) {
      const idx = Math.floor(this.rng() * (sh.points.length - 1));
      const u = this.rng();
      const p0 = sh.points[idx], p1 = sh.points[idx + 1];
      rx = p0[0] + (p1[0] - p0[0]) * u;
      ry = p0[1] + (p1[1] - p0[1]) * u;
      rz = p0[2] + (p1[2] - p0[2]) * u;
    }
    px += rx; py += ry; pz += rz;

    // Velocity in cone around `s.direction` + optional radial burst velocity.
    const dLen = Math.hypot(s.direction[0], s.direction[1], s.direction[2]) || 1;
    const dx = s.direction[0] / dLen, dy = s.direction[1] / dLen, dz = s.direction[2] / dLen;
    const spd = rangeLerp(s.speed, this.rng(), 1);
    const phi = this.rng() * Math.PI * 2;
    const cosSpread = Math.cos(Math.min(Math.PI, Math.max(0, s.spread)));
    const cosT = cosSpread + this.rng() * (1 - cosSpread);
    const sinT = Math.sqrt(Math.max(0, 1 - cosT * cosT));
    // Build orthonormal frame around (dx, dy, dz).
    const upx = Math.abs(dy) < 0.9 ? 0 : 1, upy = Math.abs(dy) < 0.9 ? 1 : 0;
    let tx = upy * dz, ty = -upx * dz, tz = upx * dy - upy * dx;
    const tLen = Math.hypot(tx, ty, tz) || 1;
    tx /= tLen; ty /= tLen; tz /= tLen;
    const bx = dy * tz - dz * ty, by = dz * tx - dx * tz, bz = dx * ty - dy * tx;

    let vx = (dx * cosT + (tx * Math.cos(phi) + bx * Math.sin(phi)) * sinT) * spd;
    let vy = (dy * cosT + (ty * Math.cos(phi) + by * Math.sin(phi)) * sinT) * spd;
    let vz = (dz * cosT + (tz * Math.cos(phi) + bz * Math.sin(phi)) * sinT) * spd;

    if (s.radialSpeed) {
      const rSpd = rangeLerp(s.radialSpeed, this.rng(), 0);
      const rr = Math.hypot(rx, ry, rz);
      if (rr > 1e-4) {
        vx += (rx / rr) * rSpd; vy += (ry / rr) * rSpd; vz += (rz / rr) * rSpd;
      } else {
        const u = this.rng() * 2 - 1, a = this.rng() * Math.PI * 2, c = Math.sqrt(1 - u * u);
        vx += Math.cos(a) * c * rSpd; vy += u * rSpd; vz += Math.sin(a) * c * rSpd;
      }
    }

    const life = Math.max(0.05, rangeLerp(s.life, this.rng(), 1));
    const seed01 = this.rng();
    const rot = rangeLerp(s.rotation, this.rng(), 0);
    const sizeMul = rangeLerp(s.size.range, this.rng(), 1);
    const o = i * 4;
    em.posLife[o] = px; em.posLife[o + 1] = py; em.posLife[o + 2] = pz; em.posLife[o + 3] = 0;
    em.velSeed[o] = vx; em.velSeed[o + 1] = vy; em.velSeed[o + 2] = vz; em.velSeed[o + 3] = seed01;
    em.sizeRot[o] = sampleLifeCurve(s.size, 0, 0.2) * sizeMul;
    em.sizeRot[o + 1] = rot;
    em.sizeRot[o + 2] = life;
    em.sizeRot[o + 3] = sizeMul;
    sampleColorCurve(s.color, 0, this.tmpRgb);
    const jit = rangeLerp(s.color.jitter, seed01, 1);
    em.colSize[o] = this.tmpRgb[0] * jit;
    em.colSize[o + 1] = this.tmpRgb[1] * jit;
    em.colSize[o + 2] = this.tmpRgb[2] * jit;
    em.colSize[o + 3] = sampleLifeCurve(s.opacity, 0, 1) * rangeLerp(s.opacity.range, seed01, 1);
    if (!wasAlive) em.liveCount++;
  }

  /** Immediately restart every emitter and fire `time === 0` bursts at `(ox, oy, oz)`. */
  restart(ox = 0, oy = 0, oz = 0): void {
    this.time = 0;
    this.lights.length = 0;
    this.events.length = 0;
    for (const em of this.emitters) {
      const s = em.spec;
      em.elapsed = 0;
      em.spawnAccum = 0;
      em.liveCount = 0;
      em.burstFired.fill(0);
      for (let i = 0; i < em.capacity; i++) em.posLife[i * 4 + 3] = -1;
      if (s.bursts) {
        for (let bi = 0; bi < s.bursts.length; bi++) {
          const b = s.bursts[bi];
          if (b.time <= 0) {
            em.burstFired[bi] = 1;
            const n = Math.min(em.capacity, Math.round(rangeLerp(b.count, this.rng(), 1) * (em.capacity / Math.max(1, s.maxParticles))));
            for (let k = 0; k < Math.max(1, n); k++) this.spawnOne(em, ox, oy, oz);
          }
        }
      }
    }
  }

  /** Advance simulation by `dt` seconds at origin `(ox, oy, oz)`. */
  step(dt: number, ox = 0, oy = 0, oz = 0): void {
    const h = Math.min(0.05, Math.max(0, dt));
    if (h <= 0) return;
    this.time += h;
    this.lights.length = 0;
    this.events.length = 0;

    for (const em of this.emitters) {
      const s = em.spec;
      em.elapsed += h;
      const dur = s.duration > 0 ? s.duration : Infinity;
      const localT = s.loop && Number.isFinite(dur) ? ((em.elapsed % dur) + dur) % dur : em.elapsed;
      if (s.loop && Number.isFinite(dur) && em.elapsed > dur && localT < h * 1.1) {
        em.burstFired.fill(0);
      }

      // Continuous & burst spawning.
      const activeSpawn = em.elapsed >= 0 && (s.loop || em.elapsed <= dur);
      if (activeSpawn) {
        if (s.rate > 0) {
          em.spawnAccum += s.rate * h * (em.capacity / Math.max(1, s.maxParticles));
          while (em.spawnAccum >= 1) {
            em.spawnAccum -= 1;
            this.spawnOne(em, ox, oy, oz);
          }
        }
        if (s.bursts) {
          for (let bi = 0; bi < s.bursts.length; bi++) {
            const b = s.bursts[bi];
            if (!em.burstFired[bi] && localT >= b.time) {
              em.burstFired[bi] = 1;
              const n = Math.min(em.capacity, Math.round(rangeLerp(b.count, this.rng(), 1) * (em.capacity / Math.max(1, s.maxParticles))));
              for (let k = 0; k < Math.max(1, n); k++) this.spawnOne(em, ox, oy, oz);
            }
          }
        }
      }

      // Integrate active particles through ordered behavior card stack.
      let live = 0;
      const behaviors: readonly BehaviorSpec[] = s.behaviors;
      for (let i = 0; i < em.capacity; i++) {
        const o = i * 4;
        const ageN = em.posLife[o + 3];
        if (ageN < 0) continue;
        const lifeSec = em.sizeRot[o + 2];
        const nextAge = ageN + h / lifeSec;
        if (nextAge >= 1) {
          em.posLife[o + 3] = -1;
          continue;
        }
        let px = em.posLife[o], py = em.posLife[o + 1], pz = em.posLife[o + 2];
        let vx = em.velSeed[o], vy = em.velSeed[o + 1], vz = em.velSeed[o + 2];
        const seed01 = em.velSeed[o + 3];

        for (let bi = 0; bi < behaviors.length; bi++) {
          const b = behaviors[bi];
          if (b.enabled === false) continue;
          switch (b.kind) {
            case 'gravity':
              vx += b.accel[0] * h; vy += b.accel[1] * h; vz += b.accel[2] * h;
              break;
            case 'drag': {
              const d = Math.exp(-b.amount * h);
              vx *= d; vy *= d; vz *= d;
              break;
            }
            case 'wind':
              vx += (this.wind[0] * b.influence - vx * 0.2 * b.influence) * h;
              vy += (this.wind[1] * b.influence) * h;
              vz += (this.wind[2] * b.influence - vz * 0.2 * b.influence) * h;
              break;
            case 'turbulence': {
              curlNoise3(px * b.frequency, py * b.frequency, pz * b.frequency, this.time * (b.speed ?? 1.0) + seed01 * 6.28, this.tmpCurl);
              vx += this.tmpCurl[0] * b.strength * h;
              vy += this.tmpCurl[1] * b.strength * h;
              vz += this.tmpCurl[2] * b.strength * h;
              break;
            }
            case 'swirl': {
              const cx = (b.center?.[0] ?? 0) + ox, cy = (b.center?.[1] ?? 0) + oy, cz = (b.center?.[2] ?? 0) + oz;
              const rx = px - cx, ry = py - cy, rz = pz - cz;
              const ax = b.axis[0], ay = b.axis[1], az = b.axis[2];
              // tangent = axis × r
              let tx = ay * rz - az * ry, ty = az * rx - ax * rz, tz = ax * ry - ay * rx;
              const tl = Math.hypot(tx, ty, tz);
              if (tl > 1e-4) {
                const rad = b.radius ?? 5;
                const fall = Math.max(0, 1 - tl / rad);
                const k = b.strength * (0.35 + 0.65 * fall) * h / tl;
                vx += tx * k; vy += ty * k; vz += tz * k;
                if (b.pull) {
                  const pk = b.pull * h / tl;
                  vx -= rx * pk; vy -= ry * pk; vz -= rz * pk;
                }
              }
              break;
            }
            case 'attractor': {
              const rx = b.position[0] + ox - px, ry = b.position[1] + oy - py, rz = b.position[2] + oz - pz;
              const d = Math.hypot(rx, ry, rz);
              if (d > 0.05 && (!b.radius || d < b.radius)) {
                const fall = b.radius ? Math.pow(1 - d / b.radius, b.falloff ?? 1) : 1;
                const k = (b.strength * fall * h) / d;
                vx += rx * k; vy += ry * k; vz += rz * k;
              }
              break;
            }
            case 'bounce_ground':
              if (py < b.height && vy < 0) {
                py = b.height;
                vy = -vy * b.restitution;
                const fr = 1 - (b.friction ?? 0.2);
                vx *= fr; vz *= fr;
              }
              break;
            case 'kill_water':
              if (py < b.waterLevel) { em.posLife[o + 3] = -1; }
              break;
            case 'bounds': {
              if (b.mode === 'kill') {
                if (px < b.min[0] || px > b.max[0] || py < b.min[1] || py > b.max[1] || pz < b.min[2] || pz > b.max[2]) {
                  em.posLife[o + 3] = -1;
                }
              }
              break;
            }
            default:
              break;
          }
        }
        if (em.posLife[o + 3] < 0) continue;
        const speedMul = sampleLifeCurve(s.speedOverLife, nextAge, 1);
        px += vx * speedMul * h;
        py += vy * speedMul * h;
        pz += vz * speedMul * h;

        em.posLife[o] = px; em.posLife[o + 1] = py; em.posLife[o + 2] = pz; em.posLife[o + 3] = nextAge;
        em.velSeed[o] = vx; em.velSeed[o + 1] = vy; em.velSeed[o + 2] = vz;
        em.sizeRot[o] = sampleLifeCurve(s.size, nextAge, 0.2) * em.sizeRot[o + 3];
        em.sizeRot[o + 1] += sampleLifeCurve(s.spin, nextAge, 0) * h;

        sampleColorCurve(s.color, nextAge, this.tmpRgb);
        const jit = rangeLerp(s.color.jitter, seed01, 1);
        em.colSize[o] = this.tmpRgb[0] * jit;
        em.colSize[o + 1] = this.tmpRgb[1] * jit;
        em.colSize[o + 2] = this.tmpRgb[2] * jit;
        em.colSize[o + 3] = sampleLifeCurve(s.opacity, nextAge, 1) * rangeLerp(s.opacity.range, seed01, 1);
        live++;
      }
      em.liveCount = live;

      // Dynamic timeline light cue.
      if (s.light && em.elapsed >= 0) {
        const lt = s.duration > 0 ? ((em.elapsed % s.duration) / s.duration) : (this.time % 1.0);
        const baseI = sampleLifeCurve(s.light.intensity, lt, 1);
        const flick = s.light.flicker
          ? 1 + s.light.flicker * (0.65 * Math.sin(this.time * 17.3) + 0.35 * Math.sin(this.time * 31.1))
          : 1;
        const loff = s.light.offset ?? [0, 0, 0];
        this.lights.push({
          emitterId: s.id,
          x: ox + (s.offset?.[0] ?? 0) + loff[0],
          y: oy + (s.offset?.[1] ?? 0) + loff[1],
          z: oz + (s.offset?.[2] ?? 0) + loff[2],
          r: s.light.color[0],
          g: s.light.color[1],
          b: s.light.color[2],
          intensity: Math.max(0, baseI * flick),
          range: s.light.range,
        });
      }
    }
  }
}
