/**
 * Per-town reacting ground shader hook for Curbside (`feat/curbside-tracks`).
 *
 * No global singleton: each town passes its own `ReactingGround` instance into `islandGround.ts`,
 * `cityGround.ts`, and `islandPaving.ts`, so two simultaneously loaded towns during seamless road-crossing travel
 * never bleed tracks or leak GPU memory. Adds at most 1 extra texture binding per shader, zero overlay mesh,
 * zero play-time compiles.
 */
import * as TSL from 'three/tsl';
import type { GroundKind, ReactingGround } from '../../../src/webgpu/terrain/reactingGround';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { clamp, dFdx, dFdy, float, max, mix, smoothstep, vec3 } = TSL as any;

/** Deterministic resolution for Curbside tiers: `512²` (2 MiB) on phone/low/medium, `1024²` (8 MiB) on high/ultra. */
export function reactingGroundResolutionForTier(tier: string): number {
  return tier === 'phone' || tier === 'low' || tier === 'medium' ? 512 : 1024;
}

/**
 * Dominant ground surface kind per town for decay fade rates & stamp loose-ground softness (Job 94 #4).
 * Low Key and Palmera count as `sand` so coastal tracks stay soft and persist like sand; Northpass and Northridge
 * use `snow` when cover > 0.14 and `gravel` otherwise; City/Sterling/Test Lake use `grass`.
 */
export function classifyCurbsideGroundKind(mapId: string, snowCover: number, onBeachSand = false): GroundKind {
  if (snowCover > 0.14) return 'snow';
  if (mapId === 'lowkey' || mapId === 'palmera' || onBeachSand) return 'sand';
  if (mapId === 'northpass' || mapId === 'northridge') return 'gravel';
  return 'grass';
}

/**
 * Apply tire/boot/hull relief & tint straight into Curbside's terrain color (sand, snow, grass, dirt).
 * `softMask` is the single shared softness gate (`0` on anything built, `* (1 - water)` over rivers/lakes/sea).
 * Uses screen-space `dFdx`/`dFdy` slope shading from 1 single texture fetch (`deform`) — zero extra noise textures.
 */
export function applyReactGroundToTerrainColor(
  rg: ReactingGround | null | undefined,
  colorNode: N,
  worldXZ: N,
  isSnowLike: N,
  softMask: N = float(1),
): N {
  if (!rg) return colorNode;
  const { deform, fade, enabled } = rg.sampleDeform(worldXZ);
  const wMask = fade.mul(enabled).mul(clamp(softMask, 0, 1));
  const press = deform.r.mul(wMask);
  const rim = deform.g.mul(wMask);
  const expose = deform.b.mul(wMask);
  const wet = deform.a.mul(wMask);

  // Height proxy for cheap 3D directional lighting relief from 1 single texture fetch.
  const hProxy = rim.mul(0.45).sub(press);
  const relief = clamp(dFdx(hProxy).mul(-4.5).add(dFdy(hProxy).mul(-3.2)), -0.26, 0.24).mul(smoothstep(0.01, 0.08, max(press, rim)));

  // Darker wet/compacted track color in sand/grass/dirt, cool blue-grey compressed ice shadow in snow.
  const darkTint = mix(vec3(0.42, 0.34, 0.24), vec3(0.42, 0.50, 0.64), isSnowLike);
  const rimLit = mix(vec3(1.12, 1.07, 0.96), vec3(1.06, 1.08, 1.12), isSnowLike);
  let out = colorNode.mul(float(1).sub(press.mul(0.44)).add(relief));
  out = mix(out, out.mul(darkTint), clamp(expose.mul(0.58).add(wet.mul(0.28)), 0, 0.72));
  out = mix(out, out.mul(rimLit), clamp(rim.mul(float(1).sub(press.mul(0.8))).mul(0.42), 0, 0.45));
  return out;
}

/**
 * Carve tire/boot/hull tracks through fresh snow on paved roads ONLY (dry paved asphalt stays untouched).
 * Uses 1 single texture fetch.
 */
export function applyReactGroundToRoadSnow(
  rg: ReactingGround | null | undefined,
  snowMask: N,
  worldXZ: N,
  roadSnowAmt: N,
): N {
  if (!rg) return snowMask;
  const { deform, fade, enabled } = rg.sampleDeform(worldXZ);
  const hasSnow = smoothstep(0.08, 0.32, roadSnowAmt);
  const clear = clamp(deform.r.mul(1.25).mul(fade).mul(enabled).mul(hasSnow), 0, 0.92);
  return snowMask.mul(float(1).sub(clear));
}
