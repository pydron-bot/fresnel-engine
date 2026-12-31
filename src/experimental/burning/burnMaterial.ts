/**
 * TSL burning sheet material (`createBurnSheetMaterial`) + procedural folded flame skin
 * and wispy smoke ribbon material (`createFlameSkinMaterial`) — runs cleanly on BOTH
 * WebGPU and WebGL 2 with zero raw WebGL2-only GLSL.
 */
import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  color,
  dot,
  exp,
  float,
  max,
  mix,
  normalView,
  positionLocal,
  positionViewDirection,
  pow,
  sin,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { BurnPreset } from './presets';

export interface BurnMaterialUniforms {
  burnTex: THREE.DataTexture;
  brownTex: THREE.DataTexture;
  sootTex: THREE.DataTexture;
  artTex: THREE.Texture;
  time: { value: number };
  glowColor: { value: THREE.Color };
  scorchColor: { value: THREE.Color };
  charColor: { value: THREE.Color };
  lightPos: { value: THREE.Vector3 };
  lightPower: { value: number };
  coatGloss: { value: number };
  material: THREE.MeshStandardNodeMaterial;
}

/** Build a TSL PBR burning-sheet material (WebGPU + WebGL 2). */
export function createBurnSheetMaterial(
  artTex: THREE.Texture,
  burnTex: THREE.DataTexture,
  brownTex: THREE.DataTexture,
  sootTex: THREE.DataTexture,
  preset: BurnPreset,
): BurnMaterialUniforms {
  const time = uniform(0);
  const glowColor = uniform(new THREE.Color(...preset.glowRgb));
  const scorchColor = uniform(new THREE.Color(...preset.scorchRgb));
  const charColor = uniform(new THREE.Color(...preset.charRgb));
  const lightPos = uniform(new THREE.Vector3(0, -0.05, 0.08));
  const lightPower = uniform(0.0);
  const coatGloss = uniform(preset.coatGloss);

  const uvNode = uv();
  const b = texture(burnTex, uvNode);
  const heat = b.r.mul(2.0);
  const fuel = b.g;
  const solid = b.b;
  const scorchAndDist = b.a;
  const brown = texture(brownTex, uvNode).r;
  const soot = texture(sootTex, uvNode).r;
  const art = texture(artTex, uvNode).rgb;

  // Discard burnt-away holes (`C < 0.08`) cleanly on both WebGPU & WebGL 2 via alphaTest.
  const mat = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.02,
    alphaTest: 0.08,
  });

  // Progressive colour: clean art → yellow/brown heat stain → scorched brown → black char → soot tip streaks.
  const yellowTint = color(0.76, 0.56, 0.22);
  const stained = mix(art, art.mul(yellowTint).mul(0.85), smoothstep(0.05, 0.45, brown).mul(0.85));
  const scorched = mix(stained, scorchColor, smoothstep(0.35, 0.85, brown));
  const charredFactor = smoothstep(0.95, 0.12, fuel);
  const baseCol = mix(scorched, charColor, charredFactor);
  const sooted = mix(baseCol, vec3(0.025, 0.022, 0.02), clamp(soot.mul(0.72), 0.0, 0.78));
  mat.colorNode = sooted;

  // Glossy coating blisters slightly right ahead of the char line (`coatGloss`), then turns dead matte ash.
  const blisterBand = smoothstep(0.28, 0.55, brown).mul(smoothstep(0.95, 0.35, charredFactor));
  mat.roughnessNode = clamp(
    mix(float(0.68), float(0.24), blisterBand.mul(coatGloss)).add(charredFactor.mul(0.32)),
    0.18,
    0.99,
  );

  // Smouldering ember edge measured from the remaining fuel, heat, and distance-to-hole.
  const rim = smoothstep(0.42, 0.04, fuel).mul(smoothstep(0.16, 0.72, heat));
  const flicker = float(0.85).add(float(0.15).mul(sin(time.mul(17.0).add(uvNode.x.mul(29.0)).add(uvNode.y.mul(23.0)))));
  const emberGlow = glowColor.mul(rim.mul(2.4).mul(flicker));

  // Direct firelight measured from the active burning field (`lightPos`, `lightPower`), kept saturated without clipping paper white.
  const toLight = lightPos.sub(positionLocal);
  const d2 = dot(toLight, toLight).add(0.03);
  const measuredFill = color(1.0, 0.36, 0.06).mul(clamp(lightPower.div(d2).mul(0.14), 0.0, 0.85));
  const fireWrap = sooted.mul(measuredFill).mul(0.65);

  // Subtle translucent amber warmth along scorched dry-leaf/paper rim.
  const rimHeat = smoothstep(0.26, 0.56, scorchAndDist).mul(smoothstep(0.85, 0.35, charredFactor)).mul(heat.mul(0.18));
  mat.emissiveNode = emberGlow.add(fireWrap).add(glowColor.mul(rimHeat));
  mat.opacityNode = smoothstep(0.06, 0.14, solid);

  return {
    burnTex,
    brownTex,
    sootTex,
    artTex,
    time,
    glowColor,
    scorchColor,
    charColor,
    lightPos,
    lightPower,
    coatGloss,
    material: mat,
  };
}

export interface FlameSkinUniforms {
  time: { value: number };
  intensity: { value: number };
  wind: { value: number };
  darkMode: { value: number };
  material: THREE.MeshBasicNodeMaterial;
}

/**
 * Folded thin glowing flame skin shader (`createFlameSkinMaterial`) on layered/crossed flame shells.
 * Inspired by nk412/burn's analytic thin-skin & folded-ribbon crossing model:
 *  - Bright yellow/amber folded edge-on silhouettes (`abs(dot(normalView, viewDir))`),
 *  - Vertical ribbons parted by moving gaps (not a blobby sphere!),
 *  - Cool faint blue foot at the pyrolysis root,
 *  - Dark wispy smoke soot near the upper tips.
 * Runs in 1 draw call per shell layer on both WebGPU and WebGL 2.
 */
export function createFlameSkinMaterial(): FlameSkinUniforms {
  const time = uniform(0);
  const intensity = uniform(1.0);
  const wind = uniform(0.25);
  const darkMode = uniform(0.85);

  const p = uv();
  const x = p.x.sub(0.5).mul(2.0);
  const y = p.y; // 0 = base, 1 = tip

  // Lean and sway upward with wind.
  const leanX = x.sub(wind.mul(y).mul(0.55)).sub(sin(y.mul(7.0).sub(time.mul(6.8))).mul(0.14).mul(y));
  const waveA = sin(leanX.mul(10.5).add(sin(y.mul(6.0).sub(time.mul(8.2))).mul(1.8)));
  const waveB = sin(leanX.mul(22.0).sub(y.mul(9.5)).add(time.mul(11.4)));
  const ribbons = smoothstep(-0.25, 0.72, waveA.mul(0.65).add(waveB.mul(0.35)));

  // Envelope tapers smoothly from wide base to flickering tongues.
  const taper = max(float(0.08), float(1.0).sub(pow(y, 1.35)).mul(1.12));
  const radial = abs(leanX).div(taper);
  const rawHeat = clamp(float(1.0).sub(radial).add(ribbons.mul(0.45).mul(y)).mul(smoothstep(1.02, 0.08, y)), 0.0, 1.6);

  // Analytic thin-skin band centered at `SKIN = 0.44` + edge-on view boost (folded sheets!).
  const skinDist = abs(rawHeat.sub(0.44));
  const skin = exp(skinDist.mul(skinDist).mul(-18.0));
  const foldLine = exp(abs(waveA.mul(0.6).add(waveB.mul(0.4))).mul(-7.5)).mul(smoothstep(0.22, 0.65, rawHeat));

  const facing = abs(dot(normalView, positionViewDirection));
  const edgeBoost = float(1.0).add(float(1.65).mul(pow(float(1.0).sub(facing), 1.8)));

  // Colours: faint blue foot → deep red-orange rim → amber body → warm gold folds (saturated, never white-clipped!).
  const blueRoot = color(0.05, 0.16, 0.55).mul(smoothstep(0.18, 0.0, y)).mul(smoothstep(0.22, 0.65, rawHeat)).mul(0.42);
  const orangeRim = color(0.95, 0.16, 0.018);
  const amberBody = color(1.0, 0.38, 0.055);
  const yellowFold = color(1.0, 0.72, 0.22);
  const flameEnergy = skin.mul(0.95).add(foldLine.mul(1.15)).mul(edgeBoost).mul(smoothstep(0.0, 0.12, y)).mul(smoothstep(1.0, 0.28, y));
  const bodyCol = mix(orangeRim, amberBody, smoothstep(0.25, 0.85, rawHeat));
  const rgb = mix(bodyCol, yellowFold, clamp(foldLine.mul(0.95).add(skin.mul(0.2)), 0.0, 0.88))
    .mul(flameEnergy)
    .mul(mix(float(0.48), float(0.68), darkMode))
    .add(blueRoot)
    .mul(intensity);

  // Wispy alpha keeping individual ribbon gaps clearly visible.
  const alpha = clamp(flameEnergy.mul(0.58).mul(intensity).add(blueRoot.b.mul(0.28)), 0.0, 0.86);

  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
  mat.colorNode = vec3(rgb.r, rgb.g, rgb.b);
  mat.opacityNode = alpha;

  return { time, intensity, wind, darkMode, material: mat };
}

/** Build a folded ribbon smoke shader (invisible flat-on, bright glowing thread when folded edge-on!). */
export function createSmokeRibbonMaterial(): {
  time: { value: number };
  opacity: { value: number };
  fireGlow: { value: number };
  material: THREE.MeshBasicNodeMaterial;
} {
  const time = uniform(0);
  const opacity = uniform(0.38);
  const fireGlow = uniform(0.7);
  const p = uv();
  const facing = abs(dot(normalView, positionViewDirection));
  // Thin sheet formula: almost transparent face-on, bright edge-on folds!
  const edge = float(1.0).sub(exp(float(-0.42).div(facing.add(0.22))));
  const wisp = smoothstep(0.0, 0.15, p.y).mul(smoothstep(1.0, 0.18, p.y)).mul(sin(p.x.mul(Math.PI)));
  const foldWave = float(0.65).add(float(0.35).mul(sin(p.y.mul(12.0).sub(time.mul(3.1)))));
  const cover = edge.mul(wisp).mul(foldWave).mul(opacity);
  const coolSmoke = vec3(0.42, 0.44, 0.48);
  const warmSmoke = vec3(0.95, 0.48, 0.22);
  const col = mix(coolSmoke, warmSmoke, fireGlow.mul(smoothstep(0.55, 0.0, p.y)));
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  mat.colorNode = vec4(col, cover).rgb;
  mat.opacityNode = cover;
  return { time, opacity, fireGlow, material: mat };
}
