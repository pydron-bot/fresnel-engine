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
  // Heat is normalized VFX state; combining heat and flame life spreads the Planck LUT from
  // almost white at the hot foot/core (~3900-4400 K), through orange (~2000 K), to dark red tips (~950 K).
  let heat = max(0.0, field.y);
  let life = clamp(field.z, 0.0, 1.0);
  let tipFactor = smoothstep(0.06, 0.88, life);
  let energy = clamp(pow(heat / (heat + 1.15), 1.35) * (0.42 + 0.78 * tipFactor), 0.0, 1.0);
  let kelvin = 850.0 + energy * (fire.w - 850.0);
  let size = f32(textureDimensions(lut).x);
  let coordinate = (clamp((kelvin - 500.0) / 9500.0, 0.0, 1.0) * (size - 1.0) + .5) / size;
  let spectrum = textureSampleLevel(lut, linearSampler, vec2f(coordinate, .5), 0);
  // Preserve steep Planck falloff below 1800 K so cool outer smoke stays charcoal (no pink halo)
  // while compressing positive log2 radiance above 1800 K into ~1.0x orange .. ~4.5x near-white core.
  let logRad = select(spectrum.a * 0.72, spectrum.a * 0.19, spectrum.a > 0.0);
  let thermal = spectrum.rgb * exp2(clamp(logRad, -12.0, 2.2));
  // White retains the natural spectrum. Saturated artist colors progressively
  // replace its chromaticity, without claiming to model chemical line spectra.
  let tintPeak = max(fire.x, max(fire.y, fire.z));
  let saturation = 1.0 - min(fire.x, min(fire.y, fire.z)) / max(tintPeak, .000001);
  let peak = max(thermal.x, max(thermal.y, thermal.z));
  let colored = mix(thermal * tintPeak, fire.xyz * peak, saturation);
  return colored * source * optical.y;
}
`;
