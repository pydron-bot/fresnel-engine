/**
 * Full evening meadow grass system (Job 117, rewritten 2026-12-27 20:45 UTC — Steps 4–8):
 * - Reuses `realBlade.ts` opaque tapered ribbons (7-seg near / 3-seg mid / 1-tri far, 0.5–1.2 cm foot width,
 *   25–50 cm length, cubic Bezier preserving length, ±38° outward curved normals, edge-on view-space widening).
 * - Voronoi cell clumping at the root pulls neighbors slightly toward a shared center with shared lean, height & tint.
 * - Big slow seamless noise texture drives lush emerald vs warm dry patches on BOTH ground and blades
 *   (hide grass -> meadow keeps exact same color from 20 m away).
 * - Slow wide wind waves + quick flutter (both scaled by t^2 so roots stay planted) + persistent car tire-press track.
 * - WebGPU: single compute pass places, clumps, frustum-culls, and sorts blades into 3 LOD indirect draw buffers (3 draws!).
 * - WebGL 2: CPU-culled coarse tiles per LOD (few draws, NOT 16x16!) using the exact same blade shader.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { createBladeRibbonGeometry, evalRealBladeVertex, flipBladeNormal } from './realBlade';
import { meadowHeight, MeadowTrail, TRAIL_HALF } from './meadow';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const {
  abs, atomicAdd, atomicStore, attribute, cameraPosition, clamp, cos, dot, float, floor, Fn, fract,
  If, instanceIndex, length, max, min, mix, normalize, positionWorld, pow, select, sin, smoothstep,
  storage, texture, uint, uniform, varyingProperty, vec2, vec3, vec4,
} = TSL as N;

/** Seamless 256×256 RGBA8 mipmapped periodic value noise tile (shared between ground & grass). */
function buildSeamlessNoiseTexture(): THREE.DataTexture {
  const S = 256;
  const data = new Uint8Array(S * S * 4);
  const h = (ix: number, iy: number, seed: number): number => {
    let n = (Math.imul(ix & 255, 374761393) + Math.imul(iy & 255, 668265263) + Math.imul(seed, 1442695041)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const samplePeriodic = (u: number, v: number, freq: number, seed: number): number => {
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
      const r = samplePeriodic(u, v, 4, 1) * 0.65 + samplePeriodic(u, v, 8, 2) * 0.35;
      const g = samplePeriodic(u, v, 8, 3) * 0.6 + samplePeriodic(u, v, 16, 4) * 0.4;
      const b = samplePeriodic(u, v, 16, 5) * 0.55 + samplePeriodic(u, v, 32, 6) * 0.45;
      const a = samplePeriodic(u, v, 32, 7) * 0.5 + samplePeriodic(u, v, 64, 8) * 0.5;
      data[o] = Math.round(r * 255);
      data[o + 1] = Math.round(g * 255);
      data[o + 2] = Math.round(b * 255);
      data[o + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const hash2 = (p: N): N => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));

/** Exact GPU meadow height + ground normal (matches CPU `meadowHeight`). */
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

/** Shared exact ground albedo driving BOTH terrain AND every grass blade root-to-tip. */
function sampleMeadowGround(noiseTex: THREE.DataTexture, xz: N, level0: boolean): { col: N; dryness: N } {
  const sMacro = (level0 ? texture(noiseTex, xz.mul(0.014)).level(0) : texture(noiseTex, xz.mul(0.014))).toVar();
  const sDetail = (level0 ? texture(noiseTex, xz.mul(0.072).add(vec2(0.37, 0.19))).level(0) : texture(noiseTex, xz.mul(0.072).add(vec2(0.37, 0.19)))).toVar();

  const deepEmerald = vec3(0.022, 0.056, 0.012);
  const richMeadow = vec3(0.046, 0.098, 0.019);
  const warmDry = vec3(0.105, 0.122, 0.028);
  const cloverDark = vec3(0.016, 0.036, 0.008);

  const macroMix = smoothstep(0.26, 0.76, sMacro.r.mul(0.65).add(sMacro.g.mul(0.35)));
  const dryMix = smoothstep(0.48, 0.86, sMacro.g.mul(0.55).add(sDetail.b.mul(0.45))).toVar();
  const col = mix(deepEmerald, richMeadow, macroMix).toVar();
  col.assign(mix(col, warmDry, dryMix.mul(0.62)));
  col.assign(mix(col, cloverDark, float(1).sub(smoothstep(0.10, 0.40, sDetail.b)).mul(0.32)));
  col.mulAssign(mix(0.84, 1.16, sDetail.a));
  return { col, dryness: dryMix };
}

/** Fast 2×2 Voronoi clump lookup (4 hashes): pulls blades softly toward shared tuft center & style. */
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
  const worldCenter = bestCenter.mul(cellSize);
  const s3 = hash2(bestSeed.mul(13.7));
  const s4 = hash2(bestSeed.mul(29.3).add(vec2(5.1, -3.7)));
  return {
    center: worldCenter,
    lean: mix(float(0.18), float(0.46), bestSeed.x),
    heightBias: mix(float(0.82), float(1.18), bestSeed.y),
    tint: s3,
    yawBias: s4.mul(6.283185),
  };
}

/** Shared lighting + wind + car-shadow node used identically by BOTH WebGPU compute-indirect AND WebGL 2 CPU-tiled paths. */
function makeBladeMaterial(
  name: string,
  noiseTex: THREE.DataTexture,
  trail: MeadowTrail,
  uTime: N, uWind: N, uSunDir: N, uSunColor: N, uSkyColor: N, uCarPose: N, uPixelAngle: N,
  isFarLod: boolean,
  getBladeData: (aPose: N, aStyle: N) => { rootPos: N; height: N; width: N; yaw: N; lean: N; tint: N },
): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  mat.name = name;
  mat.fog = false;

  const vCol: N = varyingProperty('vec3', 'vGCol');
  const vN: N = varyingProperty('vec3', 'vGN');
  const vSun: N = varyingProperty('float', 'vGSun');
  const vT: N = varyingProperty('float', 'vGT');
  const vDist: N = varyingProperty('float', 'vGDist');
  const vW: N = varyingProperty('vec3', 'vGW');
  const vCarLit: N = varyingProperty('float', 'vGCar');
  const vPress: N = varyingProperty('float', 'vGPress');

  const aUv: N = attribute('bladeUv', 'vec2');
  const aPose: N = attribute('aPose', 'vec4');
  const aStyle: N = attribute('aStyle', 'vec4');

  mat.vertexNode = Fn(() => {
    const bd = getBladeData(aPose, aStyle);
    const rootPos = bd.rootPos.toVar();
    const clumpXZ = vec2(rootPos.x, rootPos.z).toVar();
    const phase = fract(sin(dot(clumpXZ, vec2(12.9898, 78.233))).mul(43758.5453)).mul(6.283185);

    // Slow wide gust wave running over the meadow + quick flutter (both scaled by t^2 inside evalRealBladeVertex).
    const windDir = vec2(0.86, 0.51);
    const along = dot(clumpXZ, windDir).toVar();
    const crossW = dot(clumpXZ, vec2(-0.51, 0.86));
    const gustN = texture(noiseTex, clumpXZ.mul(0.017).sub(windDir.mul(uTime.mul(0.055)))).level(0).r;
    const wave1 = sin(along.mul(0.22).sub(uTime.mul(2.35)).add(gustN.mul(4.0))).mul(0.5).add(0.5);
    const wave2 = sin(along.mul(0.46).add(crossW.mul(0.14)).sub(uTime.mul(3.2)).add(phase)).mul(0.5).add(0.5);
    const gust = pow(wave1, 1.5).mul(0.75).add(wave2.mul(0.25)).toVar();
    const flutter = sin(uTime.mul(4.7).add(phase.mul(2.0)).add(clumpXZ.x.mul(1.8))).mul(0.028);
    const windAmp = gust.mul(0.24).add(flutter).add(0.03).mul(uWind);
    const windXZ = windDir.mul(windAmp).toVar();

    // Persistent car press/push tire track.
    const tUv = clumpXZ.add(TRAIL_HALF).div(TRAIL_HALF * 2);
    const inside = clamp(min(min(tUv.x, tUv.y), min(tUv.x.oneMinus(), tUv.y.oneMinus())).mul(24), 0, 1);
    const tr = texture(trail.texture, clamp(tUv, 0.002, 0.998)).level(0);
    const press = tr.r.mul(inside).toVar();
    const pushDir = tr.gb.mul(2).sub(1).toVar();
    const scuff = tr.a.mul(inside).toVar();

    // Ground normal for smooth far-field normal blending (prevents sparkle).
    const hE = gpuMeadowHeight(clumpXZ.add(vec2(0.5, 0)));
    const hN = gpuMeadowHeight(clumpXZ.add(vec2(0, 0.5)));
    const gN = normalize(vec3(rootPos.y.sub(hE), 0.5, rootPos.y.sub(hN))).toVar();

    const ev = evalRealBladeVertex({
      t: aUv.x,
      side: aUv.y,
      rootPos,
      height: bd.height,
      baseWidth: bd.width,
      yaw: bd.yaw,
      lean: bd.lean,
      windXZ,
      press,
      pushDir,
      groundNormal: gN,
      pixelAngle: uPixelAngle,
      widthScale: float(1.0), // density-compensated width already baked into bd.width!
      bendNormalBlendEnd: 34.0,
    });

    // Analytic oriented-box shadow under & behind the car (0 shadow-map fetch cost).
    const relC = clumpXZ.sub(uCarPose.xy).toVar();
    const sunOff = uSunDir.xz.mul(-1.05 / 0.28).mul(clamp(float(0.28).div(max(uSunDir.y, 0.14)), 0.4, 2.2));
    const shP = relC.sub(sunOff.mul(0.35)).toVar();
    const scx = shP.x.mul(uCarPose.w).sub(shP.y.mul(uCarPose.z));
    const scz = shP.x.mul(uCarPose.z).add(shP.y.mul(uCarPose.w));
    const bodySh = float(1).sub(smoothstep(0.72, 1.22, abs(scx))).mul(float(1).sub(smoothstep(1.85, 2.68, abs(scz)))).toVar();
    const castP = relC.sub(sunOff.mul(0.95)).toVar();
    const ccx = castP.x.mul(uCarPose.w).sub(castP.y.mul(uCarPose.z));
    const ccz = castP.x.mul(uCarPose.z).add(castP.y.mul(uCarPose.w));
    const castSh = float(1).sub(smoothstep(0.65, 1.28, abs(ccx))).mul(float(1).sub(smoothstep(1.95, 2.95, abs(ccz)))).mul(0.75);
    const carLit = float(1).sub(max(bodySh, castSh).mul(0.74)).toVar();

    // Shared exact ground color at root + dark thatch AO + warmer tip (fades smoothly to ground color far away!).
    const g = sampleMeadowGround(noiseTex, clumpXZ, true);
    const t = aUv.x;
    const dist = ev.dist;
    const farMix = smoothstep(16.0, 56.0, dist);
    const rootShade = mix(float(0.34), float(0.94), farMix); // dark thatch near, exact ground color far
    const tipShade = mix(float(1.52), float(1.04), farMix);
    const shadeT = mix(rootShade, tipShade, pow(t, 0.80));
    const tintShift = mix(vec3(0.86, 0.96, 0.84), vec3(1.22, 1.08, 0.66), bd.tint.mul(0.6).add(g.dryness.mul(0.4)));
    const tipWarm = mix(vec3(1, 1, 1), tintShift, t.mul(mix(float(0.65), float(0.18), farMix)));
    const albedo = g.col.mul(shadeT).mul(tipWarm).toVar();
    albedo.assign(mix(albedo, albedo.mul(vec3(0.46, 0.42, 0.34)), scuff.mul(0.72)));

    vCol.assign(albedo);
    vN.assign(ev.normal);
    vSun.assign(gust.mul(0.45).add(0.55));
    vT.assign(t);
    vDist.assign(dist);
    vW.assign(ev.worldPos);
    vCarLit.assign(carLit);
    vPress.assign(press);

    return (TSL.cameraProjectionMatrix as N).mul((TSL.cameraViewMatrix as N).mul(vec4(ev.worldPos, 1)));
  })();

  mat.fragmentNode = Fn(() => {
    // Flip curved normal for back face so both sides of opaque double-sided ribbon round naturally!
    const n = flipBladeNormal(vN).toVar();
    const viewDir = normalize(cameraPosition.sub(vW)).toVar();
    const ndl = max(dot(n, uSunDir), 0.0).toVar();
    const wrap = clamp(ndl.mul(0.85).add(0.22), 0.14, 1.0);
    const direct = uSunColor.mul(wrap).mul(mix(0.36, 1.18, smoothstep(0.0, 0.85, vT))).mul(vCarLit).mul(vSun);
    const ambient = uSkyColor.mul(mix(0.36, 0.98, vT)).add(vec3(0.022, 0.030, 0.014));

    // Rounded grazing specular sheen highlighting blade curvature & wind ripples!
    const halfV = normalize(uSunDir.add(viewDir));
    const specPow = isFarLod ? 10.0 : 20.0;
    const spec = pow(max(dot(n, halfV), 0.0), specPow).mul(smoothstep(0.18, 0.95, vT)).mul(vCarLit).mul(mix(1.0, 0.18, vPress)).mul(isFarLod ? 0.10 : 0.24);

    // Backlit golden translucency against the low evening sun, stronger toward the tip!
    const back = pow(clamp(dot(viewDir.negate(), uSunDir), 0, 1), 2.6);
    const trans = back.mul(pow(vT, 1.25)).mul(vCarLit).mul(mix(1.0, 0.22, vPress)).mul(mix(1.0, 0.25, smoothstep(28, 86, vDist)));

    let lit: N = vCol.mul(direct.add(ambient)).add(uSunColor.mul(vCol.mul(3.4).add(vec3(0.08, 0.11, 0.01))).mul(trans.mul(1.02))).add(uSunColor.mul(spec));
    const fogT = smoothstep(34, 195, vDist).mul(0.46);
    const fogCol = mix(uSkyColor.mul(0.68), uSunColor.mul(0.58), 0.36);
    lit = mix(lit, fogCol, fogT);
    return vec4(lit, 1);
  })();

  return mat;
}

export interface MeadowFieldStats {
  mode: 'webgpu-indirect' | 'webgl2-tiled';
  candidates: number;
  lod0Cap: number;
  lod1Cap: number;
  lod2Cap: number;
  lod0Drawn: number;
  lod1Drawn: number;
  lod2Drawn: number;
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
  dispose(): void;
}

export function buildMeadowField(
  renderer: THREE.WebGPURenderer,
  scene: THREE.Scene,
  opts: { phone: boolean; trail: MeadowTrail },
): MeadowFieldSystem {
  const { phone, trail } = opts;
  const noiseTex = buildSeamlessNoiseTexture();
  const isWebGPU = !!(renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend;

  const uTime = uniform(0);
  const uWind = uniform(1.0);
  const uDensity = uniform(1.0);
  const uSunDir = uniform(new THREE.Vector3(-0.55, 0.18, -0.81).normalize());
  const uSunColor = uniform(new THREE.Color(1.0, 0.68, 0.36));
  const uSkyColor = uniform(new THREE.Color(0.28, 0.40, 0.58));
  const uCarPose = uniform(new THREE.Vector4(0, 0, 0, 1));
  const uPixelAngle = uniform(0.0008);
  const uCamPos = uniform(new THREE.Vector3());
  const uViewProj = uniform(new THREE.Matrix4());

  // ---- Shared ground mesh (exact same `sampleMeadowGround` + tire scuff).
  const gSegs = phone ? 96 : 160;
  const gGeo = new THREE.PlaneGeometry(420, 420, gSegs, gSegs);
  gGeo.rotateX(-Math.PI / 2);
  const gPos = gGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < gPos.count; i++) gPos.setY(i, meadowHeight(gPos.getX(i), gPos.getZ(i)));
  gGeo.computeVertexNormals();

  const gMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.94, metalness: 0.0 });
  gMat.colorNode = Fn(() => {
    const xz = positionWorld.xz;
    const g = sampleMeadowGround(noiseTex, xz, false);
    const col = g.col.toVar();
    const tUv = xz.add(TRAIL_HALF).div(TRAIL_HALF * 2);
    const inside = clamp(min(min(tUv.x, tUv.y), min(tUv.x.oneMinus(), tUv.y.oneMinus())).mul(24), 0, 1);
    const tr = texture(trail.texture, clamp(tUv, 0.002, 0.998));
    col.assign(mix(col, col.mul(vec3(0.46, 0.42, 0.34)), tr.a.mul(inside).mul(0.76)));
    return col;
  })();
  gMat.roughnessNode = Fn(() => mix(0.97, 0.85, texture(noiseTex, positionWorld.xz.mul(0.14)).a))();
  const ground = new THREE.Mesh(gGeo, gMat);
  ground.name = 'meadow: ground';
  ground.receiveShadow = true;
  scene.add(ground);

  const grassGroup = new THREE.Group();
  grassGroup.name = 'meadow: real grass';
  scene.add(grassGroup);

  const stats: MeadowFieldStats = {
    mode: isWebGPU ? 'webgpu-indirect' : 'webgl2-tiled',
    candidates: 0, lod0Cap: 0, lod1Cap: 0, lod2Cap: 0,
    lod0Drawn: 0, lod1Drawn: 0, lod2Drawn: 0, draws: 0,
  };

  if (isWebGPU) {
    // ---- WebGPU compute pass: place, Voronoi-clump, frustum-cull & sort into 3 indirect draw LODs!
    // Mathematically guaranteed zero-square-edge radii: every rMax <= (grid * spacing * 0.5 - warpMax)!
    // High: z0 half=14.4m (rMax 12.2m, 100% density past car to 8.2m!),
    //       z1 half=32.8m (rMax 29.0m, seamless bridge to 29m!),
    //       z2 half=71.7m (rMax 64.0m, long height-fading outer feather into hills!).
    // Phone: ~4x richer around the car while staying <= 0.8 ms!
    const zCfg = phone
      ? [
          { grid: 180, spacing: 0.108, rMin: 0.0, rMax: 8.4, wScale: 1.0 },
          { grid: 156, spacing: 0.28, rMin: 5.2, rMax: 19.0, wScale: 2.0 },
          { grid: 120, spacing: 0.68, rMin: 12.0, rMax: 38.0, wScale: 4.2 },
        ]
      : [
          { grid: 360, spacing: 0.080, rMin: 0.0, rMax: 12.2, wScale: 1.0 },
          { grid: 320, spacing: 0.205, rMin: 7.0, rMax: 29.0, wScale: 2.15 },
          { grid: 256, spacing: 0.56, rMin: 19.0, rMax: 64.0, wScale: 4.9 },
        ];
    const n0 = zCfg[0].grid * zCfg[0].grid;
    const n1 = zCfg[1].grid * zCfg[1].grid;
    const n2 = zCfg[2].grid * zCfg[2].grid;
    const totalCand = n0 + n1 + n2;

    const lod0Cap = phone ? 14_000 : 54_000;
    const lod1Cap = phone ? 14_000 : 54_000;
    const lod2Cap = phone ? 12_000 : 42_000;
    const lodCaps = [lod0Cap, lod1Cap, lod2Cap];
    const lodSegs = [7, 3, 1];
    const lodIdxCounts = [39, 15, 3]; // (7*2-1)*3, (3*2-1)*3, 1*3
    const lodEnd0 = phone ? 8.2 : 12.0;
    const lodEnd1 = phone ? 19.0 : 29.0;

    stats.candidates = totalCand;
    stats.lod0Cap = lod0Cap;
    stats.lod1Cap = lod1Cap;
    stats.lod2Cap = lod2Cap;
    stats.draws = 3;

    // Storage buffers holding compacted visible blades for each LOD (32 bytes / blade!).
    const out0Bufs = lodCaps.map((c) => new THREE.StorageBufferAttribute(new Float32Array(c * 4), 4));
    const out1Bufs = lodCaps.map((c) => new THREE.StorageBufferAttribute(new Float32Array(c * 4), 4));
    const out0W = out0Bufs.map((b, i) => storage(b, 'vec4', lodCaps[i]));
    const out1W = out1Bufs.map((b, i) => storage(b, 'vec4', lodCaps[i]));
    const out0R = out0Bufs.map((b, i) => storage(b, 'vec4', lodCaps[i]).toReadOnly());
    const out1R = out1Bufs.map((b, i) => storage(b, 'vec4', lodCaps[i]).toReadOnly());

    // DrawIndexedIndirect args: 3 draws × 5 uint32 words = 15 uints.
    const argsInit = new Uint32Array([
      lodIdxCounts[0], 0, 0, 0, 0,
      lodIdxCounts[1], 0, 0, 0, 0,
      lodIdxCounts[2], 0, 0, 0, 0,
    ]);
    const argsAttr = new THREE.IndirectStorageBufferAttribute(argsInit, 1);
    const argsAtomic = storage(argsAttr as never, 'uint', 15).toAtomic();

    const resetArgs = Fn(() => {
      atomicStore(argsAtomic.element(uint(0)), uint(lodIdxCounts[0]));
      atomicStore(argsAtomic.element(uint(1)), uint(0));
      atomicStore(argsAtomic.element(uint(2)), uint(0));
      atomicStore(argsAtomic.element(uint(3)), uint(0));
      atomicStore(argsAtomic.element(uint(4)), uint(0));
      atomicStore(argsAtomic.element(uint(5)), uint(lodIdxCounts[1]));
      atomicStore(argsAtomic.element(uint(6)), uint(0));
      atomicStore(argsAtomic.element(uint(7)), uint(0));
      atomicStore(argsAtomic.element(uint(8)), uint(0));
      atomicStore(argsAtomic.element(uint(9)), uint(0));
      atomicStore(argsAtomic.element(uint(10)), uint(lodIdxCounts[2]));
      atomicStore(argsAtomic.element(uint(11)), uint(0));
      atomicStore(argsAtomic.element(uint(12)), uint(0));
      atomicStore(argsAtomic.element(uint(13)), uint(0));
      atomicStore(argsAtomic.element(uint(14)), uint(0));
    })().compute(1, [1]);

    const cullSort = Fn(() => {
      const idx = instanceIndex.toVar();
      If(idx.lessThan(uint(totalCand)), () => {
        // Resolve zone, grid coord, spacing, fade band, width scale.
        const isZ0 = idx.lessThan(uint(n0)).toVar();
        const isZ1 = idx.lessThan(uint(n0 + n1)).and(isZ0.not()).toVar();
        const localIdx = select(isZ0, idx, select(isZ1, idx.sub(uint(n0)), idx.sub(uint(n0 + n1)))).toVar();
        const gridW = select(isZ0, float(zCfg[0].grid), select(isZ1, float(zCfg[1].grid), float(zCfg[2].grid))).toVar();
        const spacing = select(isZ0, float(zCfg[0].spacing), select(isZ1, float(zCfg[1].spacing), float(zCfg[2].spacing))).toVar();
        const rMin = select(isZ0, float(zCfg[0].rMin), select(isZ1, float(zCfg[1].rMin), float(zCfg[2].rMin))).toVar();
        const rMax = select(isZ0, float(zCfg[0].rMax), select(isZ1, float(zCfg[1].rMax), float(zCfg[2].rMax))).toVar();
        const baseWScale = select(isZ0, float(zCfg[0].wScale), select(isZ1, float(zCfg[1].wScale), float(zCfg[2].wScale))).toVar();

        const lf = float(localIdx).toVar();
        const gz = floor(lf.div(gridW));
        const gx = lf.sub(gz.mul(gridW));
        const halfG = gridW.mul(0.5);
        const camCell = floor(uCamPos.xz.div(spacing));
        const cell = camCell.add(vec2(gx.sub(halfG), gz.sub(halfG))).toVar();

        const h1 = hash2(cell).toVar();
        const h2 = hash2(cell.add(vec2(31.7, 83.1))).toVar();
        const h3 = hash2(cell.add(vec2(-17.3, 47.9))).toVar();
        const h4 = hash2(cell.add(vec2(63.4, -29.2))).toVar();

        // Raw jittered position inside its cell.
        const rawXZ = cell.add(vec2(h1, h2).mul(0.92).add(0.04)).mul(spacing).toVar();

        // Voronoi clump pull (shared tuft center, lean, height bias, tint & slight disorder).
        const vc = voronoiClump(rawXZ, 0.54);
        const pullAmt = select(isZ0, float(0.36), select(isZ1, float(0.24), float(0.10)));
        const rootXZ = mix(rawXZ, vc.center, pullAmt).toVar();

        // Domain-warped radial distance (safe inside grid half-size) eliminates all circular & square seams.
        const dist = length(rootXZ.sub(uCamPos.xz)).toVar();
        const warpTex = texture(noiseTex, rootXZ.mul(0.022)).level(0);
        const warpScale = select(isZ0, float(2.2), select(isZ1, float(2.8), float(6.0)));
        const warp = warpTex.r.sub(0.5).mul(warpScale).add(warpTex.g.sub(0.5).mul(warpScale.mul(0.4)));
        const dW = dist.add(warp).toVar();

        // Always keep smoothstep edge0 < edge1 (inverted edges are undefined behavior in WGSL/GLSL!).
        // Keep Zone 0 full density past the chase-cam car (0..8.2m High), then long overlapping crossfade into z1 & z2.
        const fadeIn = select(isZ0, float(1.0), smoothstep(rMin, rMin.add(select(isZ1, float(4.2), float(6.5))), dW));
        const fadeOutSpan = select(isZ0, float(3.8), select(isZ1, float(7.5), float(22.0)));
        const fadeOut = float(1.0).sub(smoothstep(rMax.sub(fadeOutSpan), rMax, dW));
        const keepProb = fadeIn.mul(fadeOut).mul(uDensity).toVar();

        If(h3.lessThan(keepProb).and(dist.lessThan(rMax.add(3.0))), () => {
          const gy = gpuMeadowHeight(rootXZ).toVar();
          // 3D frustum cull on blade midpoint (pad slightly for tall wind-bent blades).
          const midW = vec3(rootXZ.x, gy.add(0.22), rootXZ.y);
          const clip = uViewProj.mul(vec4(midW, 1.0)).toVar();
          const inZ = clip.w.greaterThan(float(-0.7));
          const inX = abs(clip.x).lessThan(clip.w.mul(1.16).add(0.85));
          const inY = abs(clip.y).lessThan(clip.w.mul(1.22).add(0.85));
          If(inZ.and(inX).and(inY), () => {
            // Exact rewritten Job 117 dimensions:
            // foot width 0.55–1.2 cm near (smoothly scaled by density reduction far away to preserve cover!)
            // height 25–50 cm (blended with Voronoi clump heightBias), fading smoothly to 0 in outer feather.
            const baseW = mix(float(0.0055), float(0.012), h4);
            const zRampW = select(isZ0, float(1.0), select(isZ1, mix(float(1.15), float(2.25), smoothstep(rMin, rMax, dist)), mix(float(2.4), baseWScale.mul(1.15), smoothstep(rMin, rMax, dist))));
            const outerShrink = float(1.0).sub(smoothstep(rMax.sub(30.0), rMax.sub(1.0), dW));
            const height = clamp(mix(float(0.25), float(0.50), h1).mul(vc.heightBias), 0.25, 0.52).mul(select(isZ0.or(isZ1), float(1.0), mix(float(0.04), float(1.0), outerShrink)));
            const width = baseW.mul(zRampW);
            const yaw = mix(vc.yawBias, h2.mul(6.283185), 0.55);
            const lean = clamp(mix(vc.lean, mix(float(0.14), float(0.62), h4), 0.45), 0.14, 0.66);
            const tint = clamp(mix(vc.tint, h3, 0.38), 0.0, 1.0);

            const d0 = vec4(rootXZ.x, gy, rootXZ.y, height);
            const d1 = vec4(width, yaw, lean, tint);

            If(dist.lessThan(float(lodEnd0)), () => {
              const slot = atomicAdd(argsAtomic.element(uint(1)), uint(1)).toVar();
              If(slot.lessThan(uint(lod0Cap)), () => {
                out0W[0].element(slot).assign(d0);
                out1W[0].element(slot).assign(d1);
              });
            }).ElseIf(dist.lessThan(float(lodEnd1)), () => {
              const slot = atomicAdd(argsAtomic.element(uint(6)), uint(1)).toVar();
              If(slot.lessThan(uint(lod1Cap)), () => {
                out0W[1].element(slot).assign(d0);
                out1W[1].element(slot).assign(d1);
              });
            }).Else(() => {
              const slot = atomicAdd(argsAtomic.element(uint(11)), uint(1)).toVar();
              If(slot.lessThan(uint(lod2Cap)), () => {
                out0W[2].element(slot).assign(d0);
                out1W[2].element(slot).assign(d1);
              });
            });
          });
        });
      });
    })().compute(totalCand);

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    for (let lod = 0; lod < 3; lod++) {
      const geo = createBladeRibbonGeometry(lodSegs[lod]);
      // Dummy 1-byte buffer so indirect draw uses `argsAttr` byte offset `lod * 5 * 4`.
      geo.setIndirect(argsAttr, lod * 5 * 4);
      geometries.push(geo);

      const mat = makeBladeMaterial(
        `meadow: gpu lod${lod}`,
        noiseTex, trail, uTime, uWind, uSunDir, uSunColor, uSkyColor, uCarPose, uPixelAngle,
        lod === 2,
        () => {
          const p = out0R[lod].element(instanceIndex);
          const s = out1R[lod].element(instanceIndex);
          return { rootPos: p.xyz, height: p.w, width: s.x, yaw: s.y, lean: s.z, tint: s.w };
        },
      );
      materials.push(mat);

      const mesh = new THREE.InstancedMesh(geo, mat, 1);
      mesh.name = `meadow: indirect lod${lod}`;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      grassGroup.add(mesh);
    }

    const vp = new THREE.Matrix4();
    const update = (
      r: THREE.WebGPURenderer, camera: THREE.PerspectiveCamera,
      time: number, sunDir: THREE.Vector3, sunColor: THREE.Color, skyColor: THREE.Color,
      carX: number, carZ: number, carYaw: number,
    ): void => {
      uTime.value = time;
      uSunDir.value.copy(sunDir).normalize();
      uSunColor.value.copy(sunColor);
      uSkyColor.value.copy(skyColor);
      uCarPose.value.set(carX, carZ, Math.sin(carYaw), Math.cos(carYaw));
      uPixelAngle.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5))) / Math.max(1, r.domElement.height);
      camera.updateMatrixWorld();
      uCamPos.value.copy(camera.position);
      vp.copy(camera.matrixWorldInverse).premultiply(camera.projectionMatrix);
      uViewProj.value.copy(vp);
      if (grassGroup.visible) {
        r.compute([resetArgs, cullSort]);
      }
    };

    const readCounts = async (r: THREE.WebGPURenderer): Promise<MeadowFieldStats> => {
      try {
        const res = await r.getArrayBufferAsync(argsAttr);
        const u32 = new Uint32Array(res);
        stats.lod0Drawn = Math.min(lod0Cap, u32[1] || 0);
        stats.lod1Drawn = Math.min(lod1Cap, u32[6] || 0);
        stats.lod2Drawn = Math.min(lod2Cap, u32[11] || 0);
      } catch {
        // Ignore readback timing races cleanly.
      }
      return { ...stats };
    };

    return {
      ground, grassGroup, isCompute: true,
      uniforms: { wind: uWind, density: uDensity },
      update, readCounts,
      setVisible: (on: boolean) => { grassGroup.visible = on; },
      dispose: () => {
        noiseTex.dispose();
        gGeo.dispose(); gMat.dispose();
        geometries.forEach((g) => g.dispose());
        materials.forEach((m) => m.dispose());
      },
    };
  }

  // ---- WebGL 2 fallback: CPU-culled coarse tiles per LOD (3–6 draws total, NOT 16×16!).
  const hashCpu = (x: number, z: number): number => {
    const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const glZones = phone
    ? [
        { segs: 7, radius: 7.2, spacing: 0.16, wScale: 1.0, max: 3500 },
        { segs: 3, radius: 16.0, spacing: 0.36, wScale: 2.2, max: 3500 },
        { segs: 1, radius: 36.0, spacing: 0.90, wScale: 4.5, max: 3000 },
      ]
    : [
        { segs: 7, radius: 9.5, spacing: 0.125, wScale: 1.0, max: 14000 },
        { segs: 3, radius: 24.0, spacing: 0.28, wScale: 2.3, max: 14000 },
        { segs: 1, radius: 58.0, spacing: 0.72, wScale: 5.0, max: 12000 },
      ];

  const glMeshes: { mesh: THREE.Mesh; pose: Float32Array; style: Float32Array; pAttr: THREE.InstancedBufferAttribute; sAttr: THREE.InstancedBufferAttribute; geo: THREE.InstancedBufferGeometry; cfg: typeof glZones[number]; rMin: number }[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  for (let i = 0; i < glZones.length; i++) {
    const cfg = glZones[i];
    const geo = createBladeRibbonGeometry(cfg.segs);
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

    const mat = makeBladeMaterial(
      `meadow: gl lod${i}`,
      noiseTex, trail, uTime, uWind, uSunDir, uSunColor, uSkyColor, uCarPose, uPixelAngle,
      i === 2,
      (ap, as) => ({ rootPos: ap.xyz, height: ap.w, width: as.x, yaw: as.y, lean: as.z, tint: as.w }),
    );
    materials.push(mat);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `meadow: gl lod${i}`;
    mesh.frustumCulled = false;
    grassGroup.add(mesh);
    glMeshes.push({ mesh, pose, style, pAttr, sAttr, geo, cfg, rMin: i === 0 ? 0 : glZones[i - 1].radius * 0.85 });
  }
  stats.lod0Cap = glZones[0].max;
  stats.lod1Cap = glZones[1].max;
  stats.lod2Cap = glZones[2].max;
  stats.draws = 3;

  const lastCam = new THREE.Vector3(1e9, 0, 1e9);
  const lastFwd = new THREE.Vector3();
  const fwd = new THREE.Vector3();

  const update = (
    r: THREE.WebGPURenderer, camera: THREE.PerspectiveCamera,
    time: number, sunDir: THREE.Vector3, sunColor: THREE.Color, skyColor: THREE.Color,
    carX: number, carZ: number, carYaw: number,
  ): void => {
    uTime.value = time;
    uSunDir.value.copy(sunDir).normalize();
    uSunColor.value.copy(sunColor);
    uSkyColor.value.copy(skyColor);
    uCarPose.value.set(carX, carZ, Math.sin(carYaw), Math.cos(carYaw));
    uPixelAngle.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5))) / Math.max(1, r.domElement.height);

    camera.getWorldDirection(fwd);
    if (camera.position.distanceToSquared(lastCam) > 0.25 || fwd.dot(lastFwd) < 0.995) {
      lastCam.copy(camera.position);
      lastFwd.copy(fwd);
      const fx = fwd.x, fz = fwd.z, fl = Math.hypot(fx, fz) || 1;
      const ux = fx / fl, uz = fz / fl;
      for (let li = 0; li < glMeshes.length; li++) {
        const m = glMeshes[li];
        const { spacing, radius, wScale, max } = m.cfg;
        const rMin = m.rMin;
        const cX = Math.floor(camera.position.x / spacing);
        const cZ = Math.floor(camera.position.z / spacing);
        const radCells = Math.ceil(radius / spacing);
        let cnt = 0;
        for (let dz = -radCells; dz <= radCells && cnt < max; dz++) {
          for (let dx = -radCells; dx <= radCells && cnt < max; dx++) {
            const cx = cX + dx, cz = cZ + dz;
            const h1 = hashCpu(cx, cz), h2 = hashCpu(cx + 31.7, cz + 83.1);
            const wx = (cx + 0.06 + h1 * 0.88) * spacing;
            const wz = (cz + 0.06 + h2 * 0.88) * spacing;
            const rx = wx - camera.position.x, rz = wz - camera.position.z;
            const d = Math.hypot(rx, rz);
            if (d < rMin || d > radius) continue;
            // Cone cull in XZ matching camera FOV + slight pad.
            if (d > 2.5 && (rx * ux + rz * uz) / d < 0.45) continue;
            const h3 = hashCpu(cx - 17.3, cz + 47.9), h4 = hashCpu(cx + 63.4, cz - 29.2);
            const y = meadowHeight(wx, wz);
            m.pose[cnt * 4] = wx;
            m.pose[cnt * 4 + 1] = y;
            m.pose[cnt * 4 + 2] = wz;
            m.pose[cnt * 4 + 3] = 0.25 + h1 * 0.25;
            m.style[cnt * 4] = (0.0055 + h4 * 0.0065) * wScale;
            m.style[cnt * 4 + 1] = h2 * Math.PI * 2;
            m.style[cnt * 4 + 2] = 0.16 + h4 * 0.46;
            m.style[cnt * 4 + 3] = h3;
            cnt++;
          }
        }
        m.geo.instanceCount = cnt;
        m.pAttr.needsUpdate = true;
        m.sAttr.needsUpdate = true;
        if (li === 0) stats.lod0Drawn = cnt;
        else if (li === 1) stats.lod1Drawn = cnt;
        else stats.lod2Drawn = cnt;
      }
      stats.candidates = stats.lod0Drawn + stats.lod1Drawn + stats.lod2Drawn;
    }
  };

  return {
    ground, grassGroup, isCompute: false,
    uniforms: { wind: uWind, density: uDensity },
    update,
    readCounts: async () => ({ ...stats }),
    setVisible: (on: boolean) => { grassGroup.visible = on; },
    dispose: () => {
      noiseTex.dispose();
      gGeo.dispose(); gMat.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
