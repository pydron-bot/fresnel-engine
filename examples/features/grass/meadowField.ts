/**
 * Closed evening meadow system (numbers for High; the other tiers' are in `layers` and `glLayers` below):
 * - LOD0 (0..4.5 m): 7-segment cubic Bezier individual blades (0.55–1.2 cm foot, 25–50 cm long, ±38° curved normals).
 * - LOD1 (3.0..15.5 m): 3-segment cubic Bezier individual blades.
 * - LOD2 (11.0..95.0 m): 5-blade opaque tuft of single curved triangles (no alphaTest!), wider & fewer with distance.
 * - Undergrowth (0..26.0 m): 5-blade dense darker short tufts (8–13 cm) hiding the floor between tall blades.
 * - Green fibrous meadow ground (`buildMeadowFiberTexture`, 512×512 seamless mipmapped) shared in color with every blade.
 * - Calm natural tips (no neon yellow-green!), green-sage horizon haze (no sandy orange wash!).
 * - WebGPU: 4 dedicated compute passes -> 4 indirect draws (`resetArgs`, `cullZ0`, `cullZ1`, `cullZ2`, `cullUnder`).
 * - WebGL 2: CPU-culled instanced arrays with the same feathered fade (zero hard edge!).
 * - Flat-color coverage test mode (`setCoverageMode(true)`) measures bare ground % within 20 m outside the car track.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { createBladeRibbonGeometry, evalRealBladeVertex, flipBladeNormal } from './realBlade';
import { meadowHeight, MeadowTrail, TRAIL_HALF } from './meadow';
import { buildMeadowFiberTexture, buildMeadowNoiseTexture } from './meadowTextures';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const {
  abs, atomicAdd, atomicStore, attribute, cameraPosition, clamp, cos, dot, float, floor, Fn, fract,
  If, instanceIndex, length, max, min, mix, normalize, positionPrevious, positionWorld, pow, select, sin, smoothstep,
  storage, texture, uint, uniform, varyingProperty, vec2, vec3, vec4,
} = TSL as N;

/**
 * A blade is drawn while its own random number is below the chance of its place, which falls towards the edges of its
 * layer. It does not come and go at full height: it grows over this last part of the chance.
 */
const GROW = 0.15;

const hash2 = (p: N): N => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));

/** Builds an opaque multi-blade tuft of `bladeCount` single tapered triangles radiating around origin.
 * Attributes: `bladeUv` = (t in 0..1, side in -1..1, 0 at tip), `tuftMeta` = (ox, oz, yawOff, hMul).
 * ZERO alphaTest!
 */
function createOpaqueTuftGeometry(bladeCount: number, spread: number, seed: number): THREE.InstancedBufferGeometry {
  let s = seed >>> 0;
  const rng = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const verts = bladeCount * 3;
  const pos = new Float32Array(verts * 3);
  const uv = new Float32Array(verts * 2);
  const meta = new Float32Array(verts * 4);
  const idx = new Uint16Array(verts);
  let vo = 0;
  for (let b = 0; b < bladeCount; b++) {
    const yawOff = (b / bladeCount) * Math.PI * 2 + (rng() - 0.5) * 0.9;
    const rad = Math.sqrt(rng()) * spread;
    const ang = rng() * Math.PI * 2;
    const ox = Math.cos(ang) * rad;
    const oz = Math.sin(ang) * rad;
    const hMul = 0.72 + rng() * 0.52;
    const entries: [number, number][] = [[0, -1], [0, 1], [1, 0]];
    for (const [t, side] of entries) {
      pos[vo * 3] = ox + side * 0.01;
      pos[vo * 3 + 1] = t * 0.35;
      pos[vo * 3 + 2] = oz;
      uv[vo * 2] = t;
      uv[vo * 2 + 1] = side;
      meta[vo * 4] = ox;
      meta[vo * 4 + 1] = oz;
      meta[vo * 4 + 2] = yawOff;
      meta[vo * 4 + 3] = hMul;
      idx[vo] = vo;
      vo++;
    }
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('bladeUv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('tuftMeta', new THREE.BufferAttribute(meta, 4));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  return geo;
}

/** Exact GPU meadow height (matches CPU `meadowHeight`). */
function gpuMeadowHeight(xz: N): N {
  const rM = length(xz).toVar();
  const gentle = sin(xz.x.mul(0.042).add(0.4)).mul(cos(xz.y.mul(0.036).sub(0.3))).mul(0.38)
    .add(sin(xz.x.mul(0.09).sub(xz.y.mul(0.07)).add(1.1)).mul(0.14));
  const ringT = smoothstep(64, 185, rM).toVar();
  const hills = ringT.mul(ringT).mul(
    float(14.5).add(sin(xz.x.mul(0.021).add(xz.y.mul(0.015))).mul(7.5))
      .add(cos(xz.x.mul(0.034).sub(xz.y.mul(0.028))).mul(4.5)),
  );
  return gentle.add(hills);
}

/** Lush green meadow ground color (with fibrous tile near, rare subtle dry drifts only here & there). */
function sampleMeadowGround(
  noiseTex: THREE.DataTexture,
  fiberTex: THREE.DataTexture,
  xz: N,
  level0: boolean,
): { col: N; dryness: N } {
  const sMacro = (level0 ? texture(noiseTex, xz.mul(0.014)).level(0) : texture(noiseTex, xz.mul(0.014))).toVar();
  const sPatch = (level0 ? texture(noiseTex, xz.mul(0.062).add(vec2(0.37, 0.19))).level(0) : texture(noiseTex, xz.mul(0.062).add(vec2(0.37, 0.19)))).toVar();
  const fiberNear = (level0 ? texture(fiberTex, xz.mul(0.38)).level(0) : texture(fiberTex, xz.mul(0.38))).rgb.toVar();
  const fiberMed = (level0 ? texture(fiberTex, xz.mul(0.068).add(vec2(0.17, 0.43))).level(0) : texture(fiberTex, xz.mul(0.068).add(vec2(0.17, 0.43)))).rgb.toVar();
  const fiber = mix(fiberNear, fiberMed, level0 ? 0.35 : 0.42).toVar();

  // Natural evening meadow greens + olive & subtle dry patches (never pure neon green, never sandy tan!).
  const deepMeadow = vec3(0.014, 0.048, 0.008);
  const richMeadow = vec3(0.028, 0.082, 0.013);
  const oliveMeadow = vec3(0.048, 0.088, 0.016);
  const dryPatch = vec3(0.072, 0.080, 0.022); // warm olive-straw patch

  const macroMix = smoothstep(0.18, 0.80, sMacro.r.mul(0.60).add(sMacro.g.mul(0.40)));
  const oliveMix = smoothstep(0.30, 0.82, sPatch.g);
  const dryMask = smoothstep(0.66, 0.90, sMacro.g.mul(0.55).add(sPatch.b.mul(0.45))).toVar();

  const macroCol = mix(deepMeadow, richMeadow, macroMix).toVar();
  macroCol.assign(mix(macroCol, oliveMeadow, oliveMix.mul(0.58)));
  macroCol.assign(mix(macroCol, dryPatch, dryMask.mul(0.60)));

  // Visible dark/light mottled turf even from 20 m up with grass hidden!
  const dapple = mix(float(0.68), float(1.30), smoothstep(0.20, 0.80, sPatch.r.mul(0.55).add(sPatch.a.mul(0.45))));
  const col = mix(macroCol.mul(dapple), fiber.mul(mix(vec3(0.88, 0.98, 0.76), vec3(1.18, 0.98, 0.64), dryMask.mul(0.65))), level0 ? 0.36 : 0.76);
  return { col, dryness: dryMask };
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
  const s3 = hash2(bestSeed.mul(13.7));
  const s4 = hash2(bestSeed.mul(29.3).add(vec2(5.1, -3.7)));
  return {
    center: bestCenter.mul(cellSize),
    lean: mix(float(0.18), float(0.46), bestSeed.x),
    heightBias: mix(float(0.84), float(1.18), bestSeed.y),
    tint: s3,
    yawBias: s4.mul(6.283185),
  };
}

interface SharedUniforms {
  uTime: N;
  uLastTime: N;
  uWind: N;
  uSunDir: N;
  uSunColor: N;
  uSkyColor: N;
  uCarPose: N;
  uPixelAngle: N;
  uCoverage: N;
}

/** Shared blade/tuft lighting & wind material for ALL 4 layers (LOD0, LOD1, LOD2 tuft, Undergrowth tuft). */
function makeLayerMaterial(
  name: string,
  noiseTex: THREE.DataTexture,
  fiberTex: THREE.DataTexture,
  trail: MeadowTrail,
  u: SharedUniforms,
  opts: { isTuft: boolean; isUndergrowth: boolean; isFar: boolean },
  getBlade: () => { rootPos: N; height: N; width: N; yaw: N; lean: N; tint: N },
): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  mat.name = name;
  mat.fog = false;

  const vCol: N = varyingProperty('vec3', 'vMCol');
  const vN: N = varyingProperty('vec3', 'vMN');
  const vSun: N = varyingProperty('float', 'vMSun');
  const vT: N = varyingProperty('float', 'vMT');
  const vDist: N = varyingProperty('float', 'vMDist');
  const vW: N = varyingProperty('vec3', 'vMW');
  const vCarLit: N = varyingProperty('float', 'vMCar');
  const vPress: N = varyingProperty('float', 'vMPress');
  const vMask: N = varyingProperty('float', 'vMMask');

  const aUv: N = attribute('bladeUv', 'vec2');
  const aTuft: N = opts.isTuft ? attribute('tuftMeta', 'vec4') : null;

  // The place itself, not `vertexNode`: from it three.js works out the motion that temporal anti-aliasing needs.
  mat.positionNode = Fn((builder: N) => {
    const bd = getBlade();
    const baseRoot = bd.rootPos.toVar();
    const yaw0 = bd.yaw.toVar();
    const h0 = bd.height.toVar();
    const rootPos = baseRoot.toVar();
    if (opts.isTuft && aTuft) {
      const cy0 = cos(yaw0), sy0 = sin(yaw0);
      const rx = aTuft.x.mul(cy0).add(aTuft.y.mul(sy0));
      const rz = aTuft.y.mul(cy0).sub(aTuft.x.mul(sy0));
      // Widen tuft footprint gracefully with distance for seamless far carpet coverage.
      const dRough = length(vec2(baseRoot.x, baseRoot.z).sub(cameraPosition.xz));
      const spreadMul = opts.isFar ? mix(float(1.0), float(2.35), smoothstep(14.0, 62.0, dRough)) : float(1.0);
      rootPos.assign(vec3(baseRoot.x.add(rx.mul(spreadMul)), baseRoot.y, baseRoot.z.add(rz.mul(spreadMul))));
      yaw0.addAssign(aTuft.z);
      h0.mulAssign(aTuft.w);
    }

    const clumpXZ = vec2(rootPos.x, rootPos.z).toVar();
    const phase = fract(sin(dot(clumpXZ, vec2(12.9898, 78.233))).mul(43758.5453)).mul(6.283185);

    // Wind: slow wide gust wave + quick flutter (both scaled by t^2 inside evalRealBladeVertex).
    const windDir = vec2(0.86, 0.51);
    const along = dot(clumpXZ, windDir).toVar();
    const crossW = dot(clumpXZ, vec2(-0.51, 0.86));
    const windScale = opts.isUndergrowth ? float(0.28) : float(1.0);
    const windAt = (time: N): { gust: N; windXZ: N } => {
      const gustN = texture(noiseTex, clumpXZ.mul(0.017).sub(windDir.mul(time.mul(0.055)))).level(0).r;
      const wave1 = sin(along.mul(0.22).sub(time.mul(2.35)).add(gustN.mul(4.0))).mul(0.5).add(0.5);
      const wave2 = sin(along.mul(0.46).add(crossW.mul(0.14)).sub(time.mul(3.2)).add(phase)).mul(0.5).add(0.5);
      const gust = pow(wave1, 1.5).mul(0.75).add(wave2.mul(0.25)).toVar();
      const flutter = sin(time.mul(4.7).add(phase.mul(2.0)).add(clumpXZ.x.mul(1.8))).mul(0.024);
      return { gust, windXZ: windDir.mul(gust.mul(0.22).add(flutter).add(0.025).mul(u.uWind).mul(windScale)).toVar() };
    };
    const { gust, windXZ } = windAt(u.uTime);

    // Persistent car press/push tire track.
    const tUv = clumpXZ.add(TRAIL_HALF).div(TRAIL_HALF * 2);
    const inside = clamp(min(min(tUv.x, tUv.y), min(tUv.x.oneMinus(), tUv.y.oneMinus())).mul(24), 0, 1);
    const tr = texture(trail.texture, clamp(tUv, 0.002, 0.998)).level(0);
    const press = tr.r.mul(inside).toVar();
    const pushDir = tr.gb.mul(2).sub(1).toVar();
    const scuff = tr.a.mul(inside).toVar();

    // Ground normal for smooth far-field blending (eliminates sparkle).
    const hE = gpuMeadowHeight(clumpXZ.add(vec2(0.5, 0)));
    const hN = gpuMeadowHeight(clumpXZ.add(vec2(0, 0.5)));
    const gN = normalize(vec3(rootPos.y.sub(hE), 0.5, rootPos.y.sub(hN))).toVar();

    const ev = evalRealBladeVertex({
      t: aUv.x,
      side: aUv.y,
      rootPos,
      height: h0,
      baseWidth: bd.width,
      yaw: yaw0,
      lean: bd.lean,
      windXZ,
      press,
      pushDir,
      groundNormal: gN,
      pixelAngle: u.uPixelAngle,
      widthScale: float(1.0),
      bendNormalBlendEnd: opts.isFar ? 26.0 : 32.0,
      lastWindXZ: builder.needsPreviousData() ? windAt(u.uLastTime).windXZ : undefined,
    });
    if (ev.lastPos) positionPrevious.assign(ev.lastPos);

    // Analytic car shadow (0 shadow-map fetch cost).
    const relC = clumpXZ.sub(u.uCarPose.xy).toVar();
    const sunOff = u.uSunDir.xz.mul(-1.05 / 0.28).mul(clamp(float(0.28).div(max(u.uSunDir.y, 0.14)), 0.4, 2.2));
    const shP = relC.sub(sunOff.mul(0.35)).toVar();
    const scx = shP.x.mul(u.uCarPose.w).sub(shP.y.mul(u.uCarPose.z));
    const scz = shP.x.mul(u.uCarPose.z).add(shP.y.mul(u.uCarPose.w));
    const bodySh = float(1).sub(smoothstep(0.72, 1.22, abs(scx))).mul(float(1).sub(smoothstep(1.85, 2.68, abs(scz)))).toVar();
    const castP = relC.sub(sunOff.mul(0.95)).toVar();
    const ccx = castP.x.mul(u.uCarPose.w).sub(castP.y.mul(u.uCarPose.z));
    const ccz = castP.x.mul(u.uCarPose.z).add(castP.y.mul(u.uCarPose.w));
    const castSh = float(1).sub(smoothstep(0.65, 1.28, abs(ccx))).mul(float(1).sub(smoothstep(1.95, 2.95, abs(ccz)))).mul(0.75);
    const carLit = float(1).sub(max(bodySh, castSh).mul(0.72)).toVar();

    // Shared meadow ground color + clump hue variety + straw tips + 5–10% dead golden-brown blades!
    const g = sampleMeadowGround(noiseTex, fiberTex, clumpXZ, true);
    const t = aUv.x;
    const dist = ev.dist;
    const farMix = smoothstep(18.0, 74.0, dist);
    const rootShade = opts.isUndergrowth ? float(0.52) : mix(float(0.40), float(0.96), farMix);
    const tipShade = opts.isUndergrowth ? float(0.90) : mix(float(1.14), float(0.98), farMix);
    const shadeT = mix(rootShade, tipShade, pow(t, 0.85));
    // Clumps differ in hue (cool blue-green -> lush green -> warm olive -> straw-tipped) + ~8% dead blades!
    const coolHue = vec3(0.76, 0.96, 0.88);
    const oliveHue = vec3(1.18, 1.04, 0.66);
    const strawTip = vec3(1.36, 1.08, 0.56);
    const clumpHue = mix(coolHue, oliveHue, bd.tint.mul(0.72).add(g.dryness.mul(0.28)));
    const tipColor = mix(clumpHue, strawTip, smoothstep(0.58, 1.0, t).mul(bd.tint.mul(0.52).add(g.dryness.mul(0.35))));
    const albedo = g.col.mul(shadeT).mul(mix(vec3(1, 1, 1), tipColor, t.mul(mix(float(0.68), float(0.26), farMix)))).toVar();
    // 5–10% scattered dead/dry golden-brown blades (stronger inside drier drifts, softened far away).
    const deadSeed = hash2(clumpXZ.mul(1.73).add(vec2(19.1, -37.7)));
    const deadCut = mix(float(0.92), float(0.84), g.dryness);
    const isDead = smoothstep(deadCut, deadCut.add(0.03), deadSeed).mul(float(1.0).sub(farMix.mul(0.65)));
    const deadCol = vec3(0.115, 0.088, 0.030).mul(mix(float(0.52), float(1.18), t));
    albedo.assign(mix(albedo, deadCol, isDead));
    albedo.assign(mix(albedo, albedo.mul(vec3(0.46, 0.44, 0.36)), scuff.mul(0.74)));

    // Coverage measurement mask: 1 within 20 m of car & outside car tire track, else 0.
    const distCar = length(clumpXZ.sub(u.uCarPose.xy));
    const inMask = float(1).sub(smoothstep(19.9, 20.1, distCar)).mul(float(1).sub(smoothstep(0.15, 0.25, scuff)));

    vCol.assign(albedo);
    vN.assign(ev.normal);
    vSun.assign(gust.mul(0.34).add(0.66));
    vT.assign(t);
    vDist.assign(dist);
    vW.assign(ev.worldPos);
    vCarLit.assign(carLit);
    vPress.assign(press);
    vMask.assign(inMask);

    return ev.worldPos;
  })();

  // Use colorNode (NOT fragmentNode!) so Ultra's MRT velocity target is emitted cleanly with 0 WebGPU errors.
  mat.colorNode = Fn(() => {
    const n = flipBladeNormal(vN).toVar();
    const viewDir = normalize(cameraPosition.sub(vW)).toVar();
    const ndl = max(dot(n, u.uSunDir), 0.0).toVar();
    const farBlend = smoothstep(38.0, 102.0, vDist);
    const wrap = clamp(ndl.mul(0.80).add(0.24), 0.16, 1.0);
    const direct = u.uSunColor.mul(mix(wrap, clamp(ndl.mul(0.85).add(0.16), 0.16, 0.98), farBlend)).mul(mix(0.44, 1.02, smoothstep(0.0, 0.85, vT))).mul(vCarLit).mul(mix(vSun, float(0.98), farBlend));
    const ambient = u.uSkyColor.mul(mix(0.44, 0.96, vT)).add(vec3(0.018, 0.032, 0.011));

    const halfV = normalize(u.uSunDir.add(viewDir));
    const spec = pow(max(dot(n, halfV), 0.0), opts.isFar ? 10.0 : 20.0)
      .mul(smoothstep(0.25, 0.95, vT)).mul(vCarLit).mul(mix(1.0, 0.18, vPress))
      .mul(opts.isUndergrowth ? 0.02 : opts.isFar ? float(0.035).mul(float(1).sub(farBlend)) : 0.08);

    // Calmer warm evening backlit translucency (soft golden-olive glow, zero neon lime).
    const back = pow(clamp(dot(viewDir.negate(), u.uSunDir), 0, 1), 3.0);
    const trans = back.mul(pow(vT, 1.45)).mul(vCarLit).mul(mix(1.0, 0.2, vPress))
      .mul(opts.isUndergrowth ? 0.08 : mix(0.74, 0.0, smoothstep(28, 92, vDist)));

    // Gently settle far LOD2 brightness onto shaded hillside turf curve (erases faint dark seam from eye/3 m).
    const farSettle = mix(float(1.0), float(0.88), smoothstep(46.0, 106.0, vDist));
    let lit: N = vCol.mul(direct.add(ambient)).mul(farSettle).add(u.uSunColor.mul(vCol.mul(1.75).add(vec3(0.020, 0.034, 0.008))).mul(trans.mul(0.60))).add(u.uSunColor.mul(spec));
    // Cool green-sage atmospheric distance blend (eliminates sandy orange haze wash!).
    const fogT = smoothstep(50, 240, vDist).mul(0.26);
    const fogCol = mix(vec3(0.08, 0.15, 0.07), u.uSkyColor.mul(0.32), 0.28);
    lit = mix(lit, fogCol, fogT);

    // Coverage measurement mode: pure green inside 20 m mask outside tire track, black otherwise.
    const covCol = select(vMask.greaterThan(0.5), vec3(0, 1, 0), vec3(0, 0, 0));
    return select(u.uCoverage.greaterThan(0.5), covCol, lit);
  })();

  return mat;
}

export interface MeadowFieldStats {
  mode: 'webgpu-indirect' | 'webgl2-tiled';
  tier: string;
  candidates: number;
  lod0Drawn: number;
  lod1Drawn: number;
  lod2Tufts: number;
  underTufts: number;
  totalBlades: number;
  draws: number;
}

export interface MeadowFieldSystem {
  readonly ground: THREE.Mesh;
  readonly grassGroup: THREE.Group;
  readonly uniforms: { wind: any; density: any };
  readonly isCompute: boolean;
  update(renderer: THREE.WebGPURenderer, camera: THREE.PerspectiveCamera, time: number, sunDir: THREE.Vector3, sunColor: THREE.Color, skyColor: THREE.Color, carX: number, carZ: number, carYaw: number): void;
  readCounts(renderer: THREE.WebGPURenderer): Promise<MeadowFieldStats>;
  setVisible(on: boolean): void;
  setCoverageMode(on: boolean): void;
  dispose(): void;
}

export function buildMeadowField(
  renderer: THREE.WebGPURenderer,
  scene: THREE.Scene,
  opts: { tier: 'phone' | 'low' | 'medium' | 'high' | 'ultra'; trail: MeadowTrail },
): MeadowFieldSystem {
  const { tier, trail } = opts;
  const phone = tier === 'phone' || tier === 'low';
  const ultra = tier === 'ultra';
  const noiseTex = buildMeadowNoiseTexture();
  const fiberTex = buildMeadowFiberTexture();
  const isWebGPU = !!(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend;

  const u: SharedUniforms = {
    uTime: uniform(0),
    uLastTime: uniform(0),
    uWind: uniform(1.0),
    uSunDir: uniform(new THREE.Vector3(-0.55, 0.18, -0.81).normalize()),
    uSunColor: uniform(new THREE.Color(1.0, 0.72, 0.42)),
    uSkyColor: uniform(new THREE.Color(0.28, 0.40, 0.56)),
    uCarPose: uniform(new THREE.Vector4(0, 0, 0, 1)),
    uPixelAngle: uniform(0.0008),
    uCoverage: uniform(0),
  };
  const uDensity = uniform(1.0);
  const uCamPos = uniform(new THREE.Vector3());
  const uViewProj = uniform(new THREE.Matrix4());

  // ---- Lush green fibrous meadow ground (shared exact color + tire scuff + coverage magenta mask).
  const gSegs = phone ? 44 : 160;
  const gGeo = new THREE.PlaneGeometry(460, 460, gSegs, gSegs);
  gGeo.rotateX(-Math.PI / 2);
  const gPos = gGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < gPos.count; i++) gPos.setY(i, meadowHeight(gPos.getX(i), gPos.getZ(i)));
  gGeo.computeVertexNormals();

  // Use MeshLambertNodeMaterial so turf has ZERO grazing plastic Fresnel sheen (eliminates orange horizon glare!)
  // while still receiving crisp shadows from the car and trees.
  const gMat = new THREE.MeshLambertNodeMaterial();
  gMat.colorNode = Fn(() => {
    const xz = positionWorld.xz;
    const g = sampleMeadowGround(noiseTex, fiberTex, xz, false);
    const col = g.col.toVar();
    const tUv = xz.add(TRAIL_HALF).div(TRAIL_HALF * 2);
    const inside = clamp(min(min(tUv.x, tUv.y), min(tUv.x.oneMinus(), tUv.y.oneMinus())).mul(24), 0, 1);
    const tr = texture(trail.texture, clamp(tUv, 0.002, 0.998));
    const scuff = tr.a.mul(inside);
    col.assign(mix(col, col.mul(vec3(0.42, 0.40, 0.32)), scuff.mul(0.76)));
    return select(u.uCoverage.greaterThan(0.5), vec3(0, 0, 0), col);
  })();
  (gMat as THREE.MeshLambertNodeMaterial & { emissiveNode: N }).emissiveNode = Fn(() => {
    const xz = positionWorld.xz;
    const tUv = xz.add(TRAIL_HALF).div(TRAIL_HALF * 2);
    const inside = clamp(min(min(tUv.x, tUv.y), min(tUv.x.oneMinus(), tUv.y.oneMinus())).mul(24), 0, 1);
    const scuff = texture(trail.texture, clamp(tUv, 0.002, 0.998)).a.mul(inside);
    const distCar = length(xz.sub(u.uCarPose.xy));
    const inMask = float(1).sub(smoothstep(19.9, 20.1, distCar)).mul(float(1).sub(smoothstep(0.15, 0.25, scuff)));
    const covCol = select(inMask.greaterThan(0.5), vec3(1, 0, 1), vec3(0, 0, 0));
    return select(u.uCoverage.greaterThan(0.5), covCol, vec3(0, 0, 0));
  })();
  const ground = new THREE.Mesh(gGeo, gMat);
  ground.name = 'meadow: ground';
  ground.receiveShadow = true;
  scene.add(ground);

  const grassGroup = new THREE.Group();
  grassGroup.name = 'meadow: real grass';
  scene.add(grassGroup);

  const stats: MeadowFieldStats = {
    mode: isWebGPU ? 'webgpu-indirect' : 'webgl2-tiled',
    tier, candidates: 0, lod0Drawn: 0, lod1Drawn: 0, lod2Tufts: 0, underTufts: 0, totalBlades: 0, draws: 4,
  };

  if (isWebGPU) {
    // 4 dedicated GPU compute layers -> 4 indirect draws (zero alphaTest, zero square edges):
    // single blades of 7 and of 3 segments, far tufts, undergrowth (see the head of this file).
    const layers = phone
      ? [
          // Phone: targets 28k–36k blades, < 60k ALL scene tris, <= 0.8 ms at 390×844!
          { grid: 98, spacing: 0.088, rMin: 0.0, rMax: 3.5, fadeIn: 0.0, fadeOut: 0.9, cap: 550, idxCount: 39, wScale: 1.0, bladesPer: 1, under: false, far: false },
          { grid: 184, spacing: 0.138, rMin: 2.5, rMax: 10.5, fadeIn: 1.0, fadeOut: 2.6, cap: 2_000, idxCount: 15, wScale: 1.7, bladesPer: 1, under: false, far: false },
          { grid: 320, spacing: 0.325, rMin: 7.5, rMax: 44.0, fadeIn: 3.5, fadeOut: 24.0, cap: 4_800, idxCount: 15, wScale: 4.0, bladesPer: 5, under: false, far: true },
          { grid: 340, spacing: 0.122, rMin: 0.0, rMax: 18.0, fadeIn: 0.0, fadeOut: 6.5, cap: 4_600, idxCount: 15, wScale: 3.2, bladesPer: 5, under: true, far: false },
        ]
      : ultra
      ? [
          // Ultra: targets 320k–360k blades in picture, <= 8 ms at 1920×1080!
          { grid: 280, spacing: 0.038, rMin: 0.0, rMax: 4.4, fadeIn: 0.0, fadeOut: 1.1, cap: 24_000, idxCount: 39, wScale: 1.0, bladesPer: 1, under: false, far: false },
          { grid: 600, spacing: 0.062, rMin: 3.0, rMax: 16.0, fadeIn: 1.5, fadeOut: 3.6, cap: 100_000, idxCount: 15, wScale: 1.85, bladesPer: 1, under: false, far: false },
          { grid: 600, spacing: 0.39, rMin: 11.0, rMax: 108.0, fadeIn: 5.0, fadeOut: 66.0, cap: 95_000, idxCount: 15, wScale: 4.6, bladesPer: 5, under: false, far: true },
          { grid: 564, spacing: 0.110, rMin: 0.0, rMax: 28.0, fadeIn: 0.0, fadeOut: 9.0, cap: 90_000, idxCount: 15, wScale: 3.4, bladesPer: 5, under: true, far: false },
        ]
      : [
          // High: targets 175k–198k blades in picture (strictly <= 200k), <= 10% bare ground, <= 4 ms at 1920×1080!
          { grid: 252, spacing: 0.042, rMin: 0.0, rMax: 4.5, fadeIn: 0.0, fadeOut: 1.0, cap: 16_000, idxCount: 39, wScale: 1.0, bladesPer: 1, under: false, far: false },
          { grid: 480, spacing: 0.078, rMin: 3.0, rMax: 15.5, fadeIn: 1.4, fadeOut: 3.4, cap: 60_000, idxCount: 15, wScale: 1.9, bladesPer: 1, under: false, far: false },
          { grid: 436, spacing: 0.56, rMin: 11.0, rMax: 108.0, fadeIn: 5.0, fadeOut: 66.0, cap: 55_000, idxCount: 15, wScale: 4.9, bladesPer: 5, under: false, far: true },
          { grid: 440, spacing: 0.132, rMin: 0.0, rMax: 26.0, fadeIn: 0.0, fadeOut: 8.5, cap: 60_000, idxCount: 15, wScale: 3.7, bladesPer: 5, under: true, far: false },
        ];

    stats.candidates = layers.reduce((acc, l) => acc + l.grid * l.grid, 0);
    const out0Bufs = layers.map((l) => new THREE.StorageBufferAttribute(new Float32Array(l.cap * 4), 4));
    const out1Bufs = layers.map((l) => new THREE.StorageBufferAttribute(new Float32Array(l.cap * 4), 4));
    const out0W = layers.map((l, i) => storage(out0Bufs[i], 'vec4', l.cap));
    const out1W = layers.map((l, i) => storage(out1Bufs[i], 'vec4', l.cap));
    const out0R = layers.map((l, i) => storage(out0Bufs[i], 'vec4', l.cap).toReadOnly());
    const out1R = layers.map((l, i) => storage(out1Bufs[i], 'vec4', l.cap).toReadOnly());

    const argsInit = new Uint32Array(20);
    layers.forEach((l, i) => { argsInit[i * 5] = l.idxCount; });
    const argsAttr = new THREE.IndirectStorageBufferAttribute(argsInit, 1);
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

    const makeCullNode = (li: number) => {
      const l = layers[li];
      const total = l.grid * l.grid;
      const argIdx = li * 5 + 1;
      const warpMax = l.far ? 6.5 : l.under ? 2.6 : li === 1 ? 2.0 : 0.7;
      return Fn(() => {
        const idx = instanceIndex.toVar();
        If(idx.lessThan(uint(total)), () => {
          const lf = float(idx);
          const gz = floor(lf.div(float(l.grid)));
          const gx = lf.sub(gz.mul(float(l.grid)));
          const halfG = float(l.grid * 0.5);
          const camCell = floor(uCamPos.xz.div(float(l.spacing)));
          const cell = camCell.add(vec2(gx.sub(halfG), gz.sub(halfG))).toVar();

          const h1 = hash2(cell.add(vec2(li * 13.7, 0))).toVar();
          const h2 = hash2(cell.add(vec2(31.7 + li * 7.1, 83.1))).toVar();
          const h3 = hash2(cell.add(vec2(-17.3, 47.9 + li * 11.3))).toVar();
          const h4 = hash2(cell.add(vec2(63.4, -29.2 + li * 5.7))).toVar();

          const rawXZ = cell.add(vec2(h1, h2).mul(0.92).add(0.04)).mul(float(l.spacing)).toVar();
          const vc = voronoiClump(rawXZ, l.under ? 0.65 : 0.54);
          const pull = l.far ? 0.06 : l.under ? 0.08 : li === 0 ? 0.24 : 0.16;
          const rootXZ = mix(rawXZ, vc.center, pull).toVar();

          const dist = length(rootXZ.sub(uCamPos.xz)).toVar();
          const warpTex = texture(noiseTex, rootXZ.mul(0.022)).level(0);
          const warp = warpTex.r.sub(0.5).mul(warpMax).add(warpTex.g.sub(0.5).mul(warpMax * 0.4));
          const dW = dist.add(warp).toVar();

          const fadeIn = l.fadeIn <= 0 ? float(1.0) : smoothstep(float(l.rMin), float(l.rMin + l.fadeIn), dW);
          const fadeOut = float(1.0).sub(smoothstep(float(l.rMax - l.fadeOut), float(l.rMax), dW));
          // Tufts shrink towards their outer edge anyway (`outerShrink`), so only their inner edge has to grow.
          const rare = h3.div(max(uDensity, 0.01)).toVar();
          const risen = (l.bladesPer > 1 ? fadeIn : fadeIn.mul(fadeOut)).mul(1 + GROW).toVar();
          const keep = l.bladesPer > 1 ? min(risen, 1.0).mul(fadeOut) : risen;

          If(rare.lessThan(keep).and(dist.lessThan(float(l.rMax + 2.0))), () => {
            const gy = gpuMeadowHeight(rootXZ).toVar();
            const midW = vec3(rootXZ.x, gy.add(l.under ? 0.08 : 0.22), rootXZ.y);
            const clip = uViewProj.mul(vec4(midW, 1.0)).toVar();
            const inZ = clip.w.greaterThan(float(-0.7));
            const inX = abs(clip.x).lessThan(clip.w.mul(1.16).add(0.95));
            const inY = abs(clip.y).lessThan(clip.w.mul(1.24).add(0.95));
            If(inZ.and(inX).and(inY), () => {
              const slot = atomicAdd(argsAtomic.element(uint(argIdx)), uint(1)).toVar();
              If(slot.lessThan(uint(l.cap)), () => {
                // Dimensions:
                // LOD0/1: 0.55–1.2 cm foot width (scaled smoothly in LOD1 for equal cover), 25–50 cm tall.
                // LOD2 tuft: 5 opaque single triangles widening smoothly with distance, shrinking height 40->95 m.
                // Undergrowth: 6–12 cm dense darker base tufts hiding the floor at low cost.
                const baseW = l.under
                  ? mix(float(0.020), float(0.030), h4)
                  : mix(float(0.0055), float(0.012), h4);
                const rampW = l.far
                  ? mix(float(2.6), float(l.wScale * 1.45), smoothstep(float(l.rMin), float(l.rMax), dist))
                  : l.under
                    ? mix(float(1.55), float(l.wScale), smoothstep(float(0.0), float(l.rMax), dist))
                    : li === 1
                      ? mix(float(1.24), float(l.wScale), smoothstep(float(l.rMin), float(l.rMax), dist))
                      : float(1.0);
                const outerShrink = l.far
                  ? float(1.0).sub(smoothstep(float(40.0), float(l.rMax - 2.0), dW))
                  : l.under
                    ? float(1.0).sub(smoothstep(float(l.rMax - 8.0), float(l.rMax), dW))
                    : float(1.0);
                const hRaw = l.under
                  ? mix(float(0.080), float(0.130), h1)
                  : clamp(mix(float(0.25), float(0.50), h1).mul(vc.heightBias), 0.25, 0.52);
                const height = hRaw.mul(l.far ? mix(float(0.03), float(1.0), outerShrink) : l.under ? mix(float(0.22), float(1.0), outerShrink) : float(1.0)).mul(clamp(risen.sub(rare).div(GROW), 0.0, 1.0));
                const yaw = mix(vc.yawBias, h2.mul(6.283185), 0.55);
                const lean = l.under
                  ? mix(float(0.32), float(0.65), h4)
                  : clamp(mix(vc.lean, mix(float(0.14), float(0.62), h4), 0.45), 0.14, 0.66);
                const tint = clamp(mix(vc.tint, h3, 0.4), 0.0, 1.0);

                out0W[li].element(slot).assign(vec4(rootXZ.x, gy, rootXZ.y, height));
                out1W[li].element(slot).assign(vec4(baseW.mul(rampW), yaw, lean, tint));
              });
            });
          });
        });
      })().compute(total);
    };

    const computeNodes = [resetArgs, makeCullNode(0), makeCullNode(1), makeCullNode(2), makeCullNode(3)];
    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    for (let i = 0; i < 4; i++) {
      const l = layers[i];
      const geo = l.bladesPer > 1
        ? createOpaqueTuftGeometry(l.bladesPer, l.under ? 0.21 : 0.30, 400 + i * 97)
        : createBladeRibbonGeometry(i === 0 ? 7 : 3);
      geo.setIndirect(argsAttr, i * 5 * 4);
      geometries.push(geo);

      const mat = makeLayerMaterial(
        `meadow: gpu layer${i}`,
        noiseTex, fiberTex, trail, u,
        { isTuft: l.bladesPer > 1, isUndergrowth: l.under, isFar: l.far },
        () => {
          const p = out0R[i].element(instanceIndex);
          const s = out1R[i].element(instanceIndex);
          return { rootPos: p.xyz, height: p.w, width: s.x, yaw: s.y, lean: s.z, tint: s.w };
        },
      );
      materials.push(mat);

      const mesh = new THREE.InstancedMesh(geo, mat, 1);
      mesh.name = `meadow: indirect layer${i}`;
      mesh.frustumCulled = false;
      grassGroup.add(mesh);
    }

    const vp = new THREE.Matrix4();
    const update = (
      r: THREE.WebGPURenderer, camera: THREE.PerspectiveCamera,
      time: number, sunDir: THREE.Vector3, sunColor: THREE.Color, skyColor: THREE.Color,
      carX: number, carZ: number, carYaw: number,
    ): void => {
      u.uLastTime.value = u.uTime.value;
      u.uTime.value = time;
      u.uSunDir.value.copy(sunDir).normalize();
      u.uSunColor.value.copy(sunColor);
      u.uSkyColor.value.copy(skyColor);
      u.uCarPose.value.set(carX, carZ, Math.sin(carYaw), Math.cos(carYaw));
      u.uPixelAngle.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5))) / Math.max(1, r.domElement.height);
      camera.updateMatrixWorld();
      uCamPos.value.copy(camera.position);
      vp.copy(camera.matrixWorldInverse).premultiply(camera.projectionMatrix);
      uViewProj.value.copy(vp);
      if (grassGroup.visible) r.compute(computeNodes);
    };

    const readCounts = async (r: THREE.WebGPURenderer): Promise<MeadowFieldStats> => {
      try {
        const res = await r.getArrayBufferAsync(argsAttr);
        const u32 = new Uint32Array(res);
        stats.lod0Drawn = Math.min(layers[0].cap, u32[1] || 0);
        stats.lod1Drawn = Math.min(layers[1].cap, u32[6] || 0);
        stats.lod2Tufts = Math.min(layers[2].cap, u32[11] || 0);
        stats.underTufts = Math.min(layers[3].cap, u32[16] || 0);
        stats.totalBlades = stats.lod0Drawn + stats.lod1Drawn + stats.lod2Tufts * layers[2].bladesPer + stats.underTufts * layers[3].bladesPer;
      } catch {
        // Ignore readback races cleanly.
      }
      return { ...stats };
    };

    return {
      ground, grassGroup, isCompute: true,
      uniforms: { wind: u.uWind, density: uDensity },
      update, readCounts,
      setVisible: (on: boolean) => { grassGroup.visible = on; },
      setCoverageMode: (on: boolean) => { u.uCoverage.value = on ? 1 : 0; },
      dispose: () => {
        noiseTex.dispose(); fiberTex.dispose();
        gGeo.dispose(); gMat.dispose();
        geometries.forEach((g) => g.dispose());
        materials.forEach((m) => m.dispose());
      },
    };
  }

  // ---- WebGL 2 fallback: CPU-culled instanced layers (4 draws total, smooth 40–80 m fade — NO hard 58 m line!).
  const hashCpu = (x: number, z: number): number => {
    const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const glLayers = phone
    ? [
        { segs: 7, bladesPer: 1, rMin: 0, rMax: 4.0, fadeIn: 0, warp: 0.1, spacing: 0.12, wScale: 1.0, max: 2500, under: false, far: false },
        { segs: 3, bladesPer: 1, rMin: 3.0, rMax: 9.0, fadeIn: 1.2, warp: 0.1, spacing: 0.25, wScale: 1.6, max: 2500, under: false, far: false },
        { segs: 1, bladesPer: 4, rMin: 7.0, rMax: 32.0, fadeIn: 2.0, warp: 1.0, spacing: 0.80, wScale: 3.2, max: 2500, under: false, far: true },
        { segs: 1, bladesPer: 4, rMin: 0, rMax: 12.0, fadeIn: 0, warp: 0.25, spacing: 0.28, wScale: 2.2, max: 2500, under: true, far: false },
      ]
    : [
        { segs: 7, bladesPer: 1, rMin: 0, rMax: 4.2, fadeIn: 0, warp: 0.1, spacing: 0.082, wScale: 1.0, max: 8000, under: false, far: false },
        { segs: 3, bladesPer: 1, rMin: 3.2, rMax: 15.5, fadeIn: 1.2, warp: 0.1, spacing: 0.165, wScale: 1.9, max: 16000, under: false, far: false },
        { segs: 1, bladesPer: 5, rMin: 11.0, rMax: 92.0, fadeIn: 4.0, warp: 1.0, spacing: 0.68, wScale: 4.6, max: 22000, under: false, far: true },
        { segs: 1, bladesPer: 5, rMin: 0, rMax: 26.0, fadeIn: 0, warp: 0.25, spacing: 0.24, wScale: 3.2, max: 14000, under: true, far: false },
      ];

  /** The outer part of a layer of single blades over which they thin out. */
  const GL_FADE = 0.28;
  /** How far the camera may move before the lists are made anew, m. They reach that much farther. */
  const GL_STEP = 0.5;

  const glMeshes: { pose: Float32Array; style: Float32Array; pAttr: THREE.InstancedBufferAttribute; sAttr: THREE.InstancedBufferAttribute; geo: THREE.InstancedBufferGeometry; cfg: typeof glLayers[number] }[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  for (let i = 0; i < glLayers.length; i++) {
    const cfg = glLayers[i];
    const geo = cfg.bladesPer > 1
      ? createOpaqueTuftGeometry(cfg.bladesPer, cfg.under ? 0.17 : 0.28, 900 + i * 71)
      : createBladeRibbonGeometry(cfg.segs);
    const pose = new Float32Array(cfg.max * 4);
    const style = new Float32Array(cfg.max * 4);
    const pAttr = new THREE.InstancedBufferAttribute(pose, 4);
    const sAttr = new THREE.InstancedBufferAttribute(style, 4);
    pAttr.setUsage(THREE.DynamicDrawUsage);
    sAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPose', pAttr);
    geo.setAttribute('aStyle', sAttr);
    geo.instanceCount = 0;
    geometries.push(geo);

    const ap: N = attribute('aPose', 'vec4');
    const as: N = attribute('aStyle', 'vec4');
    const mat = makeLayerMaterial(
      `meadow: gl layer${i}`,
      noiseTex, fiberTex, trail, u,
      { isTuft: cfg.bladesPer > 1, isUndergrowth: cfg.under, isFar: cfg.far },
      () => {
        // The lists are made anew only now and then, so how far a blade has grown is worked out here, in every picture.
        const d = length(ap.xz.sub(cameraPosition.xz)).toVar();
        const wave = sin(ap.x.mul(0.08).add(ap.z.mul(0.05))).mul(4.5).add(cos(ap.x.mul(0.03).sub(ap.z.mul(0.07))).mul(3.0)).toVar();
        const fadeIn = cfg.fadeIn > 0 ? smoothstep(cfg.rMin, cfg.rMin + cfg.fadeIn, d.add(wave.mul(0.1))) : float(1.0);
        const fadeOut = cfg.bladesPer > 1 ? float(1.0) : float(1.0).sub(smoothstep(cfg.rMax * (1 - GL_FADE), cfg.rMax, d.add(wave.mul(cfg.warp))));
        const grown = clamp(fadeIn.mul(fadeOut).mul(1 + GROW).sub(as.w.div(max(uDensity, 0.01))).div(GROW), 0.0, 1.0);
        return { rootPos: ap.xyz, height: ap.w.mul(grown), width: as.x, yaw: as.y, lean: as.z, tint: as.w };
      },
    );
    materials.push(mat);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `meadow: gl layer${i}`;
    mesh.frustumCulled = false;
    grassGroup.add(mesh);
    glMeshes.push({ pose, style, pAttr, sAttr, geo, cfg });
  }

  const lastCam = new THREE.Vector3(1e9, 0, 1e9);
  const lastFwd = new THREE.Vector3();
  let lastDensity = -1;
  const fwd = new THREE.Vector3();
  const smooth01 = (a: number, b: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

  const update = (
    r: THREE.WebGPURenderer, camera: THREE.PerspectiveCamera,
    time: number, sunDir: THREE.Vector3, sunColor: THREE.Color, skyColor: THREE.Color,
    carX: number, carZ: number, carYaw: number,
  ): void => {
    u.uLastTime.value = u.uTime.value;
    u.uTime.value = time;
    u.uSunDir.value.copy(sunDir).normalize();
    u.uSunColor.value.copy(sunColor);
    u.uSkyColor.value.copy(skyColor);
    u.uCarPose.value.set(carX, carZ, Math.sin(carYaw), Math.cos(carYaw));
    u.uPixelAngle.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5))) / Math.max(1, r.domElement.height);

    camera.getWorldDirection(fwd);
    if (camera.position.distanceToSquared(lastCam) > GL_STEP * GL_STEP || fwd.dot(lastFwd) < 0.995 || uDensity.value !== lastDensity) {
      lastDensity = uDensity.value;
      lastCam.copy(camera.position);
      lastFwd.copy(fwd);
      const fl = Math.hypot(fwd.x, fwd.z) || 1;
      const ux = fwd.x / fl, uz = fwd.z / fl;
      for (let li = 0; li < glMeshes.length; li++) {
        const m = glMeshes[li];
        const { spacing, rMin, rMax, fadeIn, warp: warpBy, wScale, max, under, far } = m.cfg, tuft = under || far;
        const cX = Math.floor(camera.position.x / spacing);
        const cZ = Math.floor(camera.position.z / spacing);
        const reach = tuft ? rMax : rMax + 7.5 * warpBy + GL_STEP;
        const radCells = Math.ceil(reach / spacing);
        let cnt = 0;
        for (let dz = -radCells; dz <= radCells && cnt < max; dz++) {
          for (let dx = -radCells; dx <= radCells && cnt < max; dx++) {
            const cx = cX + dx, cz = cZ + dz;
            // Most places are too far or beside the picture: told by the middle of the place, before the dear hashes.
            const mx = (cx + 0.5) * spacing - camera.position.x, mz = (cz + 0.5) * spacing - camera.position.z;
            const md = Math.sqrt(mx * mx + mz * mz);
            if (md > reach + spacing || (md > 2.2 + spacing && mx * ux + mz * uz < 0.44 * md - 1.1 * spacing)) continue;
            const h1 = hashCpu(cx + li * 13.7, cz), h2 = hashCpu(cx + 31.7, cz + 83.1);
            const wx = (cx + 0.06 + h1 * 0.88) * spacing;
            const wz = (cz + 0.06 + h2 * 0.88) * spacing;
            const rx = wx - camera.position.x, rz = wz - camera.position.z;
            const d = Math.sqrt(rx * rx + rz * rz);
            if (d > reach) continue;
            if (d > 2.2 && (rx * ux + rz * uz) / d < 0.44) continue;
            // Smooth 40->80 m domain-warped density fade & height shrink on WebGL 2 too (NO hard edge at 58 m!).
            const wave = Math.sin(wx * 0.08 + wz * 0.05) * 4.5 + Math.cos(wx * 0.03 - wz * 0.07) * 3.0;
            const dW = d + wave * warpBy;
            const h3 = hashCpu(cx - 17.3, cz + 47.9), h4 = hashCpu(cx + 63.4, cz - 29.2);
            const fadeOutSpan = far ? 50.0 : under ? 8.0 : rMax * GL_FADE;
            // Everything that can grow into view before the lists are made anew. The shader has the exact height.
            const near = fadeIn > 0 ? smooth01(rMin, rMin + fadeIn, d + wave * 0.1 + GL_STEP) : 1;
            const out = 1 - smooth01(rMax - fadeOutSpan, rMax, tuft ? dW : dW - GL_STEP);
            if (h3 / Math.max(uDensity.value, 0.01) >= (tuft ? Math.min(1, near * (1 + GROW)) * out : near * out * (1 + GROW))) continue;
            const shrink = far ? (1 - smooth01(40, rMax, dW)) : under ? (1 - smooth01(rMax - 8, rMax, dW)) : 1;
            const h = (under ? (0.075 + h1 * 0.05) : (0.25 + h1 * 0.25)) * (far ? 0.03 + 0.97 * shrink : under ? 0.22 + 0.78 * shrink : 1);
            const w = (under ? 0.020 : 0.0055 + h4 * 0.0065) * (far ? 2.6 + (wScale * 1.4 - 2.6) * smooth01(rMin, rMax, d) : wScale);
            m.pose[cnt * 4] = wx;
            m.pose[cnt * 4 + 1] = meadowHeight(wx, wz);
            m.pose[cnt * 4 + 2] = wz;
            m.pose[cnt * 4 + 3] = h;
            m.style[cnt * 4] = w;
            m.style[cnt * 4 + 1] = h2 * Math.PI * 2;
            m.style[cnt * 4 + 2] = under ? 0.45 : 0.16 + h4 * 0.46;
            m.style[cnt * 4 + 3] = h3;
            cnt++;
          }
        }
        m.geo.instanceCount = cnt;
        m.pAttr.needsUpdate = true;
        m.sAttr.needsUpdate = true;
        if (li === 0) stats.lod0Drawn = cnt;
        else if (li === 1) stats.lod1Drawn = cnt;
        else if (li === 2) stats.lod2Tufts = cnt;
        else stats.underTufts = cnt;
      }
      stats.totalBlades = stats.lod0Drawn + stats.lod1Drawn + stats.lod2Tufts * glLayers[2].bladesPer + stats.underTufts * glLayers[3].bladesPer;
      stats.candidates = stats.totalBlades;
    }
  };

  return {
    ground, grassGroup, isCompute: false,
    uniforms: { wind: u.uWind, density: uDensity },
    update,
    readCounts: async () => ({ ...stats }),
    setVisible: (on: boolean) => { grassGroup.visible = on; },
    setCoverageMode: (on: boolean) => { u.uCoverage.value = on ? 1 : 0; },
    dispose: () => {
      noiseTex.dispose(); fiberTex.dispose();
      gGeo.dispose(); gMat.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
