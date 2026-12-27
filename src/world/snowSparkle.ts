/**
 * Fresnel Engine — `snowSparkle` (`src/world/snowSparkle.ts`): view-dependent crystalline snow glints in pure TSL
 * arithmetic (zero texture reads, zero extra draws, zero extra geometry).
 *
 * Uses integer PCG cell hashing over world-space coordinates to orient tiny micro-crystal facets in the upper
 * hemisphere, then evaluates a tight Blinn-Phong half-vector highlight against `(viewDir + lightDir)`. Moving the
 * camera rotates the half-vector continuously so sparkles sweep across the snowpack without boiling at distance.
 */
import { clamp, dot, float, floor, fract, If, length, max, mix, normalize, pow, smoothstep, step, uint, uvec2, ivec2, vec2, vec3 } from 'three/tsl';

/** TSL graphs mix node types; typed loosely, verified on both WebGPU and WebGL 2. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Integer PCG hash matching WebGPU/WebGL 2 (`[0, 1)`), 1:1 with CPU reference. */
function pcg01(x: number, y: number, salt: number): number {
  let qx = (Math.floor(x) + 1048576) >>> 0;
  let qy = (Math.floor(y) + 1048576) >>> 0;
  let v = (Math.imul(qx, 1597334677) ^ Math.imul(qy, 3812015801) ^ (salt >>> 0)) >>> 0;
  let s = (Math.imul(v, 747796405) + 2891336453) >>> 0;
  s = Math.imul(((s >>> ((s >>> 28) + 4)) ^ s) >>> 0, 277803737) >>> 0;
  return (((s >>> 22) ^ s) >>> 0) / 4294967296;
}

/** CPU reference for a single crystal facet cell's view-dependent Blinn-Phong sparkle in `[0, 1]`. */
export function snowSparkleCpu(
  wx: number,
  wz: number,
  vx: number,
  vy: number,
  vz: number,
  lx: number,
  ly: number,
  lz: number,
  scale = 18,
  sharpness = 64,
): number {
  const sx = wx * scale;
  const sz = wz * scale;
  const r0 = pcg01(sx, sz, 0);
  if (r0 < 0.55) return 0;
  const jx = (pcg01(sx, sz, 7) - 0.5) * 0.62;
  const jz = (pcg01(sx, sz, 13) - 0.5) * 0.62;
  const ox = sx - Math.floor(sx) - 0.5 - jx;
  const oz = sz - Math.floor(sz) - 0.5 - jz;
  const d = Math.hypot(ox, oz);
  const t = Math.max(0, Math.min(1, (0.16 - d) / (0.16 - 0.02)));
  const dotMask = t * t * (3 - 2 * t);
  if (dotMask <= 0) return 0;
  const tx = (pcg01(sx, sz, 19) - 0.5) * 2.1;
  const tz = (pcg01(sx, sz, 47) - 0.5) * 2.1;
  const nLen = Math.hypot(tx, 1, tz);
  const nx = tx / nLen, ny = 1 / nLen, nz = tz / nLen;
  const hx = vx + lx, hy = vy + ly, hz = vz + lz;
  const hLen = Math.hypot(hx, hy, hz) || 1;
  const ndh = Math.max(0, (nx * hx + ny * hy + nz * hz) / hLen);
  return Math.pow(ndh, sharpness) * dotMask;
}

function hashCell(cell: N, salt: number): N {
  const q = uvec2(ivec2(cell).add(ivec2(1048576, 1048576))).toVar();
  const v = q.x.mul(uint(1597334677)).bitXor(q.y.mul(uint(3812015801))).bitXor(uint(salt));
  const s = v.mul(uint(747796405)).add(uint(2891336453)).toVar();
  const w = s.shiftRight(s.shiftRight(uint(28)).add(uint(4))).bitXor(s).mul(uint(277803737)).toVar();
  return float(w.shiftRight(uint(22)).bitXor(w)).div(4294967296.0);
}

export interface SnowSparkleInputs {
  /** World XZ position on the snowpack, m. */
  worldXZ: N;
  /** Vector from surface to camera (unnormalized ok). */
  toCamera: N;
  /** Normalized vector toward the sun or moon. */
  lightDir: N;
  /** Snow coverage mask `0..1`. */
  snowMask: N;
  /** Night factor `0..1` (dims sparkles and cools them toward moonlight blue). */
  night: N;
  /** Base surface normal (defaults to `(0, 1, 0)`). */
  normal?: N;
  /** Optional runtime enable uniform (`0` skips all ALU). */
  enabled?: N;
  /** Peak linear additive glint radiance (default `1.25`). */
  intensity?: number;
  /** Distance past which glints fade completely to zero, m (default `58`). */
  maxDist?: number;
  /** Skip the secondary fine crystal layer on phone / low tiers. */
  compact?: boolean;
}

/**
 * Evaluate additive linear RGB snow sparkles (`vec3`) with zero texture reads.
 * Guarded by `snowMask > 0.02` and `dist < maxDist` so clear ground and distant peaks pay nearly zero ALU.
 */
export function snowSparkle(o: SnowSparkleInputs): N {
  const out = vec3(0).toVar();
  const maxDist = o.maxDist ?? 58;
  const intensity = o.intensity ?? 1.25;
  const enabled = (o.enabled ?? float(1)) as N;
  const dist = length(o.toCamera).toVar();
  If(o.snowMask.greaterThan(0.02).and(dist.lessThan(maxDist)).and(enabled.greaterThan(0.5)), () => {
    const viewDir = normalize(o.toCamera).toVar();
    const halfVec = normalize(viewDir.add(normalize(o.lightDir))).toVar();
    const baseN = (o.normal ?? vec3(0, 1, 0)).toVar();
    const fade = smoothstep(maxDist, maxDist * 0.24, dist).toVar();
    const glint = (scale: number, thresh: number, sharp: number, salt: number, rad: number): N => {
      const sp = o.worldXZ.mul(scale).toVar();
      const cell = floor(sp).toVar();
      const occ = step(thresh, hashCell(cell, salt));
      const jx = hashCell(cell, salt + 7).sub(0.5).mul(0.62);
      const jz = hashCell(cell, salt + 13).sub(0.5).mul(0.62);
      const off = fract(sp).sub(0.5).sub(vec2(jx, jz));
      const dotMask = smoothstep(rad, rad * 0.14, length(off));
      const tx = hashCell(cell, salt + 19).sub(0.5).mul(2.1);
      const tz = hashCell(cell, salt + 47).sub(0.5).mul(2.1);
      const microN = normalize(baseN.add(vec3(tx, 0, tz)));
      return occ.mul(dotMask).mul(pow(max(dot(microN, halfVec), 0), sharp));
    };
    const g = glint(16.0, 0.52, 56, 0, 0.17).toVar();
    if (!o.compact) {
      const nearFade = smoothstep(maxDist * 0.55, maxDist * 0.14, dist);
      g.addAssign(glint(31.0, 0.62, 84, 97, 0.16).mul(nearFade).mul(1.45));
    }
    const tint = mix(vec3(1.0, 0.98, 0.94), vec3(0.75, 0.88, 1.0), o.night);
    const amp = mix(float(intensity * 1.9), float(intensity * 0.5), o.night);
    out.assign(clamp(tint.mul(g).mul(o.snowMask).mul(fade).mul(amp), 0, 3.5));
  });
  return out;
}
