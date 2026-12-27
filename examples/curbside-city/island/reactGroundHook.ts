/**
 * Shared opt-in hook (`?reactGround=1`) letting Curbside's own terrain (`islandGround.ts`) and snow-covered road
 * shaders (`islandPaving.ts`) sample the single toroidal RGBA8 deformation texture directly (1 extra texture binding,
 * zero overlay mesh, zero shader recompile on toggle).
 */
import * as TSL from 'three/tsl';
import type { ReactingGround } from '../../../src/webgpu/terrain/reactingGround';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { clamp, dFdx, dFdy, float, max, mix, smoothstep, vec3 } = TSL as any;

let activeRg: ReactingGround | null = null;
export function setCurbsideReactGround(rg: ReactingGround | null): void {
  activeRg = rg;
}
export function getCurbsideReactGround(): ReactingGround | null {
  return activeRg;
}

/**
 * Apply tire/bootprint relief & tint straight into Curbside's terrain color (sand, snow, grass, dirt).
 * Uses screen-space `dFdx`/`dFdy` slope shading so it performs ONLY 1 texture fetch (`deform`)!
 */
export function applyReactGroundToTerrainColor(colorNode: N, worldXZ: N, isSnowLike: N): N {
  const rg = activeRg;
  if (!rg) return colorNode;
  const { deform, fade, enabled } = rg.sampleDeform(worldXZ);
  const wMask = fade.mul(enabled);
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
 * Carve tire/bootprints through fresh snow on paved roads ONLY (dry paved asphalt is untouched).
 * Returns the adjusted snow coverage factor `s` using 1 single texture fetch.
 */
export function applyReactGroundToRoadSnow(snowMask: N, worldXZ: N, roadSnowAmt: N): N {
  const rg = activeRg;
  if (!rg) return snowMask;
  const { deform, fade, enabled } = rg.sampleDeform(worldXZ);
  const hasSnow = smoothstep(0.08, 0.32, roadSnowAmt);
  const clear = clamp(deform.r.mul(1.25).mul(fade).mul(enabled).mul(hasSnow), 0, 0.92);
  return snowMask.mul(float(1).sub(clear));
}
