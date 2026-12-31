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

  // Progressive colour: clean art → narrow dark amber scorch → dead matte black/dark-grey char → soot streaks.
  const scorchTint = color(0.32, 0.18, 0.07);
  const stained = mix(art, art.mul(scorchTint), smoothstep(0.06, 0.48, brown).mul(0.92));
  const scorched = mix(stained, scorchColor, smoothstep(0.30, 0.72, brown));
  const charredFactor = smoothstep(0.96, 0.52, fuel);
  const baseCol = mix(scorched, charColor, charredFactor);
  const ashMottle = float(0.75).add(float(0.45).mul(sin(uvNode.x.mul(145.0)).mul(sin(uvNode.y.mul(173.0)))));
  const charTone = baseCol.mul(mix(float(1.0), ashMottle, charredFactor));
  const sooted = mix(charTone, vec3(0.012, 0.011, 0.012), clamp(soot.mul(0.88), 0.0, 0.90));
  mat.colorNode = sooted;

  // Glossy coating blisters slightly right ahead of the char line (`coatGloss`), then turns dead matte black ash.
  const blisterBand = smoothstep(0.28, 0.52, brown).mul(smoothstep(0.95, 0.55, charredFactor));
  mat.roughnessNode = clamp(
    mix(float(0.80), float(0.34), blisterBand.mul(coatGloss)).add(charredFactor.mul(0.28)),
    0.28,
    0.99,
  );

  // Razor-thin glowing red-orange ember filament (few mm wide!) strictly along the active burning front.
  const edgeFront = smoothstep(0.68, 0.24, fuel).mul(smoothstep(0.02, 0.20, fuel));
  const activeHeat = smoothstep(0.22, 0.70, heat);
  const emberBreak = float(0.72).add(float(0.28).mul(sin(uvNode.x.mul(67.0).add(uvNode.y.mul(53.0)).add(time.mul(14.0)))));
  const rim = edgeFront.mul(activeHeat).mul(emberBreak);
  const emberGlow = glowColor.mul(rim.mul(4.2));

  // Tight local flame illumination — falls steeply to zero away from the burning front so unburnt paper stays dark.
  const toLight = lightPos.sub(positionLocal);
  const d2 = dot(toLight, toLight);
  const falloff = float(1.0).div(d2.mul(380.0).add(1.0));
  const localReach = smoothstep(0.055, 0.0, d2);
  const measuredFill = color(1.0, 0.44, 0.08).mul(clamp(lightPower.mul(falloff).mul(localReach).mul(2.1), 0.0, 0.58));
  const fireWrap = sooted.mul(measuredFill);

  mat.emissiveNode = emberGlow.add(fireWrap);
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

  // Organic billowing flickering tongues (curling sway + strong taper into tips, blue strictly at the root).
  const sway = sin(y.mul(5.8).sub(time.mul(6.4))).mul(0.24).mul(pow(y, 1.15))
    .add(sin(y.mul(11.5).sub(time.mul(9.2)).add(x.mul(3.5))).mul(0.11).mul(y));
  const leanX = x.sub(wind.mul(y).mul(0.5)).sub(sway);
  const warpY = y.add(sin(leanX.mul(5.2).add(time.mul(4.0))).mul(0.09));
  const waveA = sin(leanX.mul(6.8).add(sin(warpY.mul(6.4).sub(time.mul(7.6))).mul(2.2)));
  const waveB = sin(leanX.mul(13.5).sub(warpY.mul(10.2)).add(time.mul(10.4)));
  const tongues = smoothstep(-0.15, 0.78, waveA.mul(0.58).add(waveB.mul(0.42)));

  // Envelope widens organically near the burning rim and pinches cleanly to jagged flickering tips (`y = 0.7..1`).
  const taper = max(float(0.04), float(1.0).sub(pow(y, 1.18)).mul(1.02)).mul(float(0.88).add(tongues.mul(0.32)));
  const radial = abs(leanX).div(taper);
  const tipCut = smoothstep(1.0, 0.56, y.add(abs(waveA).mul(0.18)));
  const rawHeat = clamp(float(1.0).sub(radial).add(tongues.mul(0.42).mul(smoothstep(0.08, 0.62, y))).mul(tipCut), 0.0, 1.65);

  // Analytic thin-skin band + folded edge-on view boost.
  const skinDist = abs(rawHeat.sub(0.40));
  const skin = exp(skinDist.mul(skinDist).mul(-16.0));
  const foldLine = exp(abs(waveA.mul(0.58).add(waveB.mul(0.42))).mul(-5.8)).mul(smoothstep(0.20, 0.62, rawHeat));
  const core = smoothstep(0.34, 0.90, rawHeat).mul(smoothstep(0.75, 0.14, y));

  const facing = abs(dot(normalView, positionViewDirection));
  const edgeBoost = float(1.0).add(float(1.25).mul(pow(float(1.0).sub(facing), 1.6)));

  // Colours: restrained blue ONLY at pyrolysis root (`y < 0.11`), rich yellow-orange tongues & dark gaps.
  const blueRoot = color(0.06, 0.24, 0.92).mul(smoothstep(0.11, 0.0, y)).mul(smoothstep(0.30, 0.78, rawHeat)).mul(0.85);
  const deepOrange = color(1.0, 0.20, 0.012);
  const amber = color(1.0, 0.44, 0.045);
  const brightGold = color(1.0, 0.80, 0.18);
  const flameEnergy = clamp(skin.mul(0.78).add(foldLine.mul(0.95)).add(core.mul(0.35)).mul(edgeBoost), 0.0, 1.25)
    .mul(smoothstep(0.0, 0.06, y))
    .mul(smoothstep(0.96, 0.18, y));
  const bodyCol = mix(deepOrange, amber, smoothstep(0.18, 0.76, rawHeat));
  const flameRgb = mix(bodyCol, brightGold, clamp(foldLine.mul(0.68).add(core.mul(0.34)).mul(smoothstep(0.78, 0.16, y)), 0.0, 0.88));
  const rgb = flameRgb.mul(flameEnergy).mul(mix(float(0.72), float(0.92), darkMode)).add(blueRoot).mul(intensity);

  // Keep tongues clearly visible yet semi-sheer near the rim so the black char & glowing ember line read right behind!
  const alpha = clamp(flameEnergy.mul(0.68).mul(intensity).add(blueRoot.b.mul(0.38)), 0.0, 0.84);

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
