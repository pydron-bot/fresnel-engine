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
  // Heat is normalized VFX state (steady-state car core reaches heat ~4-12, body ~1.4-3.5, tips ~0.2-1.1).
  // Smooth, cliff-free progression keeps flames connected from the incandescent white-gold base (~3500-4200 K),
  // through a bright luminous orange body (~1500-2300 K) visible by both day and night, to deep dark red tips
  // (~900-1150 K), fading to exact zero on cool outer smoke (no pink/red halo).
  let heat = max(0.0, field.y);
  let life = clamp(field.z, 0.0, 1.0);
  let tipMask = smoothstep(0.04, 0.16, life);
  if tipMask <= 0.0 {
    return vec3f(0);
  }
  let lifeCurve = smoothstep(0.06, 0.94, life);
  let heatCurve = pow(heat / (heat + 2.2), 1.15);
  let eRaw = clamp(heatCurve * (0.28 + 0.88 * lifeCurve), 0.0, 1.0);
  let energy = pow(eRaw, 1.85);
  let kelvin = 900.0 + energy * (fire.w - 900.0);
  let size = f32(textureDimensions(lut).x);
  let coordinate = (clamp((kelvin - 500.0) / 9500.0, 0.0, 1.0) * (size - 1.0) + .5) / size;
  let spectrum = textureSampleLevel(lut, linearSampler, vec2f(coordinate, .5), 0);
  // Keep orange/red tongues vivid under AgX without a sudden brightness cliff above the base.
  let logRad = select(spectrum.a * 0.22, spectrum.a * 0.16, spectrum.a > 0.0);
  let chromaKeep = (1.0 - smoothstep(0.72, 0.96, energy)) * smoothstep(920.0, 1180.0, kelvin);
  let chroma = vec3f(spectrum.r, spectrum.g * (1.0 - 0.36 * chromaKeep), spectrum.b * (1.0 - 0.90 * chromaKeep));
  let thermal = chroma * exp2(clamp(logRad, -7.0, 2.1)) * (1.25 * tipMask);
  // White retains the natural spectrum. Saturated artist colors progressively
  // replace its chromaticity, without claiming to model chemical line spectra.
  let tintPeak = max(fire.x, max(fire.y, fire.z));
  let saturation = 1.0 - min(fire.x, min(fire.y, fire.z)) / max(tintPeak, .000001);
  let peak = max(thermal.x, max(thermal.y, thermal.z));
  let colored = mix(thermal * tintPeak, fire.xyz * peak, saturation);
  return colored * source * optical.y;
}
`;
