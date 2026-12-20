import { clamp, dot, exp, float, max, mix, pow, smoothstep, sqrt, vec3 } from 'three/tsl';
import type { CloudUniforms } from './clouds';

type N = any;

/** Henyey–Greenstein relative to isotropic radiance. |g| < 1 keeps the forward peak finite. */
function lobe(mu: N, g: number): N {
  const q = float(1 + g * g).sub(mu.mul(2 * g));
  return float(1 - g * g).div(q.mul(sqrt(q)));
}

type FormationSky = Pick<CloudUniforms, 'sunDir' | 'sunCol' | 'rain' | 'skyTop' | 'skyHoriz' | 'skyShadow'>;

/**
 * Precompute the angular terms once for the whole ray. The returned function shades
 * a sample before view opacity. It reads only the cached field and the sky uniforms.
 */
export function formationLighting(u: FormationSky, rd: N, haze: N) {
  const mu = clamp(dot(rd, u.sunDir), -1, 1).toVar();
  // A narrow solar aureole, a much weaker backward reflection and a broad pedestal.
  // The transported orders have lost most of the incident directional preference.
  const forward = lobe(mu, 0.68).toVar();
  const primary = forward.mul(0.23).add(lobe(mu, -0.23).mul(0.09)).add(0.59).toVar();
  const broad = lobe(mu, 0.29).mul(0.2).add(0.8).toVar();
  const day = smoothstep(-0.07, 0.13, u.sunDir.y);
  const key = u.sunCol.mul(day).toVar();

  // Haze follows the same horizon and zenith as the weather decks. Shallow
  // rays and precipitation both lengthen the effective aerosol path.
  const zenith = smoothstep(-0.02, 0.55, rd.y).toVar();
  const airLight = mix(u.skyHoriz, u.skyTop, zenith)
    .mul(0.6)
    .add(key.mul(forward.mul(0.029)))
    .toVar();
  const extinction = mix(float(0.000017), float(0.000006), zenith)
    .add(u.rain.mul(0.000014))
    .mul(max(haze, 0))
    .negate()
    .toVar();
  const shade = u.skyShadow.mul(0.145).toVar();
  const skylight = u.skyTop.mul(0.16).toVar();

  return (
    field: N,
    thickness: N,
    fineDensity: N,
    detail: N,
    bounce: N,
    metres: N,
    sunVisibility: N = float(1),
    flash: N = float(0),
  ): N => {
    const vis = pow(max(field.g, 0.001), thickness).toVar();
    const micro = exp(max(0, fineDensity.sub(0.34)).mul(detail).mul(-1.45).mul(thickness));
    const vis2 = vis.mul(vis).toVar();
    const direct = vis2.mul(vis2).mul(vis).mul(primary).mul(micro).mul(4.45);
    const scattered = field.a.mul(0.5).add(vis.mul(0.22)).mul(broad).mul(bounce);
    // A neighbouring cell screens the solar beam more strongly than the sky
    // hemisphere. Keep the locally emitted lightning independent of both.
    const radiance = key
      .mul(direct.mul(sunVisibility).add(scattered.mul(sqrt(max(0, sunVisibility)))))
      .add(shade)
      .add(skylight.mul(field.b))
      .add(vec3(0.69, 0.8, 1).mul(flash));
    return mix(airLight, radiance, exp(extinction.mul(metres)));
  };
}
