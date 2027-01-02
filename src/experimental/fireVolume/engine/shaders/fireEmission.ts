/*
 * Adapted from threejs-fire-pro (https://github.com/dgreenheck/threejs-fire-pro, commit c284f0b).
 * Copyright (c) 2026 Daniel Greenheck
 * Licensed under the MIT License (full text in ASSETS_CREDITS.md under "Code attributions").
 */
export const fireEmissionWgsl = /* wgsl */ `// Shared by the camera raymarch, volume lighting and surface-light reduction.
// The lifetime/heat state is normalized VFX data. These coefficients are an artist
// display mapping, while Planck/CIE spectra and volume transport remain separate.
// Burning activity is a proxy for unresolved hot absorbing particles. Use the
// same coefficient in j = sigma_a * B(T) and in Beer attenuation (Kirchhoff's
// law); adding blackbody emission with zero absorption made thick fire additive.
// The fields hold smoke, heat, flame lifetime and fuel; fuel is never drawn.
// A flame's glow, from 0 to 1, at lifetime \`life\`: full until the last fifth of its life,
// then fading out with it.
fn fireProGlow(life: f32) -> f32 {
  return clamp(life * 5.0, 0.0, 1.0);
}

fn fireProFlameAbsorption(field: vec4f, flameOpacity: f32) -> f32 {
  return fireProGlow(field.z) * flameOpacity;
}

fn fireProExtinction(field: vec4f, optical: vec4f, flameOpacity: f32) -> f32 {
  return max(0.0, field.x) * optical.x + fireProFlameAbsorption(field, flameOpacity);
}

fn fireProEmission(
  field: vec4f,
  smoke: vec4f,
  fire: vec4f,
  optical: vec4f,
  flameOpacity: f32,
  lut: texture_2d<f32>,
  linearSampler: sampler
) -> vec3f {
  if optical.y <= 0.0 {
    return vec3f(0);
  }
  // Smoke albedo splits its extinction into scattering and absorption. Burning
  // particles add absorption/emission only; they do not scatter ambient light.
  let absorption = (1.0 - smoke.xyz) * max(0.0, field.x) * optical.x;
  let source = absorption * smoke.w + fireProFlameAbsorption(field, flameOpacity);
  if all(source == vec3f(0)) {
    return vec3f(0);
  }
  // Heat is normalized VFX state (steady-state car core reaches heat ~4-12, body ~1.3-3.5, tips ~0.2-1.2).
  // Restrict incandescent white strictly to the hot foot (high life AND high heat), hold the rising body
  // in rich saturated orange (~1300-2100 K at AgX-friendly radiance), and cool tips to deep dark red (~900-1150 K).
  let heat = max(0.0, field.y);
  let life = clamp(field.z, 0.0, 1.0);
  let tipMask = smoothstep(0.05, 0.22, life) * clamp(life * 4.5, 0.0, 1.0);
  if tipMask <= 0.0 {
    return vec3f(0);
  }
  let tipFactor = smoothstep(0.10, 0.95, life);
  let foot = smoothstep(0.87, 0.99, life) * smoothstep(3.0, 8.0, heat);
  let hNorm = pow(heat / (heat + 2.5), 1.05);
  let energy = clamp(hNorm * (0.20 + 0.56 * tipFactor) * 0.72 + foot * 0.65, 0.0, 1.0);
  let kelvin = 850.0 + energy * (fire.w - 850.0);
  let size = f32(textureDimensions(lut).x);
  let coordinate = (clamp((kelvin - 500.0) / 9500.0, 0.0, 1.0) * (size - 1.0) + .5) / size;
  let spectrum = textureSampleLevel(lut, linearSampler, vec2f(coordinate, .5), 0);
  // Keep orange/red radiance below AgX's desaturation knee while boosting the white foot crisply.
  let logRad = select(spectrum.a * 0.28, spectrum.a * 0.12, spectrum.a > 0.0);
  let radScale = 0.76 + foot * 2.2;
  let satBoost = (1.0 - foot) * smoothstep(880.0, 1180.0, kelvin);
  let chroma = vec3f(spectrum.r, spectrum.g * (1.0 - 0.36 * satBoost), spectrum.b * (1.0 - 0.88 * satBoost));
  let thermal = chroma * exp2(clamp(logRad, -10.0, 1.8)) * radScale * tipMask;
  // White retains the natural spectrum. Saturated artist colors progressively
  // replace its chromaticity, without claiming to model chemical line spectra.
  let tintPeak = max(fire.x, max(fire.y, fire.z));
  let saturation = 1.0 - min(fire.x, min(fire.y, fire.z)) / max(tintPeak, .000001);
  let peak = max(thermal.x, max(thermal.y, thermal.z));
  let colored = mix(thermal * tintPeak, fire.xyz * peak, saturation);
  return colored * source * optical.y;
}
`;
