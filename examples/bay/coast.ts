/**
 * Stylized Bay Coast environment module (`examples/bay/coast.ts`).
 *
 * Provides:
 *  - Atmospheric physical sky gradient via Fresnel's Hillaire 2020 `buildAtmosphere`
 *  - Procedural volumetric-style cloud dome (multi-step parallax FBM with Mie silver lining, TSL)
 *  - Animated coastal ocean at y = -0.65 (out to r = 380 m) with Gerstner waves from
 *    `GERSTNER_WAVES`, procedural multiscale wind normals, land-SDF shallow turquoise transition,
 *    domain-warped lacy shore foam breakup, Lagarde rain ripples (`rainRippleSlope`), Schlick Fresnel
 *    + GGX specular/glint, and sky/cloud-synced reflections
 *  - Distant layered rolling mountain island silhouettes at z < -90 leaving an expansive center horizon
 *    opening toward -Z (sunset sun direction toward `(-0.38, 0.23, -1)`)
 *  - Dynamic rain streaks via Fresnel's `WeatherSystem`
 *
 * Constraints:
 *  - Does NOT add any lights to the scene (caller owns lighting).
 *  - WebGPU and WebGL2 compatible via `three/webgpu` + `three/tsl` and `GamePipeline`.
 *  - Sized for camera `far = 500`, ground rectangle `x: -90..90, z: -9..72` at `y = 0`.
 */
import { moonDirection } from '../../src/experimental/moonlight';
import { equatorialToWorld } from '../../src/world/astronomy';
import * as THREE from 'three/webgpu';
import {
  abs,
  attribute,
  cameraPosition,
  clamp,
  cos,
  dot,
  exp,
  float,
  Fn,
  texture,
  texture3DLevel,
  fract,
  length,
  max,
  min,
  mix,
  modelWorldMatrix,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  reflect,
  sin,
  smoothstep,
  uniform,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { GERSTNER_WAVES, gerstnerWaveScale, WeatherSystem, wrapHour } from 'fresnel-engine';
import { buildAtmosphere, NO_DEPTH, rainRippleSlope } from 'fresnel-engine/webgpu';

export interface CoastController {
  readonly lighting: ReturnType<typeof coastLighting>;
  setRainDensity(share: number): void;
  update(dt: number, hour: number, rain: number): void;
  dispose(): void;
}

const WATER_Y = -0.65;
const WATER_RADIUS = 380;
const SKY_DOME_RADIUS = 432;
const NIGHT_SKY_RADIUS = 422;
const CLOUD_DOME_RADIUS = 408;

/** Reference sunset sun direction requested by the bay scene layout. */
const SUNSET_REF = new THREE.Vector3(-0.38, 0.23, -1).normalize();
/** Land rectangle center and half-extents for x in [-90, 90], z in [-9, 72]. */
const LAND_CX = 0;
const LAND_CZ = 31.5;
const LAND_HX = 90;
const LAND_HZ = 40.5;

const SUNRISE_HOUR = 6.0;
const SUNSET_REF_HOUR = 18.0;

/** Smoothstep helper on CPU. */
function smoothstepCpu(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Compute sun unit direction for `hour` in [0, 24).
 * Passes cleanly through `normalize(-0.38, 0.23, -1)` at `hour = 18.0`.
 */
export function computeSunDirection(hour: number, out: THREE.Vector3): THREE.Vector3 {
  const h = wrapHour(hour);
  if (h >= SUNRISE_HOUR && h <= SUNSET_REF_HOUR) {
    const t = (h - SUNRISE_HOUR) / (SUNSET_REF_HOUR - SUNRISE_HOUR);
    // Sweep smoothly across the -Z bay sky from east-northeast to the exact sunset vector.
    const x = THREE.MathUtils.lerp(0.84, SUNSET_REF.x, t);
    const z = THREE.MathUtils.lerp(-0.52, SUNSET_REF.z, t);
    const arch = Math.sin(t * Math.PI);
    const baseElev = THREE.MathUtils.lerp(0.08, SUNSET_REF.y, t);
    const y = baseElev + arch * 0.62;
    return out.set(x, y, z).normalize();
  }
  // Smooth evening dusk dip after 18:00, night under the horizon, and pre-dawn rise before 06:00.
  const nightSpan = 24 - (SUNSET_REF_HOUR - SUNRISE_HOUR); // 12h
  const s = (h > SUNSET_REF_HOUR ? h - SUNSET_REF_HOUR : h + 24 - SUNSET_REF_HOUR) / nightSpan;
  const x = THREE.MathUtils.lerp(SUNSET_REF.x, 0.84, smoothstepCpu(0, 1, s));
  const z = THREE.MathUtils.lerp(SUNSET_REF.z, -0.52, smoothstepCpu(0, 1, s));
  // Smoothly cross zero shortly after sunset (~19.2) and rise again shortly before sunrise (~05.6).
  const dip = Math.sin(s * Math.PI);
  const y = THREE.MathUtils.lerp(SUNSET_REF.y, 0.08, s) - dip * 0.72;
  return out.set(x, y, z).normalize();
}

const WARM_SUN = new THREE.Color(1.0, 0.62, 0.3);
const DUSK_SUN = new THREE.Color(1.0, 0.38, 0.28);
const MOON_COL = new THREE.Color(0.56, 0.74, 1.0);
const DAY_HORIZON = new THREE.Color(0.56, 0.8, 0.94);
const GOLD_HORIZON = new THREE.Color(0.98, 0.56, 0.38);
const DUSK_HORIZON = new THREE.Color(0.46, 0.28, 0.48);
const NIGHT_HORIZON = new THREE.Color(0.08, 0.13, 0.24);
const DAY_ZENITH = new THREE.Color(0.11, 0.36, 0.76);
const GOLD_ZENITH = new THREE.Color(0.24, 0.28, 0.58);
const NIGHT_ZENITH = new THREE.Color(0.03, 0.05, 0.14);
const OVERCAST_TMP = new THREE.Color();
const OVERCAST_ZENITH_TMP = new THREE.Color();

/** Derive sun, horizon, and zenith colors from sun elevation and raininess (allocation-free). */
function computeSkyPalette(
  sunY: number,
  rain: number,
  sunColOut: THREE.Color,
  horizonOut: THREE.Color,
  zenithOut: THREE.Color,
): number {
  const night = 1 - smoothstepCpu(-0.14, 0.06, sunY);
  const golden = Math.max(0, 1 - Math.abs(sunY - 0.19) / 0.24) * (1 - night * 0.75);
  const day = smoothstepCpu(0.05, 0.36, sunY);

  // Sun / moon tint
  sunColOut.setRGB(1.0, 0.96, 0.86);
  sunColOut.lerp(WARM_SUN, golden * 0.9);
  sunColOut.lerp(DUSK_SUN, smoothstepCpu(0.14, -0.02, sunY) * (1 - night));
  sunColOut.lerp(MOON_COL, night * 0.92);

  // Horizon color
  horizonOut
    .copy(DUSK_HORIZON)
    .lerp(DAY_HORIZON, day)
    .lerp(GOLD_HORIZON, golden * 0.92)
    .lerp(NIGHT_HORIZON, night);

  // Zenith color
  zenithOut
    .copy(DAY_ZENITH)
    .lerp(GOLD_ZENITH, golden * 0.8)
    .lerp(NIGHT_ZENITH, night);

  // Rain desaturates and cools the atmosphere slightly.
  const overcastScale = 1 - night * 0.72;
  OVERCAST_TMP.setRGB(0.36 * overcastScale, 0.43 * overcastScale, 0.52 * overcastScale);
  OVERCAST_ZENITH_TMP.copy(OVERCAST_TMP).multiplyScalar(0.65);
  const rainFade = rain * 0.52;
  horizonOut.lerp(OVERCAST_TMP, rainFade);
  zenithOut.lerp(OVERCAST_ZENITH_TMP, rainFade * 0.85);
  sunColOut.lerp(OVERCAST_TMP, rain * 0.35);

  return night;
}

/** One set of sky measurements feeds the ocean, direct light, reflection capture and post graph. */
export function coastLighting() {
  const sunDir = new THREE.Vector3();
  const sunColor = new THREE.Color();
  const skyHorizon = new THREE.Color();
  const skyZenith = new THREE.Color();
  return {
    sunDir,
    moonDir: new THREE.Vector3(),
    moonPower: 0,
    sunColor,
    skyHorizon,
    skyZenith,
    rain: 0,
    wind: 0,
    night: 0,
    fogMul: 1,
    rays: 1,
    update(hour: number, rain: number) {
      const r = (this.rain = THREE.MathUtils.clamp(rain, 0, 1));
      computeSunDirection(hour, sunDir);
      this.night = computeSkyPalette(sunDir.y, r, sunColor, skyHorizon, skyZenith);
      moonDirection(hour, this.moonDir);
      this.moonPower = this.night * smoothstepCpu(-0.02, 0.15, this.moonDir.y) * (1 - r * 0.87);
      this.wind = 0.72 + r * 0.65;
      const lowSun = 1 - smoothstepCpu(0.04, 0.47, Math.abs(sunDir.y));
      this.fogMul = 0.84 + lowSun * 1.5 + 1.35 * r;
      this.rays = (0.66 + 0.87 * lowSun) * (1 - r * 0.88);
    },
  };
}

/**
 * Build a polar radial disc geometry for the ocean at y = 0 (mesh placed at WATER_Y).
 * Dense rings near the bay shoreline, sparser rings toward `WATER_RADIUS` to save phone vertex cost.
 */
function buildOceanGeometry(radius: number, radialSegs: number, ringCount: number): THREE.BufferGeometry {
  const verts = 1 + ringCount * radialSegs;
  const positions = new Float32Array(verts * 3);
  const uvs = new Float32Array(verts * 2);

  // Center vertex
  positions[0] = 0;
  positions[1] = 0;
  positions[2] = 0;
  uvs[0] = 0.5;
  uvs[1] = 0.5;

  let vi = 1;
  for (let r = 1; r <= ringCount; r++) {
    const t = r / ringCount;
    // Non-linear distribution keeps triangles tighter across the visible bay (0..140 m).
    const dist = radius * Math.pow(t, 1.55);
    for (let s = 0; s < radialSegs; s++) {
      const angle = (s / radialSegs) * Math.PI * 2;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      positions[vi * 3] = x;
      positions[vi * 3 + 1] = 0;
      positions[vi * 3 + 2] = z;
      uvs[vi * 2] = x / (radius * 2) + 0.5;
      uvs[vi * 2 + 1] = z / (radius * 2) + 0.5;
      vi++;
    }
  }

  const triCount = radialSegs + (ringCount - 1) * radialSegs * 2;
  const indices = new Uint32Array(triCount * 3);
  let ii = 0;

  // Inner fan
  for (let s = 0; s < radialSegs; s++) {
    const next = (s + 1) % radialSegs;
    indices[ii++] = 0;
    indices[ii++] = 1 + next;
    indices[ii++] = 1 + s;
  }

  // Outer rings
  for (let r = 1; r < ringCount; r++) {
    const rowA = 1 + (r - 1) * radialSegs;
    const rowB = 1 + r * radialSegs;
    for (let s = 0; s < radialSegs; s++) {
      const next = (s + 1) % radialSegs;
      const a0 = rowA + s;
      const a1 = rowA + next;
      const b0 = rowB + s;
      const b1 = rowB + next;
      indices[ii++] = a0;
      indices[ii++] = a1;
      indices[ii++] = b0;
      indices[ii++] = a1;
      indices[ii++] = b1;
      indices[ii++] = b0;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  return geo;
}

interface IslandSpec {
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  height: number;
  seed: number;
  layer: number; // 0 = midground headland, 1 = far mountain silhouette
}

/** Deterministic rolling ridge height for a single island lobe. */
function islandHeightAt(nx: number, nz: number, seed: number): number {
  const r2 = nx * nx + nz * nz;
  if (r2 >= 1) return 0;
  const falloff = Math.pow(1 - r2, 1.45);
  const w1 = 0.62 + 0.24 * Math.sin(nx * 3.1 + seed * 1.7) * Math.cos(nz * 2.2 - seed * 0.9);
  const w2 = 0.16 * Math.sin(nx * 6.4 - nz * 3.5 + seed * 3.1);
  const w3 = 0.08 * Math.cos(nx * 10.2 + nz * 5.8 - seed * 2.3);
  return Math.max(0, falloff * Math.max(0.05, w1 + w2 + w3));
}

/**
 * Build merged distant rolling mountain island silhouettes at z < -90.
 * Intentionally leaves a wide open ocean horizon across the center looking toward -Z
 * so the sunset sun path toward (-0.38, 0.23, -1) shines unobstructed over open water.
 */
function buildIslandsGeometry(phone: boolean): THREE.BufferGeometry {
  const specs: readonly IslandSpec[] = [
    // Midground left coastal headland (kept west of the -0.38 sun azimuth line)
    { cx: -215, cz: -175, rx: 95, rz: 48, height: 34, seed: 1.3, layer: 0 },
    { cx: -162, cz: -145, rx: 46, rz: 30, height: 18, seed: 4.1, layer: 0 },
    // Midground right coastal island chain (kept east of center channel)
    { cx: 192, cz: -165, rx: 86, rz: 44, height: 31, seed: 2.7, layer: 0 },
    { cx: 138, cz: -138, rx: 42, rz: 26, height: 14, seed: 5.5, layer: 0 },
    // Far hazy mountain silhouettes framing the left and right edges
    { cx: -285, cz: -275, rx: 125, rz: 58, height: 54, seed: 7.2, layer: 1 },
    { cx: 265, cz: -270, rx: 120, rz: 56, height: 50, seed: 8.8, layer: 1 },
    // Low distant right ridge fading into horizon mist (still leaves x in [-115, 100] wide open)
    { cx: 165, cz: -310, rx: 68, rz: 32, height: 22, seed: 11.4, layer: 1 },
  ];

  const segX = phone ? 18 : 28;
  const segZ = phone ? 10 : 14;
  const vertsPer = (segX + 1) * (segZ + 1);
  const trisPer = segX * segZ * 2;
  const totalVerts = specs.length * vertsPer;
  const totalTris = specs.length * trisPer;

  const positions = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const layers = new Float32Array(totalVerts);
  const indices = new Uint32Array(totalTris * 3);

  const lowMid = new THREE.Color(0x1f4959);
  const highMid = new THREE.Color(0x2d5e64);
  const lowFar = new THREE.Color(0x3a5270);
  const highFar = new THREE.Color(0x4f6484);
  const tmp = new THREE.Color();

  let vOffset = 0;
  let iOffset = 0;
  for (const spec of specs) {
    const baseVertex = vOffset;
    const lowCol = spec.layer === 0 ? lowMid : lowFar;
    const highCol = spec.layer === 0 ? highMid : highFar;

    for (let iz = 0; iz <= segZ; iz++) {
      const tz = iz / segZ;
      const nz = tz * 2 - 1;
      for (let ix = 0; ix <= segX; ix++) {
        const tx = ix / segX;
        const nx = tx * 2 - 1;
        const hNorm = islandHeightAt(nx, nz, spec.seed);
        const y = WATER_Y - 1.2 + hNorm * (spec.height + 1.2);
        const x = spec.cx + nx * spec.rx;
        const z = spec.cz + nz * spec.rz;

        positions[vOffset * 3] = x;
        positions[vOffset * 3 + 1] = y;
        positions[vOffset * 3 + 2] = z;

        tmp.copy(lowCol).lerp(highCol, Math.min(1, hNorm * 1.15));
        colors[vOffset * 3] = tmp.r;
        colors[vOffset * 3 + 1] = tmp.g;
        colors[vOffset * 3 + 2] = tmp.b;
        layers[vOffset] = spec.layer;
        vOffset++;
      }
    }

    for (let iz = 0; iz < segZ; iz++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = baseVertex + iz * (segX + 1) + ix;
        const b = a + 1;
        const c = a + (segX + 1);
        const d = c + 1;
        indices[iOffset++] = a;
        indices[iOffset++] = c;
        indices[iOffset++] = b;
        indices[iOffset++] = b;
        indices[iOffset++] = c;
        indices[iOffset++] = d;
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aLayer', new THREE.BufferAttribute(layers, 1));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Create the stylized coastal bay environment (sky, volumetric clouds, ocean, distant islands, rain).
 * Does NOT add any lights to `scene`.
 */
export function createCoast(scene: THREE.Scene, camera: THREE.PerspectiveCamera, phone: boolean): CoastController {
  // ---- Shared reactive uniforms
  const uTime = uniform(0);
  const uWaveScale = uniform(gerstnerWaveScale(0.75));
  const uWind = uniform(0.72);
  const uCloudCover = uniform(0.45);
  const uRain = uniform(0);
  const uNight = uniform(0);
  const uMoon = uniform(new THREE.Vector3());
  const uMoonPower = uniform(0);
  const uSunDir = uniform(SUNSET_REF.clone());
  const uSunCol = uniform(new THREE.Color(0xffb470));
  const uSkyHorizon = uniform(new THREE.Color(0xea9878));
  const uSkyZenith = uniform(new THREE.Color(0x2d4888));

  // ---- 1. Physical Atmospheric Sky Dome (reusing engine's Hillaire 2020 atmosphere)
  const atmosphere = buildAtmosphere(scene, NO_DEPTH);
  const skyScale = SKY_DOME_RADIUS / 4500;
  const nightScale = NIGHT_SKY_RADIUS / 4500;
  atmosphere.skyMesh.scale.setScalar(skyScale);
  atmosphere.skyMesh.position.copy(camera.position);
  atmosphere.skyMesh.renderOrder = -1000;
  atmosphere.skyMesh.frustumCulled = false;

  const { stars, planets, comets, meteors } = atmosphere.nightSky;
  stars.scale.setScalar(nightScale);
  planets.scale.setScalar(nightScale);
  comets.scale.setScalar(nightScale);
  meteors.scale.setScalar(nightScale);

  // ---- 2. Volumetric-style Parallax Cloud Dome (TSL, phone-scaled steps, NO_DEPTH)
  const cloudGeo = new THREE.SphereGeometry(CLOUD_DOME_RADIUS, phone ? 24 : 36, phone ? 14 : 20);
  const cloudMat = new THREE.MeshBasicNodeMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  cloudMat.lights = false;
  cloudMat.name = 'bay-volumetric-clouds';

  // Sample a periodic field with hardware filtering to avoid grid discontinuities at night.
  let seed = 517;
  const samples = Uint8Array.from(
    { length: 128 * 128 },
    () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) >>> 24,
  );
  const field = new THREE.DataTexture(samples, 128, 128, THREE.RedFormat);
  field.wrapS = field.wrapT = THREE.RepeatWrapping;
  field.minFilter = field.magFilter = THREE.LinearFilter;
  field.needsUpdate = true;
  const fxNoise = (uv: THREE.Node<'vec2'>) => texture(field, uv.mul(1 / 128)).r;
  // A repeatable, trilinearly filtered 3D density field. The cheap path needs no volume texture.
  const volume = phone
    ? undefined
    : new THREE.Data3DTexture(
        Uint8Array.from({ length: 32 ** 3 }, () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) >>> 24),
        32,
        32,
        32,
      );
  if (volume) {
    volume.format = THREE.RedFormat;
    volume.wrapS = volume.wrapT = volume.wrapR = THREE.RepeatWrapping;
    volume.minFilter = volume.magFilter = THREE.LinearFilter;
    volume.needsUpdate = true;
  }
  const cloudSteps = phone ? 3 : 9;
  cloudMat.outputNode = Fn(() => {
    const dir = normalize(positionLocal).toVar();
    const horizonFade = smoothstep(0.015, 0.24, dir.y).toVar();
    const sunD = normalize(uSunDir).toVar();

    // Project view ray onto an overhead cloud plane with gentle spherical curvature.
    const projInv = float(1).div(max(dir.y.add(0.16), 0.16));
    const baseUv = dir.xz.mul(projInv).mul(1.28).toVar();
    const drift = vec2(uTime.mul(0.018), uTime.mul(0.008));
    // Synced with atmosphere.update manualCloudCov (0.45 dry -> ~0.50 thresh, 0.80 rain -> ~0.24 thresh).
    const coverage = float(0.834)
      .sub(clamp(uCloudCover, 0, 1).mul(0.743))
      .toVar();
    const densityAcc = float(0).toVar();
    const lightAcc = float(0).toVar();

    const transmittance = float(1).toVar();
    // Multi-layer parallax march through the cloud slab for billowing volumetric depth.
    for (let i = 0; i < cloudSteps; i++) {
      const hFrac = (i + 0.5) / cloudSteps;
      if (volume) {
        // Intersect the ray with successive slices at 160–225 m. Sample density again toward the sun.
        const altitude = 160 + 65 * hFrac;
        const distance = float(altitude).sub(cameraPosition.y).mul(projInv);
        const samplePos = cameraPosition.xz.add(dir.xz.mul(distance)).mul(0.016).add(drift);
        const uvw = vec3(samplePos.x, hFrac * 1.75, samplePos.y).mul(1 / 32);
        const base = texture3DLevel(volume, uvw, float(0)).r;
        const detail = texture3DLevel(volume, uvw.mul(3.7), float(0)).r;
        const envelope = Math.sin(hFrac * Math.PI) ** 0.45;
        const density = smoothstep(
          coverage.sub(0.06),
          coverage.add(0.24),
          base.mul(0.74).add(detail.mul(0.26)),
        ).mul(envelope);
        const optical = density.mul(projInv).mul(1.1 / cloudSteps);
        const shadow = texture3DLevel(volume, uvw.add(sunD.mul(0.019)), float(0)).r;
        const visibility = exp(optical.negate()).toVar();
        const weight = transmittance.mul(float(1).sub(visibility)).toVar();
        densityAcc.addAssign(weight);
        lightAcc.addAssign(weight.mul(float(1.3).sub(shadow.mul(0.79))).mul(0.62 + hFrac * 0.38));
        transmittance.mulAssign(visibility);
        continue;
      }
      const layerScale = 1 + hFrac * 0.28;
      const p = baseUv.mul(layerScale).add(drift.mul(1 + hFrac * 0.25));
      const n1 = fxNoise(p.mul(1.15));
      const n2 = fxNoise(p.mul(2.45).add(vec2(17.3, 9.1)));
      const shape = n1.mul(0.68).add(n2.mul(0.32));
      const slab = smoothstep(coverage, coverage.add(0.32), shape);
      // Higher layers carry a soft sunlit cap; lower layers hold denser undersides.
      const heightShade = mix(float(0.45), float(1.0), float(hFrac));
      const w = 1 / cloudSteps;
      densityAcc.addAssign(slab.mul(w * 1.65));
      lightAcc.addAssign(slab.mul(heightShade).mul(w * 1.65));
    }

    // Extra sunward optical-depth sample on desktop for realistic warm cloud rim lighting.
    const sunTap = phone ? float(0.35) : fxNoise(baseUv.add(sunD.xz.mul(0.22)).add(drift).mul(1.35));
    const litFactor = clamp(
      lightAcc.div(max(densityAcc, 0.001)).mul(mix(float(1.0), float(0.55), sunTap.mul(0.65))),
      0,
      1,
    );

    const alpha = clamp(densityAcc, 0, 1)
      .mul(horizonFade)
      .mul(mix(float(0.86), float(0.95), uRain));
    const cosSun = max(dot(dir, sunD), 0);
    const silver = pow(cosSun, float(7.0))
      .mul(0.55)
      .mul(float(1).sub(uRain.mul(0.65)));

    // Undersides pick up cool sky-indigo, tops pick up warm sunlight / sunset alpenglow.
    const shadowCol = mix(
      mix(vec3(0.42, 0.5, 0.66), vec3(0.16, 0.16, 0.28), uNight),
      uSkyHorizon.mul(0.68),
      float(0.45),
    );
    const brightCol = mix(uSunCol.mul(1.18), vec3(0.88, 0.92, 0.98), float(0.35).mul(float(1).sub(uNight)));
    const cloudCol = mix(shadowCol, brightCol, clamp(litFactor.mul(0.88).add(0.12), 0, 1))
      .add(uSunCol.mul(silver))
      .mul(mix(float(1.0), float(0.62), uRain))
      .mul(mix(float(1.0), float(0.32), uNight));

    return vec4(cloudCol, alpha);
  })();

  const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
  cloudMesh.name = 'bay-clouds';
  cloudMesh.position.copy(camera.position);
  cloudMesh.layers.set(NO_DEPTH);
  cloudMesh.renderOrder = -990;
  cloudMesh.frustumCulled = false;
  scene.add(cloudMesh);

  // ---- 3. Stylized Turquoise Ocean (y = -0.65, radius 380, Gerstner + Fresnel + sun path)
  const oceanGeo = buildOceanGeometry(WATER_RADIUS, phone ? 48 : 72, phone ? 20 : 32);
  const oceanMat = new THREE.NodeMaterial();
  oceanMat.name = 'bay-turquoise-ocean';
  oceanMat.transparent = true;
  oceanMat.depthWrite = true;
  oceanMat.fog = false;
  oceanMat.lights = false;

  const vGrad = varyingProperty('vec2', 'vCoastWaveGrad');
  const vCrest = varyingProperty('float', 'vCoastWaveCrest');
  const waveSlice = phone ? GERSTNER_WAVES.slice(0, 4) : GERSTNER_WAVES;

  oceanMat.positionNode = Fn(() => {
    const wp = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz.toVar();
    // Analytic SDF to ground rectangle x in [-90, 90], z in [-9, 72] so waves never poke through y=0 land.
    const q = abs(wp.xz.sub(vec2(LAND_CX, LAND_CZ))).sub(vec2(LAND_HX, LAND_HZ));
    const shoreDist = length(max(q, vec2(0))).add(min(max(q.x, q.y), float(0)));
    const shoreCalm = smoothstep(0.0, 14.0, shoreDist);
    const farDist = length(wp.xz);
    const farCalm = float(1)
      .sub(smoothstep(240.0, WATER_RADIUS, farDist))
      .mul(0.8)
      .add(0.2);
    const ampScale = uWaveScale.mul(shoreCalm).mul(farCalm);

    let y = float(0).toVar();
    let gx = float(0).toVar();
    let gz = float(0).toVar();
    let crest = float(0).toVar();
    for (const w of waveSlice) {
      const phase = wp.x.mul(w.dx).add(wp.z.mul(w.dz)).mul(w.freq).add(uTime.mul(w.speed));
      const a = ampScale.mul(w.amp * 1.15);
      const s = sin(phase);
      const c = cos(phase);
      y.addAssign(a.mul(s));
      const slope = a.mul(w.freq).mul(c);
      gx.addAssign(slope.mul(w.dx));
      gz.addAssign(slope.mul(w.dz));
      crest.addAssign(max(s, 0).mul(a));
    }
    vGrad.assign(vec2(gx, gz));
    vCrest.assign(crest);
    return positionLocal.add(vec3(0, y, 0));
  })();

  oceanMat.outputNode = Fn(() => {
    const wxz = positionWorld.xz.toVar();
    const toEye = cameraPosition.sub(positionWorld);
    const viewDist = length(toEye).toVar();
    const V = toEye.div(max(viewDist, 1e-4)).toVar();
    const L = normalize(uSunDir).toVar();
    const t = uTime;

    // Analytic distance from ground rectangle edge (positive out in the bay).
    const q = abs(wxz.sub(vec2(LAND_CX, LAND_CZ))).sub(vec2(LAND_HX, LAND_HZ));
    const shoreDist = length(max(q, vec2(0)))
      .add(min(max(q.x, q.y), float(0)))
      .toVar();
    const shoreCalmNorm = smoothstep(0.0, 6.0, shoreDist);
    const windAmt = clamp(uWind, 0.4, 1.8).toVar();
    const windSlopeScale = mix(float(0.82), float(1.48), clamp(windAmt.sub(0.5).mul(0.85), 0, 1)).toVar();
    const cloudCov = clamp(uCloudCover, 0, 1).toVar();
    const cloudThresh = float(0.834).sub(cloudCov.mul(0.743));

    // ---- Multiscale procedural wind normals (non-orthogonal rotated wave octaves + filtered noise)
    // Primary swell-chop octave (~11 m wavelength, rotated off world axes to avoid grid banding).
    const d1 = vec2(-0.34, -0.94);
    const p1 = dot(wxz, d1).mul(0.56).add(t.mul(1.55));
    const w1Fade = float(1).sub(smoothstep(90.0, 240.0, viewDist));
    const s1 = d1.mul(cos(p1).mul(0.048).mul(w1Fade));

    // Mid cross-chop octave (~4.3 m wavelength, phase-warped by octave 1 for natural wave asymmetry).
    const d2 = vec2(0.79, -0.61);
    const p2 = dot(wxz, d2).mul(1.45).add(sin(p1).mul(0.55)).add(t.mul(2.35));
    const w2Fade = float(1).sub(smoothstep(45.0, 160.0, viewDist));
    const s2 = d2.mul(cos(p2).mul(0.036).mul(w2Fade));

    // Fine capillary octave (~1.85 m wavelength, desktop only for near-field crispness).
    const microSlope = s1.add(s2).toVar();
    if (!phone) {
      const d3 = vec2(-0.88, 0.47);
      const p3 = dot(wxz, d3).mul(3.4).add(sin(p2).mul(0.4)).sub(t.mul(3.1));
      const w3Fade = float(1).sub(smoothstep(22.0, 88.0, viewDist));
      microSlope.addAssign(d3.mul(cos(p3).mul(0.024).mul(w3Fade)));
    }

    // Reuse the 128x128 periodic field texture for organic chop + foam breakup (cheap on phone).
    const driftSlow = vec2(t.mul(0.14), t.mul(0.09));
    const foamCoarseUv = wxz.mul(0.19).add(driftSlow);
    const noiseCoarse = fxNoise(foamCoarseUv).toVar();
    const foamFineUv = wxz.mul(0.82).add(vec2(t.mul(-0.22), t.mul(0.17)));
    const noiseFine = fxNoise(foamFineUv).toVar();

    if (!phone) {
      // One-texel finite difference over the bilinear field for non-repeating wind chop.
      const eps = float(1.1);
      const nX = fxNoise(foamFineUv.add(vec2(eps, 0)));
      const nZ = fxNoise(foamFineUv.add(vec2(0, eps)));
      const nFade = float(1).sub(smoothstep(26.0, 125.0, viewDist));
      microSlope.addAssign(vec2(nX.sub(noiseFine), nZ.sub(noiseFine)).mul(0.14).mul(nFade));
    }

    microSlope.mulAssign(windSlopeScale.mul(mix(float(0.35), float(1.0), shoreCalmNorm)));

    // Rain impact rings using engine's Lagarde ripple helper (zero ALU when dry).
    const rainSlope = rainRippleSlope(wxz, t, uRain, viewDist, phone ? 28.0 : 44.0);
    const N = normalize(
      vec3(
        vGrad.x.negate().add(microSlope.x).add(rainSlope.x),
        1.0,
        vGrad.y.negate().add(microSlope.y).add(rainSlope.y),
      ),
    ).toVar();

    // ---- Physical water Schlick Fresnel (F0 = 0.02 for n = 1.333, pow5 via multiplications).
    const ndv = clamp(dot(N, V), 0.0001, 1.0).toVar();
    const omv = max(float(1).sub(ndv), 0.0);
    const omv2 = omv.mul(omv);
    const fresnel = float(0.02).add(float(0.98).mul(omv2).mul(omv2).mul(omv)).toVar();

    // ---- Sky + cloud cover synced reflection (same projection & drift as cloudMat, no extra pass).
    const R = reflect(V.negate(), N).toVar();
    const ry = max(R.y, 0.0).toVar();
    const skyReflGrad = mix(uSkyHorizon, uSkyZenith, pow(max(ry, 0.0001), 0.56));

    // Horizon Mie glow aligned toward sun azimuth, softened by rain and cloud cover.
    const sunDotR = max(dot(R, L), 0.0001).toVar();
    const horizonGlow = exp(ry.mul(-5.5)).mul(sunDotR.mul(0.45).add(0.12));
    const overcastDesat = clamp(cloudCov.sub(0.35).mul(0.95).add(uRain.mul(0.35)), 0, 0.85);
    const skyCloudTint = mix(uSkyHorizon, uSkyZenith, float(0.35));
    const clearSkyRefl = skyReflGrad.add(
      uSunCol
        .mul(horizonGlow.mul(0.38).add(pow(sunDotR, float(12.0)).mul(0.42)))
        .mul(float(1).sub(uRain.mul(0.55))),
    );
    const skyReflBase = mix(clearSkyRefl, skyCloudTint.mul(0.88), overcastDesat.mul(0.48)).toVar();

    // Project reflected ray onto the cloud dome plane using the exact same mapping as cloudMat.
    const cProjInv = float(1).div(max(ry.add(0.16), 0.16));
    const cUv = R.xz
      .mul(cProjInv)
      .mul(1.28)
      .add(vec2(t.mul(0.018), t.mul(0.008)));
    const cSample1 = fxNoise(cUv.mul(1.15));
    const cShape = phone
      ? cSample1
      : cSample1.mul(0.68).add(fxNoise(cUv.mul(2.45).add(vec2(17.3, 9.1))).mul(0.32));
    const cReflFade = smoothstep(0.015, 0.24, ry);
    const cReflAlpha = smoothstep(cloudThresh.sub(0.04), cloudThresh.add(0.32), cShape)
      .mul(cReflFade)
      .mul(mix(float(0.62), float(0.88), cloudCov));
    const cShadowCol = mix(
      mix(vec3(0.42, 0.5, 0.66), vec3(0.16, 0.16, 0.28), uNight),
      uSkyHorizon.mul(0.68),
      float(0.45),
    );
    const cBrightCol = mix(uSunCol.mul(1.12), vec3(0.88, 0.92, 0.98), float(0.35).mul(float(1).sub(uNight)));
    const cReflCol = mix(cShadowCol, cBrightCol, smoothstep(cloudThresh, cloudThresh.add(0.38), cShape))
      .add(
        uSunCol.mul(
          pow(sunDotR, float(7.0))
            .mul(0.32)
            .mul(float(1).sub(uRain.mul(0.65))),
        ),
      )
      .mul(mix(float(1.0), float(0.62), uRain))
      .mul(mix(float(1.0), float(0.32), uNight));

    // Slight darkening for downward-reflected wave trough self-occlusion.
    const troughOcc = mix(float(0.72), float(1.0), smoothstep(-0.18, 0.06, R.y));
    const refl = mix(skyReflBase, cReflCol, cReflAlpha).mul(troughOcc).toVar();

    // ---- Turquoise shallows -> deep cerulean ocean body synced to ambient sky illumination.
    const shallowFactor = exp(max(shoreDist, 0).mul(-0.085));
    const turquoise = vec3(0.045, 0.56, 0.6);
    const deepOcean = vec3(0.012, 0.14, 0.25);
    const skyLum = clamp(dot(skyCloudTint, vec3(0.299, 0.587, 0.114)), 0.1, 1.2);
    const dayScale = mix(float(1.0), float(0.24), uNight).mul(mix(float(0.75), float(1.12), clamp(skyLum, 0, 1)));
    const rainTint = mix(float(1.0), float(0.72), uRain).mul(mix(float(1.0), float(0.86), cloudCov));
    const body = mix(deepOcean, turquoise, shallowFactor).mul(dayScale).mul(rainTint);

    // Backlit turquoise subsurface glow through wave crests looking toward the sun.
    const sunUp = smoothstep(-0.06, 0.18, L.y).toVar();
    const sss = pow(max(dot(V, normalize(L.negate().add(N.mul(0.42)))), 0.0001), 3.6)
      .mul(sunUp)
      .mul(0.48)
      .mul(float(1).sub(uRain.mul(0.5)))
      .mul(mix(float(1.0), float(0.55), cloudCov));
    const under = body.add(vec3(0.04, 0.42, 0.46).mul(sss).mul(uSunCol));

    const waterCol = mix(under, refl, fresnel).toVar();

    // ---- Physically grounded dual-lobe GGX specular & Fresnel sun glint (distance-broadened).
    // Use the same narrow wave facets for the moon path after sunset.
    const keyLight = mix(L, uMoon, smoothstep(0.38, 0.62, uNight)).toVar();
    const H = normalize(V.add(keyLight));
    const ndh = clamp(dot(N, H), 0.0, 1.0);
    const ndl = max(dot(N, keyLight), 0.0);
    const distRough = smoothstep(25.0, 260.0, viewDist).mul(0.085);
    const alphaBase = clamp(
      float(0.042).add(windAmt.mul(0.042)).add(uRain.mul(0.065)).add(distRough),
      0.038,
      0.34,
    );
    const a2 = alphaBase.mul(alphaBase);
    const denomBase = ndh.mul(ndh).mul(a2.sub(1.0)).add(1.0);
    const ggxBase = a2.div(max(denomBase.mul(denomBase).mul(3.14159265), 1e-4));

    // Tight secondary glint lobe for crisp sunlit capillary sparkles on nearby wave facets.
    const alphaGlint = clamp(alphaBase.mul(0.42), 0.022, 0.14);
    const ag2 = alphaGlint.mul(alphaGlint);
    const denomGlint = ndh.mul(ndh).mul(ag2.sub(1.0)).add(1.0);
    const ggxGlint = ag2.div(max(denomGlint.mul(denomGlint).mul(3.14159265), 1e-4));

    // Cheap Smith-Schlick visibility term weighted by sun elevation, cloud cover, and rain.
    const k = alphaBase.mul(0.5);
    const vis = float(1.0).div(max(ndv.mul(float(1).sub(k)).add(k), 0.05));
    const cloudSpecFade = mix(float(1.0), float(0.28), smoothstep(0.45, 0.92, cloudCov));
    const sunHorizonFade = smoothstep(-0.04, 0.1, L.y);
    const specFade = float(1)
      .sub(uRain.mul(0.58))
      .mul(cloudSpecFade)
      .mul(mix(sunHorizonFade, uMoonPower.mul(0.5), uNight));
    const glintFresnel = mix(float(0.35), float(1.0), fresnel);
    const specEnergy = min(ggxBase.mul(0.28).add(ggxGlint.mul(0.45).mul(glintFresnel)).mul(vis).mul(ndl), 9.0);
    waterCol.addAssign(uSunCol.mul(specEnergy).mul(specFade));
    // Broader cool aureole around the specular core.
    const silver = pow(max(dot(R, uMoon), 0.0001), 96).mul(uMoonPower);
    waterCol.addAssign(vec3(0.12, 0.24, 0.42).mul(silver));

    // ---- Broken-up coastal shore foam + wind-modulated crest whitecaps.
    // Domain-warp shoreDist with scrolling coarse noise so swash lines scallop naturally.
    const warpDist = shoreDist.add(noiseCoarse.sub(0.5).mul(2.3));
    const lapPhase = fract(warpDist.mul(0.26).sub(t.mul(0.32)));
    const swashCrest = smoothstep(0.56, 0.9, lapPhase).mul(float(1).sub(smoothstep(0.9, 1.0, lapPhase)));
    const shoreBand = float(1)
      .sub(smoothstep(0.0, 6.2, max(shoreDist, 0)))
      .mul(smoothstep(-0.35, 0.2, shoreDist));
    // Two-scale lacy breakup: coarse patches modulate swash, fine noise erodes edges into bubbles.
    const swashMask = swashCrest.mul(mix(float(0.32), float(1.15), noiseCoarse)).add(noiseFine.mul(0.52));
    const lacySwash = shoreBand.mul(smoothstep(0.44, 0.82, swashMask));
    // Thin broken wet-edge foam hugging the land border.
    const edgeBand = float(1)
      .sub(smoothstep(0.0, 1.15, max(shoreDist, 0)))
      .mul(smoothstep(-0.25, 0.15, shoreDist));
    const edgeFoam = edgeBand.mul(smoothstep(0.42, 0.78, noiseFine.mul(0.75).add(noiseCoarse.mul(0.38))));
    const shoreFoam = max(lacySwash, edgeFoam).mul(0.8);

    // Organic wind-scaled crest whitecaps broken up by coarse + fine noise.
    const capBreakup = noiseCoarse.mul(0.6).add(noiseFine.mul(0.4));
    const crestHighlight = smoothstep(0.11, 0.24, vCrest)
      .mul(smoothstep(0.34, 0.78, capBreakup))
      .mul(clamp(windAmt, 0.55, 1.45));
    const foam = clamp(max(crestHighlight.mul(0.62), shoreFoam), 0, 1);
    const foamCol = mix(
      vec3(0.86, 0.94, 0.97),
      uSunCol,
      float(0.24)
        .mul(sunUp)
        .mul(float(1).sub(cloudCov.mul(0.5))),
    )
      .mul(mix(float(1.0), float(0.74), uRain))
      .mul(mix(float(1.0), float(0.28), uNight));
    waterCol.assign(mix(waterCol, foamCol, foam));

    // Seamless aerial horizon fade into the sky dome edge.
    const horizonDist = length(wxz);
    const horizonBlend = smoothstep(235.0, WATER_RADIUS - 4.0, horizonDist);
    const finalCol = mix(waterCol, uSkyHorizon, horizonBlend);

    // Subtle soft alpha right under the ground edge, opaque across the open bay.
    const alpha = clamp(mix(float(0.9), float(0.99), fresnel), 0, 1);
    return vec4(finalCol, alpha);
  })();

  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.name = 'bay-ocean';
  oceanMesh.position.set(0, WATER_Y, 0);
  oceanMesh.layers.set(NO_DEPTH);
  oceanMesh.renderOrder = 2;
  scene.add(oceanMesh);

  // ---- 4. Distant Layered Rolling Mountain Island Silhouettes (1 draw call, z < -90)
  const islandGeo = buildIslandsGeometry(phone);
  const islandMat = new THREE.MeshBasicNodeMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    fog: false,
  });
  islandMat.lights = false;
  islandMat.name = 'bay-distant-islands';

  const aLayer = attribute<'float'>('aLayer', 'float');

  islandMat.outputNode = Fn(() => {
    const wp = positionWorld;
    const dist = length(wp.xz.sub(cameraPosition.xz));
    const L = normalize(uSunDir);

    // Gentle sunlit silhouette rim using world height and layer depth separation.
    const hNorm = clamp(wp.y.sub(WATER_Y).div(54.0), 0, 1);
    const midCol = mix(vec3(0.07, 0.16, 0.23), vec3(0.17, 0.34, 0.36), hNorm);
    const farCol = mix(vec3(0.14, 0.21, 0.33), vec3(0.24, 0.31, 0.44), hNorm);
    const baseCol = mix(midCol, farCol, clamp(aLayer, 0, 1));
    const rim = smoothstep(-0.35, 0.75, dot(normalize(vec3(wp.x, 0, wp.z)), L)).mul(
      mix(float(0.3), float(0.18), aLayer),
    );
    const dayLit = baseCol
      .mul(mix(float(1.0), float(0.32), uNight))
      .add(uSunCol.mul(rim).mul(float(1).sub(uNight)));

    // Atmospheric perspective: distant ridges melt into the horizon mist, thicker in rain.
    const distHaze = smoothstep(115.0, 355.0, dist);
    const layerHaze = aLayer.mul(0.22);
    const baseMist = float(1)
      .sub(smoothstep(0.0, 11.0, max(wp.y.sub(WATER_Y), 0)))
      .mul(0.38);
    const rainHaze = uRain.mul(0.28);
    const haze = clamp(distHaze.mul(0.68).add(layerHaze).add(baseMist).add(rainHaze), 0, 0.94);

    return vec4(mix(dayLit, uSkyHorizon, haze), 1.0);
  })();

  const islandMesh = new THREE.Mesh(islandGeo, islandMat);
  islandMesh.name = 'bay-islands';
  islandMesh.castShadow = false;
  islandMesh.receiveShadow = false;
  scene.add(islandMesh);

  // ---- 5. Dynamic Rain Particles (reusing engine's WeatherSystem)
  const weather = new WeatherSystem(scene, phone ? 220 : 520, 0);
  weather.setDensity(1);

  // Working temporaries (allocation-free update loop)
  const lighting = coastLighting();
  const { sunDir, sunColor: sunCol, skyHorizon: horizonCol, skyZenith: zenithCol } = lighting;
  const celestial = new Array<number>(9);
  let simTime = 0;

  // Apply initial sunset state immediately so frame 0 looks crisp.
  const applyState = (dt: number, hour: number, rain: number): void => {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    const r = Math.max(0, Math.min(1, rain));
    simTime += safeDt;

    lighting.update(hour, r);
    const { night, wind } = lighting;
    const cloudCov = 0.45 + r * 0.35;

    uTime.value = simTime;
    uRain.value = r;
    uNight.value = night;
    uMoon.value.copy(lighting.moonDir);
    uMoonPower.value = lighting.moonPower;
    equatorialToWorld(40, hour * 15, celestial);
    uWind.value = wind;
    uCloudCover.value = cloudCov;
    uWaveScale.value = gerstnerWaveScale(wind);
    uSunDir.value.copy(sunDir);
    uSunCol.value.copy(sunCol);
    uSkyHorizon.value.copy(horizonCol);
    uSkyZenith.value.copy(zenithCol);

    // Keep physical atmosphere dome centered on the camera inside far = 500.
    atmosphere.skyMesh.position.copy(camera.position);
    stars.position.copy(camera.position);
    planets.position.copy(camera.position);
    comets.position.copy(camera.position);
    meteors.position.copy(camera.position);
    cloudMesh.position.copy(camera.position);

    atmosphere.update({
      dt: safeDt,
      time: simTime,
      sunDir,
      night,
      nightSky: {
        sunDir,
        night,
        time: simTime,
        moonDir: lighting.moonDir,
        phaseAngle: 11,
        celestial,
        moonScale: 4,
        starBrightness: 1.18,
      },
      mode: 'physical (Hillaire)',
      rayleighSpace: 'LMS',
      weatherMode: 'Manual',
      manualRain: r,
      manualWind: wind,
      manualCloudCov: cloudCov,
      manualCloudType: 0.55 + r * 0.3,
      manualSnow: 0,
      aerosol: 1.05 + r * 0.45,
      underwater: 0,
      autoExposureOn: false,
      manualExposure: 1,
    });

    // Update rain particle field around camera.
    weather.drive({ rain: r, snow: 0, wetness: r, cover: 0 });
    weather.update(safeDt, camera.position, 1.8 + r * 2.4, 0.6 + r * 0.8, { night });
  };

  applyState(0, 18.0, 0);

  return {
    lighting,
    setRainDensity(share) {
      weather.setDensity(share);
    },
    update(dt: number, hour: number, rain: number): void {
      applyState(dt, hour, rain);
    },
    dispose(): void {
      atmosphere.skyMesh.removeFromParent();
      atmosphere.dispose();
      cloudMesh.removeFromParent();
      cloudGeo.dispose();
      field.dispose();
      volume?.dispose();
      cloudMat.dispose();
      oceanMesh.removeFromParent();
      oceanGeo.dispose();
      oceanMat.dispose();
      islandMesh.removeFromParent();
      islandGeo.dispose();
      islandMat.dispose();
      weather.dispose();
    },
  };
}
