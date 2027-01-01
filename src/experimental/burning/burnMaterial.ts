/**
 * TSL burning sheet material (`createBurnSheetMaterial`), matte-black glowing-rim scrap
 * material (`createScrapMaterial`), 8×8 premultiplied fire-flipbook edge flame material
 * (`createFlipbookFlameMaterial`), and wispy smoke ribbon material — runs cleanly on BOTH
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
  floor,
  fract,
  max,
  mix,
  mod,
  normalView,
  positionLocal,
  positionViewDirection,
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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function hash21(p: any): any {
  const q: any = fract(p.mul(vec2(123.34, 456.21)));
  return fract(dot(q, q.add(45.32)));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function valueNoise2(p: any): any {
  const i: any = floor(p);
  const f: any = fract(p);
  const u: any = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
  const a = hash21(i);
  const b = hash21(i.add(vec2(1.0, 0.0)));
  const c = hash21(i.add(vec2(0.0, 1.0)));
  const d = hash21(i.add(vec2(1.0, 1.0)));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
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
  const glowColor = uniform(new THREE.Color(preset.glowRgb[0], preset.glowRgb[1] * 0.36, preset.glowRgb[2] * 0.04));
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

  // Fine organic paper-fiber noise (zero periodic sine checkerboards or green-grey veil).
  const nCoarse = valueNoise2(uvNode.mul(34.0));
  const nFine = valueNoise2(uvNode.mul(108.0));
  const nMicro = valueNoise2(uvNode.mul(230.0));
  const edgeNoise = nCoarse.mul(0.55).add(nFine.mul(0.30)).add(nMicro.mul(0.15)).sub(0.5);

  // Clean alpha cutout: burnt-away holes show the dark room straight through with ragged charred edge.
  const mat = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
    roughness: 0.88,
    metalness: 0.0,
    alphaTest: 0.5,
  });

  // 1) Clean unburnt paper -> 5-15 mm roasted brown halo (strictly linear warm sepia, fades smoothly to clean paper).
  const brownCoord = clamp(brown.add(edgeNoise.mul(0.18)), 0.0, 1.0);
  const toastLight = smoothstep(0.20, 0.56, brownCoord);
  const toastDark = smoothstep(0.56, 0.90, brownCoord);
  const warmBrown = art.mul(vec3(0.50, 0.27, 0.085));
  const darkBrown = vec3(0.052, 0.020, 0.007);
  const scorched = mix(mix(art, warmBrown, toastLight), mix(darkBrown, scorchColor, float(0.25)), toastDark);

  // 2) 3-8 mm dead matte black char band beside the hole (zero green-brown veil, subtle charcoal fiber grain only).
  const charMask = smoothstep(0.78, 0.48, fuel.add(edgeNoise.mul(0.12)));
  const charGrain = float(0.65).add(nMicro.mul(0.55));
  const matteChar = charColor.mul(charGrain).mul(0.42); // true dead soot black (~0.004-0.010 linear)
  const baseCol = mix(scorched, matteChar, charMask);

  // Gentle vertical soot wisp directly above the burning plume (leaves top paper paper-coloured).
  const sooted = mix(baseCol, vec3(0.006, 0.005, 0.005), clamp(soot.mul(0.48), 0.0, 0.60));
  mat.colorNode = sooted;

  // Glossy paper coating blisters slightly right at the brown border, then turns completely dead matte ash.
  const blisterBand = smoothstep(0.52, 0.72, brownCoord).mul(smoothstep(0.85, 0.35, charMask));
  mat.roughnessNode = clamp(
    mix(float(0.88), float(0.42), blisterBand.mul(coatGloss)).add(charMask.mul(0.12)),
    0.40,
    1.0,
  );

  // 3) Thin, broken, deep-orange ember threads strictly inside the black char rim (never a thick cream strip!).
  const edgeThin = smoothstep(0.46, 0.28, fuel.add(edgeNoise.mul(0.06)))
    .mul(smoothstep(0.06, 0.20, fuel.add(edgeNoise.mul(0.05))));
  const activeHeat = smoothstep(0.25, 0.80, heat);
  const threadNoise = valueNoise2(uvNode.mul(vec2(92.0, 114.0)).add(vec2(time.mul(0.32), time.mul(-0.16))));
  const breakMask = smoothstep(0.50, 0.84, threadNoise.mul(0.68).add(nFine.mul(0.32)));
  const pulse = float(0.76).add(float(0.24).mul(sin(uvNode.x.mul(41.0).add(uvNode.y.mul(57.0)).add(time.mul(8.5)))));
  const rim = edgeThin.mul(activeHeat).mul(breakMask).mul(pulse);
  // Strictly deep glowing orange (linear RGB saturates orange, never blooms cream-white).
  const emberGlow = glowColor.mul(rim.mul(1.75));

  // Weak local firelight fill (`lightPower = 0` when flames/firelight are off!).
  const toLight = lightPos.sub(positionLocal);
  const d2 = dot(toLight, toLight);
  const falloff = float(1.0).div(d2.mul(680.0).add(1.0));
  const localReach = smoothstep(0.022, 0.0, d2);
  const measuredFill = color(1.0, 0.44, 0.12).mul(clamp(lightPower.mul(falloff).mul(localReach).mul(0.36), 0.0, 0.14));
  const fireWrap = sooted.mul(measuredFill);

  mat.emissiveNode = emberGlow.add(fireWrap);
  mat.opacityNode = smoothstep(0.30, 0.46, solid.add(edgeNoise.mul(0.18)));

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

/** Dead matte black charcoal scraps with only a delicate broken deep-orange glowing outer rim (zero pink). */
export function createScrapMaterial(): { time: { value: number }; material: THREE.MeshStandardNodeMaterial } {
  const time = uniform(0);
  const p = uv();
  const edgeX = abs(p.x.sub(0.5)).mul(2.0);
  const edgeY = abs(p.y.sub(0.5)).mul(2.0);
  const edgeDist = max(edgeX, edgeY);
  const n = valueNoise2(p.mul(18.0).add(vec2(time.mul(0.2), 0.0)));
  const emberEdge = smoothstep(0.78, 0.96, edgeDist).mul(smoothstep(0.45, 0.80, n));
  const mat = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide,
    roughness: 0.99,
    metalness: 0.0,
  });
  mat.colorNode = vec3(0.008, 0.008, 0.009);
  mat.emissiveNode = vec3(1.0, 0.15, 0.008).mul(emberEdge).mul(1.45);
  return { time, material: mat };
}

export interface FlipbookFlameUniforms {
  time: { value: number };
  intensity: { value: number };
  material: THREE.MeshBasicNodeMaterial;
}

/**
 * 8×8 premultiplied-alpha real fire flipbook material (`sfxlab/burning-128|256.webp`)
 * for small flames placed directly along the burning edge — blue only as a hint at the foot.
 * Zero straight blade planes!
 */
export function createFlipbookFlameMaterial(atlas: THREE.Texture, phaseOffset = 0, fps = 28, mirrorX = false): FlipbookFlameUniforms {
  const time = uniform(0);
  const intensity = uniform(1.0);
  const cols = float(8.0);
  const rows = float(8.0);
  const frames = float(64.0);

  const fRaw = mod(time.mul(fps).add(phaseOffset * 64.0), frames);
  const fA = floor(fRaw);
  const fB = mod(fA.add(1.0), frames);
  const frac = fract(fRaw);

  const p = uv();
  const px = mirrorX ? float(1.0).sub(p.x) : p.x;
  // Flip V inside cell (row 0 = top of WebP image with flipY=true).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const cellUv = (idx: any) => {
    const col = mod(idx, cols);
    const row = floor(idx.div(cols));
    return vec2(col.add(px).div(cols), float(1.0).sub(row.add(float(1.0).sub(p.y)).div(rows)));
  };

  const sA = texture(atlas, cellUv(fA));
  const sB = texture(atlas, cellUv(fB));
  const samp = mix(sA, sB, frac);

  // Soft edge mask so no billboard border ever shows, and a delicate pyrolysis blue hint strictly at the foot.
  const footFade = smoothstep(0.0, 0.14, p.y);
  const sideFade = smoothstep(0.0, 0.22, p.x).mul(smoothstep(1.0, 0.78, p.x));
  const topFade = smoothstep(1.0, 0.76, p.y);
  const mask = footFade.mul(sideFade).mul(topFade);

  const blueHint = vec3(0.08, 0.28, 0.95).mul(smoothstep(0.18, 0.02, p.y)).mul(samp.a).mul(0.24);
  const fireRgb = samp.rgb.mul(vec3(1.10, 0.88, 0.68)).mul(intensity).add(blueHint).mul(mask);
  const alpha = clamp(samp.a.mul(mask).mul(intensity), 0.0, 0.92);

  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  mat.colorNode = fireRgb;
  mat.opacityNode = alpha;

  return { time, intensity, material: mat };
}

/** Build a subtle rising wispy smoke ribbon shader. */
export function createSmokeRibbonMaterial(): {
  time: { value: number };
  opacity: { value: number };
  fireGlow: { value: number };
  material: THREE.MeshBasicNodeMaterial;
} {
  const time = uniform(0);
  const opacity = uniform(0.24);
  const fireGlow = uniform(0.20);
  const p = uv();
  const facing = abs(dot(normalView, positionViewDirection));
  const edge = float(1.0).sub(exp(float(-0.42).div(facing.add(0.22))));
  const wisp = smoothstep(0.0, 0.15, p.y).mul(smoothstep(1.0, 0.18, p.y)).mul(sin(p.x.mul(Math.PI)));
  const foldWave = float(0.65).add(float(0.35).mul(sin(p.y.mul(12.0).sub(time.mul(3.1)))));
  const cover = edge.mul(wisp).mul(foldWave).mul(opacity);
  const coolSmoke = vec3(0.42, 0.44, 0.48);
  const warmSmoke = vec3(0.88, 0.45, 0.22);
  const col = mix(coolSmoke, warmSmoke, fireGlow.mul(smoothstep(0.45, 0.0, p.y)));
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  mat.colorNode = vec4(col, cover).rgb;
  mat.opacityNode = cover;
  return { time, opacity, fireGlow, material: mat };
}
