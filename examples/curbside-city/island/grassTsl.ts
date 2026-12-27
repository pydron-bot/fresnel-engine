/**
 * The original's island grass (`render/island/grassGlsl.ts` `islandGrass`) and the country's grounds
 * (`render/island/ruralGlsl.ts`) in TSL, 1:1: the ground (`islandGround.ts`), the boulevard's median and the
 * country roads' verges (`islandPaving.ts`) all paint from these.
 */
import * as TSL from 'three/tsl';
// TSL's typings fight a shader this size (int/float/bool unions): checked by building it on both backends.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { cameraPosition, dot, float, floor, fwidth, If, length, max, mix, positionWorld, select, smoothstep, step, uniform, vec2, vec3 } = TSL as any;
import { snowSparkle, worldLight } from '../../../src/kits/urban/index';
import { islandEnv, mat2mul, srgb, ubFbm, ubHash, ubNoise, type N } from './ubTsl';

const _softStreaks = () => typeof location !== 'undefined' && new URLSearchParams(location.search).get('grass') === '1';

/** `?snowsparkle=0` disables crystalline snow glints in Northridge and Northpass for benchmarking. */
export const snowSparkleOn = uniform(typeof location === 'undefined' || new URLSearchParams(location.search).get('snowsparkle') !== '0' ? 1 : 0);

/** `islandGrass(w, sand)`: sand is the signed distance into the beach's sand (−100 well inland). */
export function islandGrass(w: N, sand: N): N {
  const px = length(fwidth(w)).toVar();
  const patchy = ubFbm(w.mul(0.045));
  const hue = ubNoise(w.mul(0.021).add(3));
  const lush = mix(srgb(0.27, 0.53, 0.19), srgb(0.24, 0.5, 0.26), hue);
  const grass = mix(lush, srgb(0.47, 0.6, 0.25), smoothstep(0.4, 0.78, patchy)).toVar();
  const nearSand = float(1).sub(smoothstep(2, 16, float(sand).negate()));
  const dry = smoothstep(0.62, 0.8, ubFbm(w.mul(0.11).add(31)).add(nearSand.mul(0.25))).toVar();
  grass.assign(mix(grass, srgb(0.64, 0.6, 0.36), dry.mul(0.55)));
  const tuft = ubNoise(w.mul(2.1).add(5)).mul(0.6).add(ubNoise(w.mul(4.7).add(9)).mul(0.4)).toVar();
  grass.mulAssign(tuft.mul(0.3).add(0.8));
  const weedy = smoothstep(0.58, 0.72, ubFbm(w.mul(0.18).add(13))).toVar();
  const clover = smoothstep(0.45, 0.6, ubNoise(w.mul(6.5).add(2))).mul(weedy);
  grass.assign(mix(grass, srgb(0.17, 0.4, 0.2), clover.mul(0.6)));
  const bare = smoothstep(0.55, 0.3, tuft.add(0.45).sub(nearSand.mul(0.5)).sub(dry.mul(0.2))).toVar();
  If(bare.greaterThan(0.001), () => {
    grass.assign(mix(grass, srgb(0.7, 0.62, 0.45).mul(ubNoise(w.mul(9)).mul(0.15).add(0.85)), bare.mul(0.8)));
  });
  const coarse = float(_softStreaks() ? 0.14 : 1).mul(float(1).sub(smoothstep(0.1, 0.3, px))).toVar();
  const fine = float(_softStreaks() ? 0.12 : 1).mul(float(1).sub(smoothstep(0.035, 0.12, px))).toVar();
  const blades = float(0.5).toVar();
  const weight = float(0).toVar();
  If(coarse.greaterThan(0), () => {
    const wt = vec3(ubNoise(w.mul(0.16).add(21)), ubNoise(w.mul(0.16).add(43)), ubNoise(w.mul(0.16).add(65))).toVar();
    wt.assign(wt.mul(wt).mul(wt).mul(wt));
    wt.divAssign(wt.x.add(wt.y).add(wt.z));
    const d1 = mat2mul(0.82, 0.57, -0.57, 0.82, w).toVar();
    const d2 = mat2mul(0.28, 0.96, -0.96, 0.28, w).toVar();
    const d3 = mat2mul(-0.6, 0.8, -0.8, -0.6, w).toVar();
    const big = dot(wt, vec3(ubNoise(d1.mul(vec2(1.6, 11))), ubNoise(d2.mul(vec2(1.6, 11)).add(3)), ubNoise(d3.mul(vec2(1.6, 11)).add(5)))).toVar();
    blades.assign(mix(0.5, big, coarse));
    If(fine.greaterThan(0), () => {
      const small = dot(wt, vec3(ubNoise(d1.mul(vec2(4, 30))), ubNoise(d2.mul(vec2(4, 30)).add(7)), ubNoise(d3.mul(vec2(4, 30)).add(13))));
      blades.assign(mix(blades, small.mul(0.65).add(big.mul(0.35)), fine));
    });
    weight.assign(max(coarse.mul(0.6), fine));
  });
  const night = worldLight.night;
  const gust = select(
    night.lessThan(0.99),
    smoothstep(0.55, 0.85, ubNoise(w.mul(0.07).sub(worldLight.time.mul(vec2(0.55, 0.22))))).mul(float(1).sub(night)),
    float(0),
  );
  const tips = mix(grass.mul(1.25), srgb(0.7, 0.78, 0.45), gust.mul(0.35).add(0.25));
  grass.assign(mix(grass.mul(0.72), tips, mix(0.42, smoothstep(0.25, 0.8, blades), weight.mul(float(1).sub(bare.mul(0.7))))));
  if (_softStreaks()) {
    // Bring bare ground beyond the blade ring UP to match Round 2's warm sunlit tips & golden straw patches!
    const strawPatch = smoothstep(0.42, 0.78, ubFbm(w.mul(0.085).add(11.3)));
    const dapple = ubNoise(w.mul(0.48)).mul(0.55).add(ubNoise(w.mul(1.3).add(7)).mul(0.45));
    const warmTips = mix(grass.mul(vec3(1.12, 1.08, 0.72)), srgb(0.76, 0.72, 0.34), strawPatch.mul(0.52).add(0.18));
    grass.assign(mix(grass, warmTips, float(0.44).mul(float(1).sub(bare.mul(0.65)))));
    grass.mulAssign(mix(float(0.90), float(1.10), dapple));
  }
  If(px.lessThan(0.3), () => {
    const cell = floor(w.div(0.8)).toVar();
    const h = ubHash(cell.add(71)).toVar();
    If(h.lessThan(weedy.mul(0.12).add(0.012)), () => {
      const at = cell.add(0.2).add(vec2(ubHash(cell.add(3)), ubHash(cell.add(5))).mul(0.6)).mul(0.8);
      const r = max(0.035, px.mul(0.45));
      const spot = float(1).sub(smoothstep(r, r.add(px.mul(1.5)), length(w.sub(at))));
      const k = h.mul(97).fract();
      const petal = select(k.lessThan(0.5), srgb(0.95, 0.93, 0.85), select(k.lessThan(0.8), srgb(0.95, 0.8, 0.25), srgb(0.75, 0.6, 0.9)));
      grass.assign(mix(grass, petal, spot.mul(float(1).sub(smoothstep(0.15, 0.3, px)))));
    });
  });
  return grass;
}

/** `forestFloor`. */
function forestFloor(w: N, px: N): N {
  const big = ubFbm(w.mul(0.07)).toVar();
  const litter = mix(srgb(0.2, 0.15, 0.09), srgb(0.27, 0.2, 0.12), ubNoise(w.mul(0.9)));
  const moss = mix(srgb(0.12, 0.2, 0.09), srgb(0.17, 0.27, 0.11), ubNoise(w.mul(1.3).add(4)));
  const c = mix(litter, moss, smoothstep(0.35, 0.72, big)).toVar();
  const fine = float(1).sub(smoothstep(0.06, 0.25, px)).toVar();
  If(fine.greaterThan(0.001), () => {
    const fern = smoothstep(0.62, 0.8, ubNoise(w.mul(3.1).add(17))).mul(smoothstep(0.5, 0.7, big));
    c.assign(mix(c, srgb(0.2, 0.36, 0.12), fern.mul(0.7).mul(fine)));
    c.mulAssign(mix(0.5, ubNoise(w.mul(vec2(7, 2.3)).add(3)), fine).mul(0.3).add(0.85));
    const root = ubNoise(w.mul(0.7).add(9)).sub(0.5).abs();
    c.assign(mix(c, srgb(0.12, 0.09, 0.06), float(1).sub(smoothstep(0, 0.02, root)).mul(smoothstep(0.6, 0.8, ubNoise(w.mul(0.23).add(2)))).mul(0.45).mul(fine)));
  });
  return c;
}

/** `meadow`. */
function meadow(w: N, px: N, g0: N): N {
  const gold = smoothstep(0.35, 0.75, ubFbm(w.mul(0.03).add(7)));
  const g = mix(g0.mul(vec3(0.85, 0.95, 0.75)), g0.mul(vec3(1.15, 1, 0.55)), gold).mul(vec3(0.86, 0.92, 0.84)).toVar();
  if (_softStreaks()) {
    // Match Round 2's warm golden-olive meadow & drifting light/dark grass + straw patches across the whole plain.
    const straw = smoothstep(0.34, 0.74, ubFbm(w.mul(0.058).add(19.1)));
    const macroPatch = ubFbm(w.mul(0.032).add(7.3));
    const darkMoss = smoothstep(0.30, 0.68, ubFbm(w.mul(0.11).add(41.7)));
    const tone = ubNoise(w.mul(0.36).add(3.1)).mul(0.55).add(ubNoise(w.mul(1.15).add(11.7)).mul(0.45));
    const warmMeadow = mix(g0.mul(vec3(0.92, 0.98, 0.56)), srgb(0.62, 0.58, 0.28), straw.mul(0.68).add(0.16));
    g.assign(mix(g, warmMeadow, float(0.76)));
    // Carry matching light & dark patches far beyond the standing grass ring so no round island reads.
    g.mulAssign(mix(float(0.74), float(1.16), macroPatch));
    g.mulAssign(mix(float(0.78), float(1.06), darkMoss));
    g.mulAssign(mix(float(0.86), float(1.12), tone));
  }
  const fine = float(1).sub(smoothstep(0.03, 0.12, px)).toVar();
  If(fine.greaterThan(0.001), () => {
    const lupine = smoothstep(0.86, 0.9, ubNoise(w.mul(9.1).add(2))).mul(smoothstep(0.6, 0.78, ubNoise(w.mul(0.2).add(1))));
    const brush = smoothstep(0.87, 0.91, ubNoise(w.mul(8.3).add(31))).mul(smoothstep(0.62, 0.8, ubNoise(w.mul(0.17).add(8))));
    g.assign(mix(g, srgb(0.44, 0.36, 0.66), lupine.mul(fine).mul(0.75)));
    g.assign(mix(g, srgb(0.72, 0.3, 0.2), brush.mul(fine).mul(0.75)));
  });
  return g;
}

/** `gravel`. */
export function gravel(w: N, px: N): N {
  const fine = float(1).sub(smoothstep(0.04, 0.18, px)).toVar();
  const c = mix(srgb(0.47, 0.44, 0.39), srgb(0.55, 0.51, 0.44), ubNoise(w.mul(0.5))).toVar();
  If(fine.greaterThan(0.001), () => {
    const stones = ubNoise(w.mul(9)).mul(0.6).add(ubNoise(w.mul(21)).mul(0.4));
    c.mulAssign(mix(1, stones.mul(0.5).add(0.75), fine));
  });
  c.assign(mix(c, srgb(0.3, 0.33, 0.24), smoothstep(0.62, 0.8, ubFbm(w.mul(0.12).add(5))).mul(0.5)));
  return c;
}

/** `dirt`. */
export function dirt(w: N): N {
  const wet = islandEnv.wetness;
  const c = mix(srgb(0.4, 0.3, 0.2), srgb(0.5, 0.38, 0.25), ubNoise(w.mul(0.35))).toVar();
  c.mulAssign(ubNoise(w.mul(3.3).add(7)).mul(0.24).add(0.88));
  const mud = wet.mul(smoothstep(0.45, 0.7, ubFbm(w.mul(0.15).add(3))));
  c.assign(mix(c, srgb(0.22, 0.16, 0.1), wet.mul(0.5)));
  c.assign(mix(c, srgb(0.16, 0.14, 0.12), mud.mul(0.7)));
  return c;
}

/**
 * `ruralGround(w, px)`: the country's ground kind at w from the field's kind texture (`kindAt(cell)`: a node
 * reading the byte at an integer cell), jittered, drawn.
 */
export function ruralGround(w: N, px: N, kindAt: (cell: N) => N, origin: N, cell: number, phone = false): N {
  const j = vec2(ubNoise(w.mul(0.19)), ubNoise(w.mul(0.19).add(7.7))).sub(0.5);
  const c2 = floor(w.add(j.mul(cell * 1.6)).sub(origin).div(cell));
  const kind = floor(kindAt(c2).mul(255).add(0.5)).toVar();
  const c = vec3(0).toVar();
  If(kind.greaterThan(2.5).and(kind.lessThan(4.5)), () => {
    c.assign(select(kind.lessThan(3.5), gravel(w, px), dirt(w)));
  }).Else(() => {
    const forest = kind.lessThan(0.5).or(kind.greaterThan(5.5));
    const lawn = kind.greaterThan(4.5).and(kind.lessThan(5.5));
    const m = select(forest, float(0), select(kind.lessThan(1.5), smoothstep(0.35, 0.7, ubFbm(w.mul(0.05).add(2))).mul(0.8), float(1))).toVar();
    const f = vec3(0).toVar();
    If(m.lessThan(1), () => {
      f.assign(forestFloor(w, px));
    });
    const g = vec3(0).toVar();
    If(m.greaterThan(0), () => {
      g.assign(islandGrass(w, float(-100)));
      If(lawn.not(), () => {
        g.assign(meadow(w, px, g).mul(select(kind.lessThan(1.5), float(0.8), float(1))));
      });
    });
    c.assign(mix(f, g, m));
  });
  c.mulAssign(float(1).sub(islandEnv.wetness.mul(0.2)));
  const under = select(kind.lessThan(0.5).or(kind.greaterThan(5.5)), float(0.8), select(kind.lessThan(1.5), float(0.9), float(1)));
  const s = ubFbm(w.mul(0.09).add(9)).mul(0.9).add(0.55).mul(islandEnv.snow).mul(1.4).sub(0.25).clamp(0, 0.95).mul(under).mul(ubNoise(w.mul(2.9)).mul(0.2).add(0.8));
  const mask = s.mul(step(0.0001, islandEnv.snow)).toVar();
  const snowCol = srgb(0.8, 0.82, 0.86).mul(ubNoise(w.mul(1.7)).mul(0.08).add(0.94));
  const sparkle = snowSparkle({
    worldXZ: w,
    toCamera: cameraPosition.sub(positionWorld),
    lightDir: islandEnv.lightDir,
    snowMask: mask,
    night: worldLight.night,
    enabled: snowSparkleOn,
    intensity: 1.35,
    maxDist: 58,
    compact: phone,
  });
  return mix(c, snowCol, mask).add(sparkle);
}

/** `cityLawn(w, u, mown)`: the City's park lawns (mown stripes along u) and its verges (mown 0). */
export function cityLawn(w: N, u: N, mown: number): N {
  const px = length(fwidth(w)).toVar();
  const grass = mix(srgb(0.25, 0.49, 0.16), srgb(0.22, 0.47, 0.22), ubNoise(w.mul(0.03).add(7))).toVar();
  grass.assign(mix(grass, srgb(0.44, 0.56, 0.22), smoothstep(0.55, 0.85, ubFbm(w.mul(0.05).add(2))).mul(0.55)));
  const worn = smoothstep(0.68, 0.84, ubFbm(w.mul(0.09).add(17))).toVar();
  grass.assign(mix(grass, srgb(0.52, 0.47, 0.32), worn.mul(0.45)));
  const tuft = ubNoise(w.mul(2.3).add(5)).mul(0.6).add(ubNoise(w.mul(5.1).add(9)).mul(0.4));
  grass.mulAssign(tuft.mul(0.26).add(0.84));
  const weedy = smoothstep(0.55, 0.72, ubFbm(w.mul(0.2).add(13))).toVar();
  const clover = smoothstep(0.45, 0.6, ubNoise(w.mul(7).add(2))).mul(weedy);
  grass.assign(mix(grass, srgb(0.16, 0.4, 0.2), clover.mul(0.55)));
  const band = step(0.5, u.div(5).fract()).toVar();
  grass.mulAssign(mix(1, mix(0.9, 1.1, band), mown));
  const coarse = float(_softStreaks() ? 0.14 : 1).mul(float(1).sub(smoothstep(0.1, 0.3, px))).toVar();
  const fine = float(_softStreaks() ? 0.12 : 1).mul(float(1).sub(smoothstep(0.035, 0.12, px))).toVar();
  const blades = float(0.5).toVar();
  If(coarse.greaterThan(0), () => {
    const a = mix(mat2mul(0.82, 0.57, -0.57, 0.82, w), vec2(w.y, w.x).mul(band.mul(2).sub(1)), mown).toVar();
    const big = ubNoise(a.mul(vec2(1.6, 11)).add(3)).toVar();
    blades.assign(mix(0.5, big, coarse));
    If(fine.greaterThan(0), () => {
      blades.assign(mix(blades, ubNoise(a.mul(vec2(4.5, 32)).add(7)).mul(0.65).add(big.mul(0.35)), fine));
    });
  });
  const night = worldLight.night;
  const gust = select(night.lessThan(0.99), smoothstep(0.6, 0.88, ubNoise(w.mul(0.07).sub(worldLight.time.mul(vec2(0.5, 0.2))))).mul(float(1).sub(night)), float(0));
  const tips = mix(grass.mul(1.22), srgb(0.66, 0.78, 0.42), gust.mul(0.3).add(0.18));
  grass.assign(mix(grass.mul(0.76), tips, mix(0.42, smoothstep(0.25, 0.8, blades), max(coarse.mul(0.55), fine).mul(float(1).sub(worn.mul(0.5))))));
  If(px.lessThan(0.3), () => {
    const cell = floor(w.div(0.7)).toVar();
    const h = ubHash(cell.add(41)).toVar();
    If(h.lessThan(weedy.mul(0.1).add(0.008 + 0.02 * (1 - mown))), () => {
      const at = cell.add(0.2).add(vec2(ubHash(cell.add(3)), ubHash(cell.add(5))).mul(0.6)).mul(0.7);
      const r = max(0.03, px.mul(0.45));
      const spot = float(1).sub(smoothstep(r, r.add(px.mul(1.5)), length(w.sub(at))));
      const petal = select(h.mul(97).fract().lessThan(0.7), srgb(0.96, 0.95, 0.9), srgb(0.96, 0.84, 0.2));
      grass.assign(mix(grass, petal, spot.mul(float(1).sub(smoothstep(0.15, 0.3, px)))));
    });
  });
  return grass;
}
