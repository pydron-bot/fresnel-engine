/**
 * Reusable Curbside curved-blade grass system (map-agnostic: driven strictly by `PlaceFoliage.bladeGrass` & baked mask).
 *
 * - WebGPU: 5 compute passes -> 4 indirect draws (7-seg near, 3-seg mid, 5-blade opaque tuft far, 5-blade undergrowth).
 * - WebGL 2: 4 CPU-culled instanced draws reading the exact same `BladeGrassMask`.
 * - ZERO alphaTest; `mat.colorNode` only (Ultra MRT velocity target clean).
 * - Matches Curbside's brighter painted `islandGrass` palette, live sky sun/hemi/ambient Lambertian 1/PI lighting,
 *   cloud shadows (`ubCloudShade`), horizon fog (`seaHorizon`), weather wind, rain wetness sheen, snow cover,
 *   and `ReactingGround` tire/foot flattening + outward splay!
 * - Short mown lawns (e.g. 5–8 cm) around houses & medians; taller verges & open meadow (e.g. 20–40 cm).
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import type { QualityTier } from '../../../src/index';
import type { ReactingGround } from '../../../src/webgpu/terrain/reactingGround';
import { worldLight } from '../../../src/kits/urban/index';
import { LOW_SUN, seaHorizon, srgb, ubCloudShade, ubFbm, ubNoise } from '../island/ubTsl';
import type { BladeGrassMask } from './bladeGrassMask';
import type { BladeGrassSpec } from './plan';
import { createBladeRibbonGeometry, createOpaqueTuftGeometry, evalRealBladeVertex, flipBladeNormal } from './realBlade';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
const {
  abs, atomicAdd, atomicStore, attribute, cameraPosition, clamp, cos, dot, float, floor, Fn, fract,
  If, instanceIndex, length, max, min, mix, normalize, positionView, pow, select, sin, smoothstep,
  storage, texture, uint, uniform, varyingProperty, vec2, vec3, vec4,
} = TSL as N;

const INV_PI = 1 / Math.PI;
const hash2 = (p: N): N => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));

export interface BladeGrassFrame {
  time: number;
  camera: THREE.Camera;
  pixels: number;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  skyColor: THREE.Color;
  groundColor: THREE.Color;
  hemiIntensity: number;
  ambientColor: THREE.Color;
  ambientIntensity: number;
  night: number;
  snow: number;
  wetness: number;
  windX: number;
  windZ: number;
  still: boolean;
}

export interface BladeGrassStats {
  mode: 'webgpu-indirect' | 'webgl2-tiled';
  tier: QualityTier;
  lod0: number;
  lod1: number;
  lod2: number;
  under: number;
  blades: number;
  draws: number;
}

interface SharedUniforms {
  uTime: N;
  uWindDir: N;
  uWindAmp: N;
  uSunDir: N;
  uSunRad: N;
  uSkyRad: N;
  uGroundRad: N;
  uAmbRad: N;
  uWet: N;
  uSnow: N;
  uNight: N;
  uPixelAngle: N;
  uMaskOrigin: N;
  uMaskInvSpan: N;
}

function buildMaskNoiseTexture(): THREE.DataTexture {
  const S = 128;
  const data = new Uint8Array(S * S * 4);
  const h = (ix: number, iy: number, seed: number): number => {
    let n = (Math.imul(ix & 127, 374761393) + Math.imul(iy & 127, 668265263) + Math.imul(seed, 1442695041)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const periodic = (u: number, v: number, freq: number, seed: number): number => {
    const x = u * freq, y = v * freq;
    const x0 = Math.floor(x), y0 = Math.floor(y);
    const fx = x - x0, fy = y - y0;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const ix0 = ((x0 % freq) + freq) % freq, ix1 = (ix0 + 1) % freq;
    const iy0 = ((y0 % freq) + freq) % freq, iy1 = (iy0 + 1) % freq;
    const a = h(ix0, iy0, seed), b = h(ix1, iy0, seed);
    const c = h(ix0, iy1, seed), d = h(ix1, iy1, seed);
    return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
  };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S, v = (y + 0.5) / S;
      const o = (y * S + x) * 4;
      data[o] = Math.round((periodic(u, v, 4, 1) * 0.65 + periodic(u, v, 8, 2) * 0.35) * 255);
      data[o + 1] = Math.round((periodic(u, v, 8, 3) * 0.6 + periodic(u, v, 16, 4) * 0.4) * 255);
      data[o + 2] = Math.round((periodic(u, v, 16, 5) * 0.55 + periodic(u, v, 32, 6) * 0.45) * 255);
      data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** Fast 2×2 Voronoi clump lookup (4 hashes). */
function voronoiClump(xz: N, cellSize: number): { center: N; lean: N; heightBias: N; tint: N; yawBias: N } {
  const scaled = xz.div(cellSize).toVar();
  const baseCell = floor(scaled).toVar();
  const bestDist = float(9.0).toVar();
  const bestCenter = scaled.toVar();
  const bestSeed = vec2(0.5, 0.5).toVar();
  for (let oz = 0; oz <= 1; oz++) {
    for (let ox = 0; ox <= 1; ox++) {
      const c = baseCell.add(vec2(ox, oz)).toVar();
      const jx = hash2(c.add(vec2(3.7, 9.2)));
      const jz = hash2(c.add(vec2(17.1, 4.3)));
      const p = c.add(vec2(jx, jz).mul(0.76).add(0.12)).toVar();
      const d = length(p.sub(scaled)).toVar();
      const closer = d.lessThan(bestDist);
      bestDist.assign(select(closer, d, bestDist));
      bestCenter.assign(select(closer, p, bestCenter));
      bestSeed.assign(select(closer, vec2(jx, jz), bestSeed));
    }
  }
  return {
    center: bestCenter.mul(cellSize),
    lean: mix(float(0.14), float(0.42), bestSeed.x),
    heightBias: mix(float(0.84), float(1.16), bestSeed.y),
    tint: hash2(bestSeed.mul(13.7)),
    yawBias: hash2(bestSeed.mul(29.3).add(vec2(5.1, -3.7))).mul(6.283185),
  };
}

/** Matches Curbside's brighter painted `islandGrass(w, -100)` palette & frequencies verbatim (level-0 safe). */
function sampleCurbsideGrassAlbedo(xz: N): { col: N; dryness: N; clover: N } {
  const patchy = ubFbm(xz.mul(0.045));
  const hue = ubNoise(xz.mul(0.021).add(3));
  const lush = mix(srgb(0.27, 0.53, 0.19), srgb(0.24, 0.5, 0.26), hue);
  const grass = mix(lush, srgb(0.47, 0.6, 0.25), smoothstep(0.4, 0.78, patchy)).toVar();
  const dry = smoothstep(0.62, 0.8, ubFbm(xz.mul(0.11).add(31))).toVar();
  grass.assign(mix(grass, srgb(0.64, 0.6, 0.36), dry.mul(0.48)));
  const tuft = ubNoise(xz.mul(2.1).add(5)).mul(0.6).add(ubNoise(xz.mul(4.7).add(9)).mul(0.4));
  grass.mulAssign(tuft.mul(0.26).add(0.84));
  const weedy = smoothstep(0.58, 0.72, ubFbm(xz.mul(0.18).add(13)));
  const clover = smoothstep(0.45, 0.6, ubNoise(xz.mul(6.5).add(2))).mul(weedy);
  grass.assign(mix(grass, srgb(0.17, 0.4, 0.2), clover.mul(0.52)));
  return { col: grass, dryness: dry, clover };
}

function makeGrassLayerMaterial(
  name: string,
  mask: BladeGrassMask,
  noiseTex: THREE.DataTexture,
  reactGround: ReactingGround | null | undefined,
  u: SharedUniforms,
  phone: boolean,
  opts: { isTuft: boolean; isUndergrowth: boolean; isFar: boolean; maxDist: number },
  getBlade: () => { rootPos: N; height: N; width: N; yaw: N; lean: N; meta: N },
): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  mat.name = name;
  mat.fog = false;
  mat.userData.noWorldLight = true;

  const vCol: N = varyingProperty('vec3', 'vGCol');
  const vN: N = varyingProperty('vec3', 'vGN');
  const vT: N = varyingProperty('float', 'vGT');
  const vDist: N = varyingProperty('float', 'vGDist');
  const vW: N = varyingProperty('vec3', 'vGW');
  const vPress: N = varyingProperty('float', 'vGPress');
  const vSunMod: N = varyingProperty('float', 'vGSun');
  const vSnowM: N = varyingProperty('float', 'vGSnow');
  const vLawn: N = varyingProperty('float', 'vGLawn');
  const vViewZ: N = varyingProperty('float', 'vGVZ');

  const aUv: N = attribute('bladeUv', 'vec2');
  const aTuft: N = opts.isTuft ? attribute('tuftMeta', 'vec4') : null;

  mat.vertexNode = Fn(() => {
    const bd = getBlade();
    const baseRoot = bd.rootPos.toVar();
    const yaw0 = bd.yaw.toVar();
    const h0 = bd.height.toVar();
    const rootPos = baseRoot.toVar();
  // Pack quantized lawn (integer 0..255) + tint (fractional 0..0.99) cleanly with zero collisions!
  const lawn = clamp(floor(bd.meta).div(255.0), 0.0, 1.0).toVar();
  const tint = fract(bd.meta).toVar();

    if (opts.isTuft && aTuft) {
      const cy0 = cos(yaw0), sy0 = sin(yaw0);
      const rx = aTuft.x.mul(cy0).add(aTuft.y.mul(sy0));
      const rz = aTuft.y.mul(cy0).sub(aTuft.x.mul(sy0));
      const dRough = length(vec2(baseRoot.x, baseRoot.z).sub(cameraPosition.xz));
      const spreadMul = opts.isFar ? mix(float(1.0), float(2.0), smoothstep(14.0, opts.maxDist * 0.72, dRough)) : float(1.0);
      const wx = baseRoot.x.add(rx.mul(spreadMul));
      const wz = baseRoot.z.add(rz.mul(spreadMul));
      // Per-blade mask check guarantees ZERO tuft blades ever poke across kerbs, sidewalks, walls, or floors!
      const mUv = vec2(wx, wz).sub(u.uMaskOrigin).mul(u.uMaskInvSpan);
      const mOk = smoothstep(0.32, 0.56, texture(mask.texture, clamp(mUv, 0.001, 0.999)).level(0).r);
      rootPos.assign(vec3(wx, baseRoot.y, wz));
      yaw0.addAssign(aTuft.z);
      // Keep mown lawn tufts strictly within 5–8 cm even with per-blade height jitter.
      h0.mulAssign(mix(aTuft.w, min(aTuft.w, float(1.05)), lawn).mul(mOk));
    }

    const clumpXZ = vec2(rootPos.x, rootPos.z).toVar();
    const phase = fract(sin(dot(clumpXZ, vec2(12.9898, 78.233))).mul(43758.5453)).mul(6.283185);

    // Weather-driven wind: slow traveling gust + quick flutter (both scaled by t^2 so roots stay put).
    const wDir = u.uWindDir;
    const along = dot(clumpXZ, wDir).toVar();
    const crossW = dot(clumpXZ, vec2(wDir.y.negate(), wDir.x));
    const gustN = texture(noiseTex, clumpXZ.mul(0.017).sub(wDir.mul(u.uTime.mul(0.06)))).level(0).r;
    const wave1 = sin(along.mul(0.22).sub(u.uTime.mul(2.35)).add(gustN.mul(4.0))).mul(0.5).add(0.5);
    const wave2 = sin(along.mul(0.46).add(crossW.mul(0.14)).sub(u.uTime.mul(3.1)).add(phase)).mul(0.5).add(0.5);
    const gust = pow(wave1, 1.5).mul(0.74).add(wave2.mul(0.26)).toVar();
    const flutter = sin(u.uTime.mul(4.6).add(phase.mul(2.0)).add(clumpXZ.x.mul(1.8))).mul(0.022);
    // Shorter mown lawn and undergrowth bend less than tall meadow/verge blades.
    const bendScale = (opts.isUndergrowth ? float(0.24) : float(1.0)).mul(mix(float(1.0), float(0.42), lawn));
    const windXZ = wDir.mul(gust.mul(0.20).add(flutter).add(0.022).mul(u.uWindAmp).mul(bendScale)).toVar();

    // Tires and feet via Curbside's live per-town ReactingGround map (flattens + splays outward!).
    const press = float(0).toVar();
    const expose = float(0).toVar();
    const pushDir = vec2(sin(yaw0), cos(yaw0)).toVar();
    if (reactGround) {
      const s0 = reactGround.sampleDeform(clumpXZ);
      const wRg = s0.fade.mul(s0.enabled);
      press.assign(clamp(s0.deform.r.mul(wRg).mul(1.35), 0, 1));
      expose.assign(clamp(s0.deform.b.mul(wRg), 0, 1));
      // Finite-difference gradient splays flattened blades outward from tire ruts & footprints.
      If(press.greaterThan(0.03), () => {
        const px = reactGround.sampleDeform(clumpXZ.add(vec2(0.20, 0))).deform.r;
        const pz = reactGround.sampleDeform(clumpXZ.add(vec2(0, 0.20))).deform.r;
        const gx = s0.deform.r.sub(px);
        const gz = s0.deform.r.sub(pz);
        const gl = length(vec2(gx, gz));
        pushDir.assign(select(gl.greaterThan(0.004), vec2(gx, gz).div(gl), pushDir));
      });
    }

    // Weight grass down softly under heavy snow cover.
    const snowMat = smoothstep(0.15, 0.9, u.uSnow);
    const hFinal = h0.mul(mix(float(1.0), float(0.62), snowMat)).toVar();

    const ev = evalRealBladeVertex({
      t: aUv.x,
      side: aUv.y,
      rootPos,
      height: hFinal,
      baseWidth: bd.width,
      yaw: yaw0,
      lean: bd.lean.add(snowMat.mul(0.28)),
      windXZ,
      press,
      pushDir,
      groundNormal: vec3(0, 1, 0),
      pixelAngle: u.uPixelAngle,
      widthScale: float(1.0),
      bendNormalBlendEnd: opts.isFar ? 24.0 : 30.0,
    });

    // Curbside's brighter painted grass colors, blended smoothly across root -> tip & lawn vs meadow!
    const g = sampleCurbsideGrassAlbedo(clumpXZ);
    const t = aUv.x;
    const dist = ev.dist;
    const farMix = smoothstep(18.0, opts.maxDist * 0.85, dist);
    const rootShade = opts.isUndergrowth ? float(0.68) : mix(mix(float(0.56), float(0.76), lawn), float(0.96), farMix);
    const tipShade = opts.isUndergrowth ? float(0.96) : mix(mix(float(1.18), float(1.08), lawn), float(1.00), farMix);
    const shadeT = mix(rootShade, tipShade, pow(t, 0.80));
    // Meadow/verge gets richer olive + warm painted tips + ~5% scattered straw-dead blades; mown lawns stay tidier & greener.
    const coolHue = vec3(0.84, 1.02, 0.90);
    const warmHue = vec3(1.16, 1.05, 0.68);
    const paintedTip = srgb(0.70, 0.78, 0.45);
    const clumpHue = mix(coolHue, warmHue, tint.mul(0.65).add(g.dryness.mul(0.35)));
    let albedo: N = g.col.mul(shadeT).mul(mix(vec3(1, 1, 1), clumpHue, t.mul(mix(float(0.58), float(0.22), farMix)))).toVar();
    albedo.assign(mix(albedo, mix(albedo.mul(1.22), paintedTip, 0.28), smoothstep(0.55, 1.0, t).mul(mix(float(0.32), float(0.14), lawn)).mul(float(1).sub(farMix.mul(0.7)))));

    // Subtle dead golden blades (6% in meadow/verges, ~1.5% on mown house lawns).
    const deadSeed = hash2(clumpXZ.mul(1.73).add(vec2(19.1, -37.7)));
    const deadCut = mix(mix(float(0.94), float(0.88), g.dryness), float(0.985), lawn);
    const isDead = smoothstep(deadCut, deadCut.add(0.025), deadSeed).mul(float(1.0).sub(farMix.mul(0.75)));
    const deadCol = srgb(0.62, 0.54, 0.30).mul(mix(float(0.62), float(1.12), t));
    albedo.assign(mix(albedo, deadCol, isDead));

    // Crushed soil tint under tires and feet.
    albedo.assign(mix(albedo, albedo.mul(vec3(0.52, 0.46, 0.34)), max(expose.mul(0.55), press.mul(0.30))));

    // Patchy snow accumulation (builds on tips first, covers blades thickly under heavy snow).
    const snowNoise = ubFbm(clumpXZ.mul(0.09).add(9)).mul(0.45).add(0.75);
    const snowMask = clamp(snowNoise.mul(u.uSnow).mul(1.35).sub(0.10), 0, 1).mul(smoothstep(0.02, 0.14, u.uSnow)).toVar();
    const tipSnow = clamp(snowMask.mul(mix(float(0.78), float(1.18), t)), 0, 0.98);

    vCol.assign(albedo);
    vN.assign(ev.normal);
    vT.assign(t);
    vDist.assign(dist);
    vW.assign(ev.worldPos);
    vPress.assign(press);
    vSunMod.assign(gust.mul(0.24).add(0.78));
    vSnowM.assign(tipSnow);
    vLawn.assign(lawn);
    vViewZ.assign(positionView.z.negate());

    return (TSL.cameraProjectionMatrix as N).mul((TSL.cameraViewMatrix as N).mul(vec4(ev.worldPos, 1)));
  })();

  // colorNode ONLY (never fragmentNode) -> Ultra MRT velocity target compiles with 0 WebGPU errors!
  mat.colorNode = Fn(() => {
    const n = flipBladeNormal(vN).toVar();
    const viewDir = normalize(cameraPosition.sub(vW)).toVar();
    const ndl = max(dot(n, u.uSunDir), 0.0).toVar();
    const farBlend = smoothstep(26.0, opts.maxDist * 0.92, vDist);

    // Wetness darkens grass slightly and sharpens specular sheen; snow turns dusted blades crisp frosty white
    // (real snow scatters strongly through the blade pack, so lift wrap & sky fill to avoid grey-brown speckles).
    const wetDark = float(1.0).sub(u.uWet.mul(0.24));
    const snowCol = srgb(0.95, 0.97, 1.0).mul(ubNoise(vW.xz.mul(1.7)).mul(0.05).add(0.97));
    const baseAlb = mix(vCol.mul(wetDark), snowCol, vSnowM).toVar();

    // Lambertian 1/PI lighting matching Curbside's MeshStandardNodeMaterial ground!
    const wrap = clamp(ndl.mul(0.78).add(0.28), 0.14, 1.0);
    const snowWrap = clamp(ndl.mul(0.55).add(0.55), 0.42, 1.0);
    const directAmt = mix(mix(wrap, clamp(ndl.mul(0.90).add(0.14), 0.12, 1.0), farBlend), snowWrap, vSnowM);
    const cloudShade = ubCloudShade(vW.xz);
    const bladeAO = mix(mix(mix(float(0.56), float(0.76), vLawn), float(1.04), smoothstep(0.0, 0.82, vT)), float(1.0), vSnowM.mul(0.85));
    const direct = u.uSunRad.mul(directAmt).mul(cloudShade).mul(bladeAO).mul(mix(vSunMod, float(0.98), max(farBlend, vSnowM)));

    const hemiT = n.y.mul(0.5).add(0.5);
    const hemi = mix(u.uGroundRad, u.uSkyRad, hemiT).mul(mix(float(0.68), float(1.0), vT)).mul(mix(float(1.0), float(1.85), vSnowM));
    const ambient = u.uAmbRad.mul(mix(float(0.75), float(1.0), vT)).mul(mix(float(1.0), float(2.2), vSnowM));

    // Specular: calm dry blade sheen, noticeably sharper glossy glint when rain-wet!
    const halfV = normalize(u.uSunDir.add(viewDir));
    const specExp = mix(float(18.0), float(46.0), u.uWet);
    const specGain = mix(opts.isUndergrowth ? float(0.02) : opts.isFar ? float(0.03) : float(0.065), float(0.36), u.uWet);
    const spec = pow(max(dot(n, halfV), 0.0), specExp)
      .mul(smoothstep(0.18, 0.92, vT))
      .mul(mix(1.0, 0.18, vPress))
      .mul(float(1).sub(farBlend.mul(0.8)))
      .mul(float(1).sub(vSnowM.mul(0.7)))
      .mul(specGain)
      .mul(cloudShade);

    // Warm backlit translucency at low sun (dusk/morning), fading out far away & under snow/night.
    const back = pow(clamp(dot(viewDir.negate(), u.uSunDir), 0, 1), 2.8);
    const trans = back.mul(pow(vT, 1.4)).mul(mix(1.0, 0.2, vPress)).mul(cloudShade)
      .mul(opts.isUndergrowth ? 0.08 : mix(0.62, 0.0, smoothstep(22, 74, vDist)))
      .mul(mix(1.0, 0.45, vLawn))
      .mul(float(1).sub(vSnowM.mul(0.85)))
      .mul(float(1).sub(u.uNight));

    let lit: N = baseAlb.mul(direct.mul(INV_PI).add(hemi.mul(INV_PI)).add(ambient.mul(INV_PI)))
      .add(u.uSunRad.mul(INV_PI).mul(baseAlb.mul(1.85).add(vec3(0.02, 0.04, 0.01))).mul(trans))
      .add(u.uSunRad.mul(INV_PI).mul(spec));

    // Cool wet sky Fresnel sheen on rain-soaked blades.
    const wetFres = pow(float(1).sub(max(dot(n, viewDir), 0)), 4.0).mul(u.uWet).mul(0.34).mul(float(1).sub(vSnowM));
    lit = lit.add(u.uSkyRad.mul(INV_PI).mul(wetFres).mul(smoothstep(0.15, 0.9, vT)));

    // Exact Curbside seaHorizon fog (matches islandGround.ts setupFog with zero horizon seam!).
    const fogT = smoothstep(seaHorizon.near, seaHorizon.reach, vViewZ).mul(stepPos(seaHorizon.reach));
    const to = normalize(vW.xz.sub(cameraPosition.xz));
    const sunAlign = max(dot(to, seaHorizon.sun), 0);
    const landFog = phone ? seaHorizon.land : mix(seaHorizon.land, vec3(...LOW_SUN), seaHorizon.low.mul(sunAlign.mul(sunAlign).mul(0.65).add(0.35)));
    lit = mix(lit, landFog, fogT);

    return lit;
  })();

  return mat;
}

const stepPos = (x: N): N => select(x.greaterThan(0.5), float(1.0), float(0.0));

export class CurbsideBladeGrass {
  readonly group = new THREE.Group();
  private readonly noiseTex: THREE.DataTexture;
  private readonly u: SharedUniforms;
  private readonly uCamPos = uniform(new THREE.Vector3());
  private readonly uViewProj = uniform(new THREE.Matrix4());
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly meshes: THREE.Object3D[] = [];
  private computeNodes: N[] = [];
  private argsAttr: THREE.IndirectStorageBufferAttribute | null = null;
  private layerSpecs: { cap: number; bladesPer: number }[] = [];
  private glMeshes: {
    pose: Float32Array;
    style: Float32Array;
    meta: Float32Array;
    pAttr: THREE.InstancedBufferAttribute;
    sAttr: THREE.InstancedBufferAttribute;
    mAttr: THREE.InstancedBufferAttribute;
    geo: THREE.InstancedBufferGeometry;
    cfg: { segs: number; bladesPer: number; rMin: number; rMax: number; spacing: number; wScale: number; max: number; under: boolean; far: boolean };
  }[] = [];
  private readonly lastCam = new THREE.Vector3(1e9, 0, 1e9);
  private readonly lastFwd = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  private readonly vp = new THREE.Matrix4();
  private readonly isWebGPU: boolean;
  private builtTier: QualityTier;
  private compiled = false;
  private reading = false;
  private readFrame = 0;
  private lastFrame: BladeGrassFrame | null = null;
  private readonly statsObj: BladeGrassStats;

  constructor(
    private readonly spec: BladeGrassSpec,
    private readonly mask: BladeGrassMask,
    private tier: QualityTier,
    private readonly renderer: THREE.WebGPURenderer | null,
    private readonly reactGround: ReactingGround | null | undefined,
  ) {
    this.group.name = 'curbside-blade-grass';
    this.builtTier = tier;
    this.noiseTex = buildMaskNoiseTexture();
    this.isWebGPU = !!(renderer?.backend as { isWebGPUBackend?: boolean } | undefined)?.isWebGPUBackend;
    this.u = {
      uTime: uniform(0),
      uWindDir: uniform(new THREE.Vector2(0.86, 0.51)),
      uWindAmp: uniform(0.7),
      uSunDir: uniform(new THREE.Vector3(0.4, 0.7, 0.5).normalize()),
      uSunRad: uniform(new THREE.Color(4, 3.6, 3)),
      uSkyRad: uniform(new THREE.Color(0.6, 0.8, 1.0)),
      uGroundRad: uniform(new THREE.Color(0.3, 0.25, 0.2)),
      uAmbRad: uniform(new THREE.Color(0.05, 0.06, 0.08)),
      uWet: uniform(0),
      uSnow: uniform(0),
      uNight: uniform(0),
      uPixelAngle: uniform(0.0008),
      uMaskOrigin: uniform(new THREE.Vector2(mask.minX, mask.minZ)),
      uMaskInvSpan: uniform(new THREE.Vector2(1 / mask.spanX, 1 / mask.spanZ)),
    };
    this.statsObj = {
      mode: this.isWebGPU ? 'webgpu-indirect' : 'webgl2-tiled',
      tier, lod0: 0, lod1: 0, lod2: 0, under: 0, blades: 0, draws: 4,
    };
    this.build();
  }

  private clearLayers(): void {
    for (const m of this.meshes) this.group.remove(m);
    this.meshes.length = 0;
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
    for (const m of this.materials) m.dispose();
    this.materials.length = 0;
    this.computeNodes = [];
    this.argsAttr = null;
    this.layerSpecs = [];
    this.glMeshes = [];
    this.compiled = false;
    this.lastCam.set(1e9, 0, 1e9);
  }

  private build(): void {
    this.clearLayers();
    this.builtTier = this.tier;
    this.statsObj.tier = this.tier;

    const phone = this.tier === 'phone' || this.tier === 'low';
    const medium = this.tier === 'medium';
    const ultra = this.tier === 'ultra';
    const lawnLo = this.spec.lawnHeight?.[0] ?? 0.05;
    const lawnHi = this.spec.lawnHeight?.[1] ?? 0.08;
    const medLo = this.spec.meadowHeight?.[0] ?? 0.20;
    const medHi = this.spec.meadowHeight?.[1] ?? 0.40;

    if (this.isWebGPU) {
      // Grid half-size invariant: rMax + warpMax <= grid * spacing * 0.5
      const layers = phone
        ? [
            // Phone: tight compute grids (79k total threads, <= 35k tris worst case, <= 0.5 ms grass!)
            { grid: 76, spacing: 0.105, rMin: 0.0, rMax: 3.3, fadeIn: 0.0, fadeOut: 0.9, cap: 320, idxCount: 39, wScale: 1.0, bladesPer: 1, under: false, far: false },
            { grid: 132, spacing: 0.18, rMin: 2.4, rMax: 9.8, fadeIn: 1.0, fadeOut: 2.4, cap: 1_100, idxCount: 15, wScale: 1.8, bladesPer: 1, under: false, far: false },
            { grid: 192, spacing: 0.44, rMin: 7.2, rMax: 36.0, fadeIn: 3.5, fadeOut: 18.0, cap: 2_600, idxCount: 15, wScale: 3.9, bladesPer: 5, under: false, far: true },
            { grid: 176, spacing: 0.19, rMin: 0.0, rMax: 14.2, fadeIn: 0.0, fadeOut: 5.2, cap: 2_000, idxCount: 15, wScale: 3.1, bladesPer: 5, under: true, far: false },
          ]
        : medium
        ? [
            { grid: 164, spacing: 0.062, rMin: 0.0, rMax: 4.0, fadeIn: 0.0, fadeOut: 1.0, cap: 4_500, idxCount: 39, wScale: 1.0, bladesPer: 1, under: false, far: false },
            { grid: 320, spacing: 0.102, rMin: 2.8, rMax: 13.5, fadeIn: 1.2, fadeOut: 3.2, cap: 18_000, idxCount: 15, wScale: 1.8, bladesPer: 1, under: false, far: false },
            { grid: 320, spacing: 0.50, rMin: 10.0, rMax: 68.0, fadeIn: 4.5, fadeOut: 34.0, cap: 22_000, idxCount: 15, wScale: 4.4, bladesPer: 5, under: false, far: true },
            { grid: 300, spacing: 0.155, rMin: 0.0, rMax: 20.0, fadeIn: 0.0, fadeOut: 7.0, cap: 20_000, idxCount: 15, wScale: 3.3, bladesPer: 5, under: true, far: false },
          ]
        : ultra
        ? [
            { grid: 272, spacing: 0.039, rMin: 0.0, rMax: 4.5, fadeIn: 0.0, fadeOut: 1.1, cap: 22_000, idxCount: 39, wScale: 1.0, bladesPer: 1, under: false, far: false },
            { grid: 560, spacing: 0.066, rMin: 3.0, rMax: 16.0, fadeIn: 1.5, fadeOut: 3.6, cap: 86_000, idxCount: 15, wScale: 1.85, bladesPer: 1, under: false, far: false },
            { grid: 520, spacing: 0.43, rMin: 11.0, rMax: 102.0, fadeIn: 5.0, fadeOut: 60.0, cap: 80_000, idxCount: 15, wScale: 4.6, bladesPer: 5, under: false, far: true },
            { grid: 500, spacing: 0.118, rMin: 0.0, rMax: 27.0, fadeIn: 0.0, fadeOut: 8.5, cap: 76_000, idxCount: 15, wScale: 3.4, bladesPer: 5, under: true, far: false },
          ]
        : [
            // High: dense closed lawns & verges, 100% masked off roads/paths/walls/lake, <= 4 ms at 1920×1080!
            { grid: 244, spacing: 0.044, rMin: 0.0, rMax: 4.5, fadeIn: 0.0, fadeOut: 1.0, cap: 15_000, idxCount: 39, wScale: 1.0, bladesPer: 1, under: false, far: false },
            { grid: 452, spacing: 0.082, rMin: 3.0, rMax: 15.5, fadeIn: 1.4, fadeOut: 3.4, cap: 54_000, idxCount: 15, wScale: 1.9, bladesPer: 1, under: false, far: false },
            { grid: 416, spacing: 0.56, rMin: 11.0, rMax: 98.0, fadeIn: 5.0, fadeOut: 58.0, cap: 48_000, idxCount: 15, wScale: 4.9, bladesPer: 5, under: false, far: true },
            { grid: 416, spacing: 0.135, rMin: 0.0, rMax: 25.0, fadeIn: 0.0, fadeOut: 8.0, cap: 50_000, idxCount: 15, wScale: 3.7, bladesPer: 5, under: true, far: false },
          ];

      this.layerSpecs = layers.map((l) => ({ cap: l.cap, bladesPer: l.bladesPer }));
      const out0Bufs = layers.map((l) => new THREE.StorageBufferAttribute(new Float32Array(l.cap * 4), 4));
      const out1Bufs = layers.map((l) => new THREE.StorageBufferAttribute(new Float32Array(l.cap * 4), 4));
      const out0W = layers.map((l, i) => storage(out0Bufs[i], 'vec4', l.cap));
      const out1W = layers.map((l, i) => storage(out1Bufs[i], 'vec4', l.cap));
      const out0R = layers.map((l, i) => storage(out0Bufs[i], 'vec4', l.cap).toReadOnly());
      const out1R = layers.map((l, i) => storage(out1Bufs[i], 'vec4', l.cap).toReadOnly());

      const argsInit = new Uint32Array(20);
      layers.forEach((l, i) => { argsInit[i * 5] = l.idxCount; });
      const argsAttr = new THREE.IndirectStorageBufferAttribute(argsInit, 1);
      this.argsAttr = argsAttr;
      const argsAtomic = storage(argsAttr as never, 'uint', 20).toAtomic();

      const resetArgs = Fn(() => {
        for (let i = 0; i < 4; i++) {
          atomicStore(argsAtomic.element(uint(i * 5)), uint(layers[i].idxCount));
          atomicStore(argsAtomic.element(uint(i * 5 + 1)), uint(0));
          atomicStore(argsAtomic.element(uint(i * 5 + 2)), uint(0));
          atomicStore(argsAtomic.element(uint(i * 5 + 3)), uint(0));
          atomicStore(argsAtomic.element(uint(i * 5 + 4)), uint(0));
        }
      })().compute(1, [1]);

      const makeCull = (li: number) => {
        const l = layers[li];
        const total = l.grid * l.grid;
        const argIdx = li * 5 + 1;
        const warpMax = l.far ? 6.0 : l.under ? 2.4 : li === 1 ? 1.8 : 0.65;
        return Fn(() => {
          const idx = instanceIndex.toVar();
          If(idx.lessThan(uint(total)), () => {
            const lf = float(idx);
            const gz = floor(lf.div(float(l.grid)));
            const gx = lf.sub(gz.mul(float(l.grid)));
            const halfG = float(l.grid * 0.5);
            const camCell = floor(this.uCamPos.xz.div(float(l.spacing)));
            const cell = camCell.add(vec2(gx.sub(halfG), gz.sub(halfG))).toVar();

            const h1 = hash2(cell.add(vec2(li * 13.7, 0))).toVar();
            const h2 = hash2(cell.add(vec2(31.7 + li * 7.1, 83.1))).toVar();
            const h3 = hash2(cell.add(vec2(-17.3, 47.9 + li * 11.3))).toVar();
            const h4 = hash2(cell.add(vec2(63.4, -29.2 + li * 5.7))).toVar();

            const rawXZ = cell.add(vec2(h1, h2).mul(0.92).add(0.04)).mul(float(l.spacing)).toVar();
            const vc = voronoiClump(rawXZ, l.under ? 0.62 : 0.52);
            const rootXZ = mix(rawXZ, vc.center, l.far ? 0.06 : l.under ? 0.08 : li === 0 ? 0.22 : 0.14).toVar();

            // Strict world-space mask lookup: rejects roads, sidewalks, junctions, decks, walls, floors, sand & lake!
            const mUv = rootXZ.sub(this.u.uMaskOrigin).mul(this.u.uMaskInvSpan).toVar();
            const inBounds = mUv.x.greaterThan(0.0).and(mUv.y.greaterThan(0.0)).and(mUv.x.lessThan(1.0)).and(mUv.y.lessThan(1.0));
            const mk = texture(this.mask.texture, clamp(mUv, 0.001, 0.999)).level(0).toVar();
            const cutThresh = l.bladesPer > 1 ? float(0.46) : float(0.28);

            const dist = length(rootXZ.sub(this.uCamPos.xz)).toVar();
            const warpTex = texture(this.noiseTex, rootXZ.mul(0.022)).level(0);
            const warp = warpTex.r.sub(0.5).mul(warpMax).add(warpTex.g.sub(0.5).mul(warpMax * 0.4));
            const dW = dist.add(warp).toVar();
            const fadeIn = l.fadeIn <= 0 ? float(1.0) : smoothstep(float(l.rMin), float(l.rMin + l.fadeIn), dW);
            const fadeOut = float(1.0).sub(smoothstep(float(l.rMax - l.fadeOut), float(l.rMax), dW));
            const keepProb = fadeIn.mul(fadeOut).toVar();

            If(inBounds.and(mk.r.greaterThan(cutThresh)).and(h3.lessThan(keepProb)).and(dist.lessThan(float(l.rMax + 2.0))), () => {
              const elevY = mk.b.mul(0.16).toVar();
              const midW = vec3(rootXZ.x, elevY.add(l.under ? 0.06 : 0.18), rootXZ.y);
              const clip = this.uViewProj.mul(vec4(midW, 1.0)).toVar();
              const inZ = clip.w.greaterThan(float(-0.7));
              const inX = abs(clip.x).lessThan(clip.w.mul(1.16).add(0.95));
              const inY = abs(clip.y).lessThan(clip.w.mul(1.24).add(0.95));
              If(inZ.and(inX).and(inY), () => {
                const slot = atomicAdd(argsAtomic.element(uint(argIdx)), uint(1)).toVar();
                If(slot.lessThan(uint(l.cap)), () => {
                  const lawn = mk.g;
                  const edgeScale = mk.a;
                  // Height: mown house lawns strictly 5–8 cm; verges & lake meadow strictly 20–40 cm!
                  const hMeadow = clamp(mix(float(medLo), float(medHi), h1).mul(vc.heightBias), medLo, medHi);
                  const hLawn = clamp(mix(float(lawnLo), float(lawnHi), h1).mul(mix(0.94, 1.06, vc.heightBias)), lawnLo, lawnHi);
                  const hBase = l.under
                    ? mix(mix(float(0.075), float(0.125), h1), mix(float(0.028), float(0.048), h1), lawn)
                    : mix(hMeadow, hLawn, lawn);

                  const outerShrink = l.far
                    ? float(1.0).sub(smoothstep(float(l.rMax * 0.42), float(l.rMax - 2.0), dW))
                    : l.under
                      ? float(1.0).sub(smoothstep(float(l.rMax - 8.0), float(l.rMax), dW))
                      : float(1.0);
                  const height = hBase.mul(edgeScale).mul(l.far ? outerShrink : l.under ? mix(float(0.24), float(1.0), outerShrink) : float(1.0));

                  const baseW = l.under
                    ? mix(float(0.018), float(0.026), h4).mul(mix(float(1.0), float(0.76), lawn))
                    : mix(float(0.0055), float(0.0115), h4).mul(mix(float(1.0), float(0.76), lawn));
                  const rampW = l.far
                    ? mix(float(2.4), float(l.wScale * 1.42), smoothstep(float(l.rMin), float(l.rMax), dist))
                    : l.under
                      ? mix(float(1.5), float(l.wScale), smoothstep(float(0.0), float(l.rMax), dist))
                      : li === 1
                        ? mix(float(1.22), float(l.wScale), smoothstep(float(l.rMin), float(l.rMax), dist))
                        : float(1.0);

                  const yaw = mix(vc.yawBias, h2.mul(6.283185), 0.55);
                  const lean = l.under
                    ? mix(float(0.28), float(0.58), h4)
                    : mix(clamp(mix(vc.lean, mix(float(0.14), float(0.58), h4), 0.45), 0.14, 0.62), mix(float(0.08), float(0.24), h4), lawn);
                  const tint = clamp(mix(vc.tint, h3, 0.4), 0.0, 0.99);
                  const meta = floor(lawn.mul(255.0).add(0.5)).add(tint.mul(0.99));

                  out0W[li].element(slot).assign(vec4(rootXZ.x, elevY, rootXZ.y, height));
                  out1W[li].element(slot).assign(vec4(baseW.mul(rampW), yaw, lean, meta));
                });
              });
            });
          });
        })().compute(total);
      };

      this.computeNodes = [resetArgs, makeCull(0), makeCull(1), makeCull(2), makeCull(3)];

      for (let i = 0; i < 4; i++) {
        const l = layers[i];
        const geo = l.bladesPer > 1
          ? createOpaqueTuftGeometry(l.bladesPer, l.under ? 0.19 : 0.28, 400 + i * 97)
          : createBladeRibbonGeometry(i === 0 ? 7 : 3);
        // Never leave InstancedBufferGeometry.instanceCount at Infinity (breaks renderer.info triangles & phone budget!).
        geo.instanceCount = phone ? l.cap : Math.max(1, Math.round(l.cap * 0.45));
        geo.setIndirect(argsAttr, i * 5 * 4);
        this.geometries.push(geo);

        const mat = makeGrassLayerMaterial(
          `curbside-blade-grass-gpu-${i}`,
          this.mask, this.noiseTex, this.reactGround, this.u, phone,
          { isTuft: l.bladesPer > 1, isUndergrowth: l.under, isFar: l.far, maxDist: l.rMax },
          () => {
            const p = out0R[i].element(instanceIndex);
            const s = out1R[i].element(instanceIndex);
            return { rootPos: p.xyz, height: p.w, width: s.x, yaw: s.y, lean: s.z, meta: s.w };
          },
        );
        this.materials.push(mat);

        const mesh = new THREE.InstancedMesh(geo, mat, 1);
        mesh.name = `curbside-blade-grass-layer-${i}`;
        mesh.frustumCulled = false;
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        mesh.renderOrder = 2; // Draw after islandGround (0) & islandPaving (1).
        this.group.add(mesh);
        this.meshes.push(mesh);
      }
      return;
    }

    // ---- WebGL 2 CPU-tiled fallback (4 draws total, identical mask/heights/colors/tracks!).
    const glLayers = phone
      ? [
          { segs: 7, bladesPer: 1, rMin: 0, rMax: 3.5, spacing: 0.14, wScale: 1.0, max: 1200, under: false, far: false },
          { segs: 3, bladesPer: 1, rMin: 2.5, rMax: 9.0, spacing: 0.28, wScale: 1.6, max: 1500, under: false, far: false },
          { segs: 1, bladesPer: 4, rMin: 7.0, rMax: 32.0, spacing: 0.85, wScale: 3.2, max: 1600, under: false, far: true },
          { segs: 1, bladesPer: 4, rMin: 0, rMax: 12.0, spacing: 0.32, wScale: 2.2, max: 1400, under: true, far: false },
        ]
      : [
          { segs: 7, bladesPer: 1, rMin: 0, rMax: 4.2, spacing: 0.088, wScale: 1.0, max: 7000, under: false, far: false },
          { segs: 3, bladesPer: 1, rMin: 3.2, rMax: 15.0, spacing: 0.17, wScale: 1.9, max: 14000, under: false, far: false },
          { segs: 1, bladesPer: 5, rMin: 11.0, rMax: 86.0, spacing: 0.72, wScale: 4.5, max: 18000, under: false, far: true },
          { segs: 1, bladesPer: 5, rMin: 0, rMax: 24.0, spacing: 0.26, wScale: 3.2, max: 12000, under: true, far: false },
        ];

    for (let i = 0; i < glLayers.length; i++) {
      const cfg = glLayers[i];
      const geo = cfg.bladesPer > 1
        ? createOpaqueTuftGeometry(cfg.bladesPer, cfg.under ? 0.17 : 0.26, 900 + i * 71)
        : createBladeRibbonGeometry(cfg.segs);
      const pose = new Float32Array(cfg.max * 4);
      const style = new Float32Array(cfg.max * 4);
      const meta = new Float32Array(cfg.max);
      const pAttr = new THREE.InstancedBufferAttribute(pose, 4);
      const sAttr = new THREE.InstancedBufferAttribute(style, 4);
      const mAttr = new THREE.InstancedBufferAttribute(meta, 1);
      pAttr.setUsage(THREE.DynamicDrawUsage);
      sAttr.setUsage(THREE.DynamicDrawUsage);
      mAttr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aPose', pAttr);
      geo.setAttribute('aStyle', sAttr);
      geo.setAttribute('aMeta', mAttr);
      geo.instanceCount = 0;
      this.geometries.push(geo);

      const ap: N = attribute('aPose', 'vec4');
      const as: N = attribute('aStyle', 'vec4');
      const am: N = attribute('aMeta', 'float');
      const mat = makeGrassLayerMaterial(
        `curbside-blade-grass-gl-${i}`,
        this.mask, this.noiseTex, this.reactGround, this.u, phone,
        { isTuft: cfg.bladesPer > 1, isUndergrowth: cfg.under, isFar: cfg.far, maxDist: cfg.rMax },
        () => ({ rootPos: ap.xyz, height: ap.w, width: as.x, yaw: as.y, lean: as.z, meta: am }),
      );
      this.materials.push(mat);

      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `curbside-blade-grass-gl-layer-${i}`;
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      this.group.add(mesh);
      this.meshes.push(mesh);
      this.glMeshes.push({ pose, style, meta, pAttr, sAttr, mAttr, geo, cfg });
    }
  }

  setTier(tier: QualityTier): void {
    this.tier = tier;
  }

  /** Compiles GPU compute culling pipelines behind the loading screen so zero pipelines compile during play. */
  prepareSteps(renderer: THREE.WebGPURenderer): (() => void | Promise<void>)[] {
    if (this.tier !== this.builtTier) this.build();
    if (!this.isWebGPU || !this.computeNodes.length || this.compiled) return [];
    const nodes = this.computeNodes;
    return [async () => {
      try {
        if (typeof (renderer as { computeAsync?: (n: unknown) => Promise<void> }).computeAsync === 'function') {
          await (renderer as { computeAsync: (n: unknown) => Promise<void> }).computeAsync(nodes);
        } else {
          renderer.compute(nodes);
        }
      } catch {
        renderer.compute(nodes);
      }
      this.compiled = true;
    }];
  }

  update(f: BladeGrassFrame): void {
    this.lastFrame = f;
    const cam = f.camera as THREE.PerspectiveCamera;
    this.u.uTime.value = f.time;
    const speed = Math.hypot(f.windX, f.windZ);
    if (speed > 0.05) this.u.uWindDir.value.set(f.windX / speed, f.windZ / speed);
    this.u.uWindAmp.value = f.still ? 0.08 : Math.min(2.1, 0.35 + 0.32 * Math.pow(speed, 0.78));
    this.u.uSunDir.value.copy(f.sunDir).normalize();
    const dayMul = Math.max(0.08, 1 - f.night * 0.85);
    this.u.uSunRad.value.copy(f.sunColor).multiplyScalar(f.sunIntensity * (1 - f.night * 0.8));
    this.u.uSkyRad.value.copy(f.skyColor).multiplyScalar(f.hemiIntensity * dayMul);
    this.u.uGroundRad.value.copy(f.groundColor).multiplyScalar(f.hemiIntensity * dayMul);
    this.u.uAmbRad.value.copy(f.ambientColor).multiplyScalar(f.ambientIntensity);
    this.u.uWet.value = f.wetness;
    this.u.uSnow.value = f.snow;
    this.u.uNight.value = f.night;
    const fov = typeof cam.fov === 'number' ? cam.fov : 60;
    this.u.uPixelAngle.value = (2 * Math.tan(THREE.MathUtils.degToRad(fov * 0.5))) / Math.max(1, f.pixels);

    cam.updateMatrixWorld();
    this.uCamPos.value.copy(cam.position);
    this.vp.copy(cam.matrixWorldInverse).premultiply(cam.projectionMatrix);
    this.uViewProj.value.copy(this.vp);

    if (this.isWebGPU) {
      if (this.renderer && this.group.visible && this.computeNodes.length) {
        this.renderer.compute(this.computeNodes);
        // Keep renderer.info triangle counts finite & honest without stalling the frame.
        if (++this.readFrame >= 30 && !this.reading) {
          this.readFrame = 0;
          void this.readCounts(this.renderer);
        }
      }
      return;
    }

    // WebGL 2 CPU culling & upload only when camera moves/turns significantly.
    const hashCpu = (x: number, z: number): number => {
      const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
      return s - Math.floor(s);
    };
    const smooth01 = (a: number, b: number, x: number): number => {
      const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const lawnLo = this.spec.lawnHeight?.[0] ?? 0.05;
    const lawnHi = this.spec.lawnHeight?.[1] ?? 0.08;
    const medLo = this.spec.meadowHeight?.[0] ?? 0.20;
    const medHi = this.spec.meadowHeight?.[1] ?? 0.40;

    cam.getWorldDirection(this.fwd);
    if (cam.position.distanceToSquared(this.lastCam) > 0.25 || this.fwd.dot(this.lastFwd) < 0.995) {
      this.lastCam.copy(cam.position);
      this.lastFwd.copy(this.fwd);
      const fl = Math.hypot(this.fwd.x, this.fwd.z) || 1;
      const ux = this.fwd.x / fl, uz = this.fwd.z / fl;
      for (let li = 0; li < this.glMeshes.length; li++) {
        const m = this.glMeshes[li];
        const { spacing, rMin, rMax, wScale, max, under, far, bladesPer } = m.cfg;
        const cX = Math.floor(cam.position.x / spacing);
        const cZ = Math.floor(cam.position.z / spacing);
        const radCells = Math.ceil(rMax / spacing);
        const cut = bladesPer > 1 ? 0.46 : 0.28;
        let cnt = 0;
        for (let dz = -radCells; dz <= radCells && cnt < max; dz++) {
          for (let dx = -radCells; dx <= radCells && cnt < max; dx++) {
            const cx = cX + dx, cz = cZ + dz;
            const h1 = hashCpu(cx + li * 13.7, cz), h2 = hashCpu(cx + 31.7, cz + 83.1);
            const wx = (cx + 0.06 + h1 * 0.88) * spacing;
            const wz = (cz + 0.06 + h2 * 0.88) * spacing;
            const rx = wx - cam.position.x, rz = wz - cam.position.z;
            const d = Math.hypot(rx, rz);
            if (d < rMin || d > rMax) continue;
            if (d > 2.2 && (rx * ux + rz * uz) / d < 0.44) continue;
            const mk = this.mask.sample(wx, wz);
            if (mk.grow <= cut) continue;
            const warp = (Math.sin(wx * 0.08 + wz * 0.05) * 4.0 + Math.cos(wx * 0.03 - wz * 0.07) * 2.5) * (far ? 1 : 0.25);
            const dW = d + warp;
            const h3 = hashCpu(cx - 17.3, cz + 47.9), h4 = hashCpu(cx + 63.4, cz - 29.2);
            const fadeOutSpan = far ? rMax * 0.56 : under ? 8.0 : rMax * 0.28;
            if (h3 > 1 - smooth01(rMax - fadeOutSpan, rMax, dW)) continue;
            const shrink = far ? 1 - smooth01(rMax * 0.42, rMax, dW) : under ? 1 - smooth01(rMax - 8, rMax, dW) : 1;
            const hBase = under
              ? (0.075 + h1 * 0.05) * (1 - mk.lawn) + (0.028 + h1 * 0.02) * mk.lawn
              : (medLo + h1 * (medHi - medLo)) * (1 - mk.lawn) + (lawnLo + h1 * (lawnHi - lawnLo)) * mk.lawn;
            const h = hBase * mk.edge * (far ? 0.03 + 0.97 * shrink : under ? 0.24 + 0.76 * shrink : 1);
            const wBase = (under ? 0.018 : 0.0055 + h4 * 0.006) * (1 - 0.24 * mk.lawn);
            const w = wBase * (far ? 2.4 + (wScale * 1.4 - 2.4) * smooth01(rMin, rMax, d) : wScale);
            m.pose[cnt * 4] = wx;
            m.pose[cnt * 4 + 1] = mk.elev;
            m.pose[cnt * 4 + 2] = wz;
            m.pose[cnt * 4 + 3] = h;
            m.style[cnt * 4] = w;
            m.style[cnt * 4 + 1] = h2 * Math.PI * 2;
            m.style[cnt * 4 + 2] = under ? 0.42 : (0.16 + h4 * 0.42) * (1 - mk.lawn) + (0.08 + h4 * 0.16) * mk.lawn;
            m.meta[cnt] = Math.round(mk.lawn * 255) + Math.min(0.99, h3);
            cnt++;
          }
        }
        m.geo.instanceCount = cnt;
        m.pAttr.needsUpdate = true;
        m.sAttr.needsUpdate = true;
        m.mAttr.needsUpdate = true;
        if (li === 0) this.statsObj.lod0 = cnt;
        else if (li === 1) this.statsObj.lod1 = cnt;
        else if (li === 2) this.statsObj.lod2 = cnt;
        else this.statsObj.under = cnt;
      }
      this.statsObj.blades = this.statsObj.lod0 + this.statsObj.lod1
        + this.statsObj.lod2 * this.glMeshes[2].cfg.bladesPer
        + this.statsObj.under * this.glMeshes[3].cfg.bladesPer;
    }
  }

  async readCounts(renderer: THREE.WebGPURenderer): Promise<BladeGrassStats> {
    if (this.isWebGPU && this.argsAttr && !this.reading) {
      this.reading = true;
      try {
        const res = await renderer.getArrayBufferAsync(this.argsAttr);
        const u32 = new Uint32Array(res);
        const counts = [0, 1, 2, 3].map((i) => Math.min(this.layerSpecs[i].cap, u32[i * 5 + 1] || 0));
        for (let i = 0; i < 4; i++) {
          const g = this.geometries[i] as THREE.InstancedBufferGeometry | undefined;
          if (g) g.instanceCount = Math.max(1, counts[i]);
        }
        this.statsObj.lod0 = counts[0];
        this.statsObj.lod1 = counts[1];
        this.statsObj.lod2 = counts[2];
        this.statsObj.under = counts[3];
        this.statsObj.blades = counts[0] + counts[1]
          + counts[2] * this.layerSpecs[2].bladesPer
          + counts[3] * this.layerSpecs[3].bladesPer;
      } catch {
        // Ignore readback races cleanly.
      } finally {
        this.reading = false;
      }
    }
    return { ...this.statsObj };
  }

  /** Re-runs compute/CPU culling for a moved camera (e.g. tools/capture) using the last frame's env. */
  refreshCamera(camera: THREE.Camera): void {
    if (this.lastFrame) this.update({ ...this.lastFrame, camera });
  }

  dispose(): void {
    this.clearLayers();
    this.group.removeFromParent();
    this.noiseTex.dispose();
    this.mask.dispose();
  }
}

void worldLight;
