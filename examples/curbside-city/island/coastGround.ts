/**
 * The ground of a town by the sea in relief (`MapTerrain.sea`): lawns, rock where it is steep, and the paving between
 * buildings and streets: a black and white wave along the squares, boards on the walk by the beach, tiles before the
 * shops. The sea, its surf and the sand stay `islandGround.ts`'.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import type { Steps } from '../../../src/core/steps';
import { worldLight, type CityMapFile, type WorldLift } from '../../../src/kits/urban/index';
import { cityLawn, islandGrass } from './grassTsl';
import type { IslandField } from './islandField';
import { FORECOURT, PAVED, pavedAt, pavingOf, pavingOfSteps, planPaving, type CoastPaving } from './paving';
export { FORECOURT, PAVED, pavedAt, pavingOf, planPaving, type CoastPaving };
import { rock } from './mountainLand';
import { islandEnv, srgb, ubBand, ubHash, ubNoise, type N } from './ubTsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { abs, clamp, float, floor, fract, If, ivec2, max, mix, positionWorld, cameraPosition, normalize, pow, sin, smoothstep, texture, textureLoad, vec2, vec3 } = TSL as any;

/** The paving's edge is known this far to either side, m. */
const EDGE = 8;

export interface CoastGround { land(w: N, sand: N, wpx: N, glow: N): N; /** 1 behind a quay's wall and under a deck, where the shore keeps to its line. */ kept(w: N): N; dispose(): void }

/** The shore's ground, a piece at a time. */
export function* createCoastGroundSteps(map: CityMapFile, f: IslandField, lift: WorldLift): Steps<CoastGround> {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  const plan = yield* pavingOfSteps(map, f), data = new Uint8Array(f.cols * f.rows * 4);
  let since = now();
  for (let i = 0; i < f.cols * f.rows; i++) {
    data[i * 4] = Math.round(Math.max(0, Math.min(1, plan.edge[i] / (2 * EDGE) + 0.5)) * 255);
    data[i * 4 + 1] = Math.round(plan.open[i] * 255);
    data[i * 4 + 2] = plan.kind[i];
    data[i * 4 + 3] = 255;
    if ((i & 16383) === 16383 && now() - since >= 4) { yield 'the ground'; since = now(); }
  }
  const tex = new THREE.DataTexture(data, f.cols, f.rows, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  const origin = vec2(f.minX, f.minZ), size = vec2(f.cols * f.cell, f.rows * f.cell);

  const land = TSL.Fn(([w, sand, wpx, glow]: [N, N, N, N]): N => {
    const here = (texture(tex, w.sub(origin).div(size)) as N).level(0).toVar();
    const cell = floor(w.sub(origin).div(f.cell));
    const code = floor((textureLoad(tex, ivec2(clamp(cell, vec2(0), vec2(f.cols - 1, f.rows - 1)))) as N).b.mul(255).add(0.5)).toVar();
    const lawn = code.greaterThan(7.5).or(abs(code.sub(PAVED.lawn)).lessThan(0.5));
    const kind = code.mod(8).toVar();
    const px = max(wpx, 0.01).toVar();
    const edge = here.r.sub(0.5).mul(2 * EDGE).toVar(), on = smoothstep(px.negate(), px, edge).mul(smoothstep(0.5, 0.9, kind)).toVar();
    on.mulAssign(abs(kind.sub(PAVED.lawn)).lessThan(0.5).select(0, 1));
    const c = vec3(0).toVar();
    If(on.lessThan(1), () => {
      If(lawn, () => { c.assign(cityLawn(w, w.x.add(w.y.mul(0.3)), 1)); }).Else(() => { c.assign(islandGrass(w, sand)); });
      // Bare rock where nothing holds.
      const up = lift.normalNode(w, true).y, steep = float(1).sub(smoothstep(0.74, 0.86, up.add(ubNoise(w.mul(0.16)).sub(0.5).mul(0.12)))).toVar();
      If(steep.greaterThan(0.003), () => { c.assign(mix(c, rock(w, lift.heightNode(w, true)).mul(vec3(1.12, 1, 0.86)), steep)); });
    });
    If(on.greaterThan(0), () => {
      const p = vec3(0).toVar(), fine = float(1).sub(smoothstep(0.02, 0.14, px)).toVar();
      const grain = ubNoise(w.mul(7.3)).mul(0.6).add(ubNoise(w.mul(19)).mul(0.4)).sub(0.5).mul(fine).toVar();
      const joint = (q: N, wide: number): N => { const e = abs(fract(q).sub(0.5)); return smoothstep(float(0.5 - wide).sub(px), float(0.5 - wide).add(px), max(e.x, e.y)); };
      If(kind.lessThan(1.5), () => {
        // Tiles: sand and shell, a coral one here and there, laid on the slant.
        const q = vec2(w.x.add(w.y), w.x.sub(w.y)).mul(0.7071 / 0.9).toVar(), id = ubHash(floor(q)).toVar();
        const tile = mix(srgb(0.83, 0.77, 0.68), srgb(0.89, 0.85, 0.78), id);
        p.assign(mix(tile, srgb(0.85, 0.6, 0.52), smoothstep(0.86, 0.87, id).mul(0.75)));
        p.mulAssign(float(1).sub(joint(q, 0.018).mul(fine).mul(0.35)));
      }).ElseIf(kind.lessThan(2.5), () => {
        // The wave: small stones, light and dark, in long curves along the front.
        const s = w.x.add(sin(w.y.mul(0.62)).mul(0.62)).div(1.9).toVar(), band = abs(fract(s).sub(0.5)).toVar(), soft = max(px.div(1.9), 0.004);
        const stripe = smoothstep(float(0.25).sub(soft), float(0.25).add(soft), band);
        const near = float(1).sub(smoothstep(0.35, 1, px));
        p.assign(mix(srgb(0.9, 0.87, 0.81), mix(srgb(0.55, 0.56, 0.57), srgb(0.3, 0.33, 0.36), near), stripe.mul(near).add(float(0.45).mul(float(1).sub(near)))));
        const q = w.mul(9).toVar();
        p.mulAssign(float(1).sub(joint(q, 0.06).mul(fine).mul(0.3)).add(ubHash(floor(q)).sub(0.5).mul(0.14).mul(fine)));
      }).ElseIf(kind.lessThan(3.5), () => {
        // Boards across the walk, silver from the salt.
        const q = vec2(w.y.div(0.19), w.x.div(3.1).add(floor(w.y.div(0.19)).mul(0.37))).toVar(), id = ubHash(floor(q)).toVar();
        const near = float(1).sub(smoothstep(0.04, 0.16, px));
        p.assign(mix(srgb(0.66, 0.57, 0.46), srgb(0.78, 0.71, 0.6), mix(0.5, id, near)));
        p.mulAssign(ubNoise(vec2(w.x.mul(1.3), w.y.mul(26))).mul(0.22).mul(near).add(0.86));
        p.mulAssign(float(1).sub(smoothstep(0.4, 0.5, abs(fract(q.x).sub(0.5))).mul(near).mul(0.55)));
      }).Else(() => {
        p.assign(srgb(0.37, 0.37, 0.39).mul(ubNoise(w.mul(0.4)).mul(0.2).add(0.9)));
      });
      p.mulAssign(grain.mul(0.16).add(1).mul(ubNoise(w.mul(0.09)).mul(0.12).add(0.93)));
      // A border of pale stone round it all.
      p.assign(mix(p, srgb(0.93, 0.9, 0.84), ubBand(edge, 0.12, 0.5, px).mul(0.85)));
      // Rain: darker, and the sky in it.
      const wet = islandEnv.wetness.mul(0.85).toVar();
      p.mulAssign(float(1).sub(wet.mul(0.42)));
      const v = normalize(cameraPosition.sub(positionWorld)), pool = smoothstep(0.42, 0.7, ubNoise(w.mul(0.33)));
      glow.addAssign(worldLight.skyTint.mul(wet).mul(on).mul(pow(float(1).sub(max(v.y, 0)), 4).mul(0.5).add(0.02)).mul(pool.mul(0.7).add(0.3)).mul(float(1).sub(worldLight.night.mul(0.6))));
      c.assign(mix(c, p, on));
    });
    return c.mul(here.g);
  });
  return {
    land: (w, sand, wpx, glow) => land(w, sand, wpx, glow),
    kept: (w) => smoothstep(0.15, 0.5, lift.heightNode(w).sub(lift.heightNode(w, true))),
    dispose: () => tex.dispose(),
  };
}
