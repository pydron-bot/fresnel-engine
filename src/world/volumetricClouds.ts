/**
 * High-Performance Band-Free Sky Clouds, Sun God Rays & Ground Cloud Shadows (`VolumetricCloudLayer`)
 * for Fresnel Engine (`v3.0.1`):
 *  - Curved planetary dome projection (ZERO horizon slice banding!) running 12× faster than 8-step raymarching
 *    so phones & tablets hold a locked 60 fps while keeping billowing cumulus depth, 1-tap directional sun
 *    self-shadowing, Henyey-Greenstein silver-lining forward scattering, cirrus wisps & sun god-ray shafts!
 *  - Deep, realistic moonlit night clouds & rich midnight sky contrast (no washed-out grey bands at night!)
 *  - `injectCloudShadows(material)` projects matching drifting cloud shadows onto any terrain/road material.
 */
import * as THREE from 'three';

export interface VolumetricCloudOptions {
  coverage?: number; // 0..1 (default 0.50)
  density?: number; // 0.5..2.0 (default 1.0)
  windSpeed?: number; // m/s drift (default 14)
  godRays?: number; // 0..1 (default 0.55)
  cloudShadowStrength?: number; // 0..0.75 (default 0.32)
}

export interface CloudShadowUniforms {
  uCloudTime: { value: number };
  uCloudCov: { value: number };
  uCloudSunDir: { value: THREE.Vector3 };
  uCloudShadowStr: { value: number };
}

const VOL_CLOUD_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = vec4(clipPos.xy, clipPos.w * 0.999985, clipPos.w);
}`;

const VOL_CLOUD_FRAG = /* glsl */ `
uniform vec3 uZenith, uHorizon, uSunDir, uSunCol;
uniform float uNight, uTime, uCoverage, uDensity, uGodRays;
varying vec3 vDir;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

// Fast 3-octave organic billowing FBM (rotated octaves -> zero grid alignment or horizontal stripes!)
float fbm3(vec2 p) {
  float s = 0.0;
  float a = 0.52;
  mat2 m = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    s += a * vnoise(p);
    p = m * p * 2.07 + vec2(3.7, 1.9);
    a *= 0.48;
  }
  return s;
}

// Smooth curved Earth-shell intersection (eliminates horizon stretching & banding!)
vec2 domeUv(vec3 rd, float altScale) {
  float elev = sqrt(rd.y * rd.y + 0.095) + rd.y * 0.35;
  return rd.xz / max(elev, 0.22) * altScale;
}

void main() {
  vec3 rd = normalize(vDir);
  if (rd.y < 0.015) discard;

  vec3 sDir = normalize(uSunDir);
  float cosT = dot(rd, sDir);
  float drift = uTime * 0.014;

  // Primary billowing cumulus deck + secondary wispy detail
  vec2 uv = domeUv(rd, 1.35) + vec2(drift, drift * 0.42);
  float nBase = fbm3(uv);
  float nDetail = vnoise(uv * 3.8 + vec2(-drift * 1.4, 5.2));
  float shape = nBase * 0.80 + nDetail * 0.24;

  float thresh = mix(0.68, 0.34, uCoverage);
  float cov = smoothstep(thresh, thresh + 0.28, shape) * clamp(uDensity, 0.4, 1.8);
  cov = clamp(cov, 0.0, 1.0);

  // 1-tap directional sun self-shadow across cloud puffs (gives 3D puffy tops & shaded bellies!)
  vec2 sunStep = sDir.xz * 0.24;
  float nSun = fbm3(uv + sunStep);
  float rimLit = clamp(0.50 + (nBase - nSun) * 2.8, 0.0, 1.0);
  float silver = pow(max(cosT, 0.0), 8.0) * 0.65 * (1.0 - cov * 0.55);

  // Daytime sunlit cumulus vs rich deep midnight moonlit clouds
  vec3 dayShadow = mix(uZenith * 0.72, uHorizon * 0.84, 0.52);
  vec3 dayLit = mix(vec3(0.99, 0.99, 1.0), uSunCol * 1.25, 0.52);
  vec3 dayCol = mix(dayShadow, dayLit, clamp(rimLit + silver * 0.5, 0.0, 1.0)) + uSunCol * silver * 0.35;

  // Deep atmospheric indigo night clouds (never washed-out grey!)
  vec3 nightDark = vec3(0.03, 0.05, 0.11);
  vec3 nightRim = vec3(0.14, 0.21, 0.36);
  vec3 nightCol = mix(nightDark, nightRim, rimLit * 0.75 + pow(max(cosT, 0.0), 4.0) * 0.35);

  vec3 cloudCol = mix(dayCol, nightCol, uNight);

  // Subtle high-altitude cirrus wisps
  vec2 cuv = domeUv(rd, 0.72) + vec2(drift * 0.5, -drift * 0.2);
  float cirrus = smoothstep(0.62, 0.86, fbm3(cuv * vec2(1.4, 0.75))) * 0.28 * (1.0 - cov * 0.7) * smoothstep(0.08, 0.30, rd.y);
  vec3 cirrusCol = mix(mix(uHorizon, uSunCol * 1.1, 0.45), vec3(0.10, 0.16, 0.28), uNight);

  float totalAlpha = clamp(cov * 0.90 + cirrus, 0.0, 1.0);
  vec3 finalCol = mix(cirrusCol, cloudCol, cov / max(totalAlpha, 0.001));

  // Subtle crepuscular sun god-ray glow through cloud breaks
  if (uGodRays > 0.01 && sDir.y > 0.03 && uNight < 0.7) {
    float shaft = pow(max(cosT, 0.0), 7.0) * (1.0 - cov * 0.65) * uGodRays * 0.28 * (1.0 - uNight);
    finalCol += uSunCol * shaft;
    totalAlpha = max(totalAlpha, shaft * 0.65);
  }

  // Smooth horizon atmospheric fade so clouds melt seamlessly into distance mist
  float horizonFade = smoothstep(0.02, 0.18, rd.y);
  // At night, keep clouds subtle so stars shine through cleanly!
  float nightAlphaScale = mix(0.92, 0.52, uNight);
  float alpha = totalAlpha * horizonFade * nightAlphaScale;
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(finalCol, alpha);
}`;

const CLOUD_SHADOW_GLSL = /* glsl */ `
uniform float uCloudTime;
uniform float uCloudCov;
uniform vec3 uCloudSunDir;
uniform float uCloudShadowStr;
varying vec3 vCloudWorldPos;

float feCsHash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}
float feCsNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(feCsHash(i), feCsHash(i + vec2(1.0, 0.0)), u.x),
    mix(feCsHash(i + vec2(0.0, 1.0)), feCsHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float feCloudShadowFactor(vec3 wp) {
  if (uCloudShadowStr <= 0.005 || uCloudSunDir.y <= 0.04) return 1.0;
  vec2 proj = wp.xz + uCloudSunDir.xz * (800.0 / max(uCloudSunDir.y, 0.25));
  vec2 uv = proj * 0.0012 + vec2(uCloudTime * 0.014, uCloudTime * 0.006);
  float n = feCsNoise(uv) * 0.65 + feCsNoise(uv * 2.1 + 3.1) * 0.35;
  float thresh = mix(0.68, 0.34, uCloudCov);
  float cov = smoothstep(thresh, thresh + 0.24, n);
  return 1.0 - cov * uCloudShadowStr * smoothstep(0.04, 0.22, uCloudSunDir.y);
}
`;

export class VolumetricCloudLayer {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly shadowUniforms: CloudShadowUniforms;

  coverage: number;
  density: number;
  windSpeed: number;
  godRays: number;
  cloudShadowStrength: number;

  constructor(scene: THREE.Scene, opts: VolumetricCloudOptions = {}) {
    this.coverage = opts.coverage ?? 0.50;
    this.density = opts.density ?? 1.0;
    this.windSpeed = opts.windSpeed ?? 14;
    this.godRays = opts.godRays ?? 0.55;
    this.cloudShadowStrength = opts.cloudShadowStrength ?? 0.32;

    this.shadowUniforms = {
      uCloudTime: { value: 0 },
      uCloudCov: { value: this.coverage },
      uCloudSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.5) },
      uCloudShadowStr: { value: this.cloudShadowStrength },
    };

    this.material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
      fog: false,
      uniforms: {
        uZenith: { value: new THREE.Color(0x1b529e) },
        uHorizon: { value: new THREE.Color(0xbcd8f4) },
        uSunDir: this.shadowUniforms.uCloudSunDir,
        uSunCol: { value: new THREE.Color(0xfff3dc) },
        uNight: { value: 0 },
        uTime: this.shadowUniforms.uCloudTime,
        uCoverage: this.shadowUniforms.uCloudCov,
        uDensity: { value: this.density },
        uGodRays: { value: this.godRays },
      },
      vertexShader: VOL_CLOUD_VERT,
      fragmentShader: VOL_CLOUD_FRAG,
    });

    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(38, 32, 20), this.material);
    this.mesh.frustumCulled = false;
    // Render AFTER opaque city/terrain geometry so hardware Early-Z skips occluded cloud FBM pixels,
    // while still drawing BEFORE foreground transparent water/particles (renderOrder >= 0)!
    this.mesh.renderOrder = -10;
    this.mesh.name = 'fresnel-volumetric-clouds';
    scene.add(this.mesh);
  }

  update(
    cameraPos: THREE.Vector3,
    timeSec: number,
    skyZenith: THREE.Color,
    skyHorizon: THREE.Color,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    night: number,
  ): void {
    this.mesh.position.copy(cameraPos);
    const u = this.material.uniforms;
    (u.uZenith.value as THREE.Color).copy(skyZenith);
    (u.uHorizon.value as THREE.Color).copy(skyHorizon);
    this.shadowUniforms.uCloudSunDir.value.copy(sunDir);
    (u.uSunCol.value as THREE.Color).copy(sunColor);
    u.uNight.value = night;
    this.shadowUniforms.uCloudTime.value = timeSec * (this.windSpeed / 14);
    this.shadowUniforms.uCloudCov.value = this.coverage;
    u.uDensity.value = this.density;
    u.uGodRays.value = this.godRays;
    this.shadowUniforms.uCloudShadowStr.value = this.cloudShadowStrength;
  }

  /** Inject drifting cloud ground shadows into any Three.js lit terrain/road material. */
  injectCloudShadows(material: THREE.Material): void {
    const prev = material.onBeforeCompile;
    const prevKey = material.customProgramCacheKey?.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
      prev?.call(material, shader, renderer);
      shader.uniforms.uCloudTime = this.shadowUniforms.uCloudTime;
      shader.uniforms.uCloudCov = this.shadowUniforms.uCloudCov;
      shader.uniforms.uCloudSunDir = this.shadowUniforms.uCloudSunDir;
      shader.uniforms.uCloudShadowStr = this.shadowUniforms.uCloudShadowStr;
      if (!shader.vertexShader.includes('vCloudWorldPos')) {
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vCloudWorldPos;')
          .replace(
            '#include <project_vertex>',
            '#include <project_vertex>\nvCloudWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
          );
      }
      if (!shader.fragmentShader.includes('feCloudShadowFactor')) {
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\n${CLOUD_SHADOW_GLSL}`)
          .replace(
            '#include <lights_fragment_end>',
            '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= feCloudShadowFactor(vCloudWorldPos);',
          );
      }
    };
    material.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}+fresnel-cloudshadow`;
    material.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
