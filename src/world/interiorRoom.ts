/**
 * Fresnel Engine — `interiorRoom` (`src/world/interiorRoom.ts`): parallax rooms behind flat windows via
 * ray-box interior mapping in TSL. Zero extra geometry, zero extra draws, zero texture reads.
 *
 * Works for any window pane whose local coordinates and wall-frame view ray are known:
 * - Walls, wooden floor, pale ceiling, recessed back wall with optional framed picture, shelves & sofa (`!small`).
 * - Side curtains or top roller blinds with subtle fold shading (`curtain`, `blind`).
 * - **By day:** cool sky daylight falling inward from the window opening, receding into shadow toward the back wall.
 * - **At night:** warm ceiling/table lamp pool with falloff, or a flickering blue-cyan television (~14% of lit rooms),
 *   all multiplied by the caller's `lit` mask (and optional power-grid mask).
 *
 * Also exports {@link interiorRoomLightCpu} as a 1:1 CPU helper for tests and previews.
 */
import { abs, clamp, dot, float, fract, max, min, mix, select, sin, smoothstep, step, vec3 } from 'three/tsl';

/** TSL graphs mix node types; typed loosely, verified by building on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface InteriorRoomInputs {
  /** Horizontal coordinate on the pane, m from the room's centre line. */
  gx: N;
  /** Vertical coordinate on the pane, m from the room's floor. */
  gy: N;
  /** Full room width behind the window, m. */
  width: N;
  /** Room height from floor to ceiling, m. */
  height: N;
  /** Room depth behind the glass, m (number or float node). */
  depth: number | N;
  /** View ray in wall-local axes: along wall (`rx`), up wall (`ry`), and into room (`rz > 0`). */
  rx: N;
  ry: N;
  rz: N;
  /** Per-room random hashes in [0, 1). */
  h1: N;
  h2: N;
  h3: N;
  /** Window pixel size on the wall, m (optional; filters curtain folds at distance). */
  px?: N;
  /** Far fade 0 (near) .. 1 (distant, collapses room detail to average paint). */
  far?: N;
  /** Optional opening bounds for curtains/blinds & upper-floor flags. */
  half?: N;
  lo?: N;
  hi?: N;
  /** 1 on upper floors, 0 on ground-floor shops (controls blinds, curtains & TVs). */
  above?: N;
  /** Skip curtains (e.g. glass office curtain walls), or a 0..1 float node. */
  noCurtains?: boolean | N;
  /** Blind height fraction limit (default 0.42), or a float node. */
  blindDrop?: number | N;
  /** Skip interior props (picture frame & shelves) for phone/low tiers. */
  small?: boolean;
  /** Lighting state: `night` (0..1), `time` (seconds), `lit` (0..1 room lit weight). */
  night: N;
  time: N;
  lit: N;
  /** Daylight strength entering the window (default 0.14). */
  dayGain?: number;
  /** Night lamp/TV emissive multiplier (default 0.72). */
  lampGain?: number;
  /** Draw a glowing warm floor/table lamp orb inside lit non-TV rooms (default true). */
  lampOrb?: boolean;
}

export interface InteriorRoomResult {
  /** Combined linear room radiance (daylight + night lamp/TV + subtle dark-room ambient). */
  radiance: N;
  /** Effective room lamp/TV tint colour (useful for window reveal spill). */
  lampHue: N;
  /** 0..1 coverage of curtains/blinds. */
  covered: N;
  /** 0..1 TV room mask. */
  tv: N;
}

/** CPU reference for a room's lighting classification and television flicker modulation. */
export function interiorRoomLightCpu(
  h1: number,
  h2: number,
  h3: number,
  night: number,
  late: number,
  time: number,
  above = 1,
): { lit: number; hasLamp: boolean; hasTv: boolean; flicker: number } {
  const hour = h1 <= night * 0.34 + 0.1 && h2 >= late * 0.85 ? 1 : 0;
  const nightRamp = Math.max(0, Math.min(1, (night - 0.02) / (0.35 - 0.02)));
  const sm = nightRamp * nightRamp * (3 - 2 * nightRamp);
  const lit = hour * above * sm;
  const hasTv = above > 0.5 && h3 <= 0.14;
  const flicker = Math.sin(time * 9 + h1 * 40) * Math.sin(time * 3.7 + h1 * 11) * 0.34 + 0.66;
  return { lit, hasLamp: !hasTv, hasTv, flicker };
}

/**
 * Evaluate a parallax interior room box behind a flat window pane.
 * Pure arithmetic — zero geometry, zero draw calls, zero texture reads.
 */
export function interiorRoom(o: InteriorRoomInputs): InteriorRoomResult {
  const D = typeof o.depth === 'number' ? float(o.depth) : o.depth;
  const gx = o.gx as N;
  const gy = o.gy as N;
  const width = o.width as N;
  const H = o.height as N;
  const rx = o.rx as N;
  const ry = o.ry as N;
  const rz = max(o.rz as N, 0.06).toVar();
  const h1 = o.h1 as N;
  const h2 = o.h2 as N;
  const h3 = o.h3 as N;
  const far = (o.far ?? float(0)) as N;
  const px = (o.px ?? float(0.01)) as N;
  const above = (o.above ?? float(1)) as N;
  const half = (o.half ?? width.mul(0.5)) as N;
  const lo = (o.lo ?? float(0)) as N;
  const hi = (o.hi ?? H) as N;

  // Ray-box intersection against left/right walls, floor/ceiling, and back wall.
  const sx = select(rx.lessThan(0), float(-1), float(1));
  const tx = width.mul(0.5).mul(sx).sub(gx).div(max(abs(rx), 0.001).mul(sx));
  const ty = select(ry.lessThan(0), gy.div(max(ry.negate(), 0.001)), H.sub(gy).div(max(ry, 0.001)));
  const tz = D.div(rz);
  const t = max(min(min(tx, ty), tz), 0).toVar();
  const hx: N = gx.add(rx.mul(t)).toVar();
  const hy: N = gy.add(ry.mul(t)).toVar();
  const hz: N = rz.mul(t).toVar();
  const isBack = step(tz.sub(0.001), t);
  const isLevel = step(ty.sub(0.001), t).mul(float(1).sub(isBack));

  // Wall, floor, ceiling palette per room seed.
  const paint = mix(
    vec3(0.78, 0.6, 0.42),
    mix(vec3(0.46, 0.62, 0.62), vec3(0.7, 0.42, 0.4), step(0.72, h2)),
    step(0.45, h2),
  ).toVar();
  let decor: N = vec3(1);
  if (!o.small) {
    const frame = step(abs(hx.sub(h3.sub(0.5).mul(1.1))), 0.42).mul(step(abs(hy.sub(H.mul(0.6))), 0.3));
    const shelf = step(0.24, fract(hy.mul(2.4))).mul(step(0.12, fract(hx.mul(3.1)))).mul(0.5).add(0.5);
    decor = mix(vec3(1), mix(vec3(0.35, 0.5, 0.75), vec3(1.2, 0.8, 0.35), h3), frame);
    decor = mix(decor, vec3(0.55, 0.42, 0.34).mul(shelf).mul(1.5), step(0.62, h3).mul(step(hy, H.mul(0.72))));
  }
  const low = step(hy, 0.85).mul(step(abs(hx.sub(h2.sub(0.5))), 0.85)).mul(isBack);
  const wallIn = mix(paint.mul(0.8), paint.mul(decor), isBack);
  const level = select(ry.lessThan(0), vec3(0.34, 0.2, 0.11), vec3(0.86, 0.8, 0.7));
  const room = mix(
    mix(wallIn, level, isLevel),
    mix(vec3(0.3, 0.12, 0.14), vec3(0.1, 0.22, 0.26), step(0.5, h3)),
    low.mul(0.85),
  ).toVar();

  // Ceiling light falloff, plus an optional warm table/floor lamp shade on the side/back wall.
  const lampAt = vec3(hx, hy.sub(H.sub(0.35)), hz.sub(D.mul(0.44)));
  const lampFall = float(1).div(dot(lampAt, lampAt).mul(0.24).add(0.62)).toVar();

  // Curtains at the sides and office blinds at the top.
  const hasCurtains = o.noCurtains === true ? float(0) : o.noCurtains ? float(1).sub(o.noCurtains) : float(1);
  const drape = o.noCurtains === true
    ? float(0)
    : step(half.mul(mix(float(1.02), float(0.5), fract(h2.mul(7.7)))), abs(gx)).mul(above).mul(hasCurtains);
  const blind = step(mix(hi, lo, fract(h3.mul(5.3)).mul(o.blindDrop ?? 0.42)), gy).mul(above).mul(step(0.4, h1));
  const folds = sin(gx.mul(34)).mul(0.13).mul(float(1).sub(smoothstep(0.03, 0.09, px))).add(0.87);
  const cloth = mix(vec3(0.72, 0.62, 0.5), vec3(0.62, 0.34, 0.36), step(0.75, h3)).mul(folds);
  const covered = max(drape, blind).toVar();
  const seenRoom = mix(
    room,
    select((drape as N).greaterThan(blind), cloth as N, vec3(0.62, 0.6, 0.55) as N) as N,
    covered,
  ).toVar();

  // Day/night lighting: daylight entering through the window; at night a warm lamp or flickering TV.
  const night = o.night as N;
  const day = float(1).sub(night);
  const tv = step(h3, 0.14).mul(above).toVar();
  const flicker = sin(o.time.mul(9).add(h1.mul(40)))
    .mul(sin(o.time.mul(3.7).add(h1.mul(11))))
    .mul(0.34)
    .add(0.66)
    .toVar();
  const warmLamp = mix(vec3(1, 0.64, 0.33), vec3(1, 0.8, 0.55), h3);
  const lampHue = mix(warmLamp, vec3(0.28, 0.52, 1.0).mul(flicker), tv).toVar();

  const dayGain = o.dayGain ?? 0.075;
  const daylight = mix(vec3(dayGain, dayGain * 1.067, dayGain * 1.2), vec3(dayGain * 0.19, dayGain * 0.21, dayGain * 0.33), clamp(hz.div(D), 0, 1)).mul(day);
  const lamp = lampHue.mul(mix(lampFall, float(0.72), covered)).mul(o.lit).mul(o.lampGain ?? 0.7);
  const averaged = mix(seenRoom, paint.mul(0.72), far);
  const radiance = averaged.mul(daylight.add(lamp)).add(averaged.mul(vec3(0.006, 0.008, 0.018).mul(night))).toVar();

  // Visible warm table/floor lamp shade or glowing TV screen hotspot in lit uncovered rooms.
  if (o.lampOrb !== false) {
    const shadePos = vec3(h2.sub(0.5).mul(width.mul(0.45)), H.mul(0.46), D.mul(0.72));
    const shadeVec = vec3(hx.sub(shadePos.x), hy.sub(shadePos.y), hz.sub(shadePos.z));
    const shadeGlow = smoothstep(0.42, 0.08, dot(shadeVec, shadeVec)).mul(float(1).sub(covered)).mul(float(1).sub(far));
    const hotCol = mix(vec3(1.0, 0.82, 0.48).mul(0.55), vec3(0.42, 0.7, 1.0).mul(flicker).mul(0.85), tv);
    radiance.addAssign(hotCol.mul(shadeGlow).mul(o.lit));
  }

  return { radiance, lampHue, covered, tv };
}
