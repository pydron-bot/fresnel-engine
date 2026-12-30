/** Smooth edges for a picture with one sample a pixel. */
import type { Texture } from 'three/webgpu';
import { abs, clamp, dot, If, max, min, vec2, vec3 } from 'three/tsl';
import { read, square } from './read';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/**
 * The picture at a place, smoothed along the edge that runs through it (after Lottes' FXAA). `w` stays the pixel's own.
 * It works on light before tone mapping, so each look is first drawn together as the eye will see it, and spread again at
 * the end: or one bright pixel would win over all beside it. Inside an `Fn`; even ground costs five looks, an edge nine.
 */
export function smoothEdges(picture: Texture, st: N, texel: N, exposure: N): N {
  const grey = vec3(0.2126, 0.7152, 0.0722);
  const seen = (x: number, y: number): N => {
    const c = max(read(picture, st.add(vec2(x, y).mul(texel))).rgb, 0).mul(exposure).toVar(), l: N = dot(c, grey);
    return l.div(l.add(1));
  };
  const drawn = (at: N): N => {
    const c: N = max(read(picture, at).rgb, 0).toVar();
    return c.div((dot(c, grey) as N).mul(exposure).add(1));
  };
  const out: N = read(picture, st).toVar(), l: N = dot(max(out.rgb, 0) as N, grey).mul(exposure).toVar(), here: N = l.div(l.add(1)).toVar();
  const a: N = seen(-1, -1).toVar(), b: N = seen(1, -1).toVar(), c: N = seen(-1, 1).toVar(), d: N = seen(1, 1).toVar();
  const least: N = min(here, min(min(a, b), min(c, d))).toVar(), most: N = max(here, max(max(a, b), max(c, d))).toVar();
  If(most.sub(least).greaterThan(max(most.mul(0.125), 0.03)), () => {
    const way: N = vec2(c.add(d).sub(a).sub(b), a.add(c).sub(b).sub(d)).toVar(), little = max(a.add(b).add(c).add(d).mul(0.03125), 1 / 128);
    way.assign(clamp(way.div(min(abs(way.x), abs(way.y)).add(little)), -8, 8).mul(texel));
    const back: N = drawn(st.sub(way.mul(0.5))).toVar(), ahead: N = drawn(st.add(way.mul(0.5))).toVar();
    // Another thing at both ends: a window or a star no longer than the look. That would fray, so it stays as it is.
    const light = (c: N): N => dot(c, grey).mul(exposure), off = light(back).sub(here).mul(light(ahead).sub(here));
    If(off.lessThan(square(most.sub(least).mul(0.25))), () => {
      const near: N = drawn(st.sub(way.mul(1 / 6))).add(drawn(st.add(way.mul(1 / 6)))).mul(0.5).toVar(), wide: N = near.add(back.add(ahead).mul(0.5)).mul(0.5).toVar(), bright: N = light(wide).toVar();
      // The wider look only where it has not run over onto something else.
      If(bright.lessThan(least).or(bright.greaterThan(most)), () => { wide.assign(near); });
      out.rgb.assign(wide.div(max(light(wide).oneMinus(), 1e-4)));
    });
  });
  return out;
}
