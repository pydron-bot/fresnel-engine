/**
 * The last step: from pre-exposed light to the screen, as a rested eye at the wheel sees it.
 *  - rods: under 0.03 cd/m2 the picture is lifted (up to 6 x), loses its colour and turns a little blue. That is what
 *    makes trees, rock and fields beyond the lamps dark but readable, without any light that is not there;
 *  - highlights: a soft shoulder on the brightest channel, so a tail lamp stays red and only its heart goes pale;
 *  - dither (the engine's), or the dark sky would show steps.
 */
import { clamp, dot, exp, float, Fn, max, mix, pow, sRGBTransferOETF, uniform, vec3, vec4 } from 'three/tsl';
import { dither8Bit } from 'engine/webgpu/post/dither';
import { uExposure } from './units';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export const eye = { rods: uniform(1), dither: uniform(1) };

export function eyeNode(hdr: N): N {
  return Fn(() => {
    const c = max(hdr.rgb, 0).toVar();
    const lum = dot(c, vec3(0.2126, 0.7152, 0.0722)).toVar(), cd = lum.div(uExposure).toVar();
    const rod = float(1).div(float(1).add(pow(cd.div(0.03), 1.1))).mul(eye.rods).toVar();
    c.assign(mix(c, vec3(0.78, 0.98, 1.42).mul(lum), rod.mul(0.72)).mul(rod.mul(5).add(1)));
    // Shoulder: by the brightest channel, and part of it channel by channel.
    const most = max(max(c.r, c.g), max(c.b, 1e-6)).toVar();
    const curve = (x: N): N => float(1).sub(exp(x.mul(-1.25)));
    const kept = c.mul(curve(most).div(most)), burnt = vec3(curve(c.r), curve(c.g), curve(c.b));
    const shown = sRGBTransferOETF(clamp(mix(kept, burnt, 0.45), 0, 1) as N) as N;
    return vec4(mix(shown, dither8Bit(shown), eye.dither), 1);
  })();
}
