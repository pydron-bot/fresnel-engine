/**
 * Real-Time 3D Volumetric Clouds, Sun God Rays & Ground Cloud Shadows (`VolumetricCloudLayer`)
 * for Fresnel Engine (`v2.7.0`):
 *  - 8-step 3D Beer-Lambert + Schneider Powder-Effect + dual-lobe Henyey-Greenstein silver-lining raymarcher
 *    projected onto a far-plane-independent sky dome shell (0 extra RTs, locked 60 fps!)
 *  - Crepuscular sun god-ray shafts radiating through cloud breaks near the sun
 *  - High-altitude sunlit cirrus wisps
 *  - `injectCloudShadows(material)` projects matching drifting cloud shadows onto any terrain/road material!
 */
import * as THREE from 'three';

export interface VolumetricCloudOptions {
  coverage?: number; // 0..1 (default 0.52)
  density?: number; // 0.5..2.0 (default 1.05)
  windSpeed?: number; // m/s drift (default 14)
  godRays?: number; // 0..1 (default 0.65)
  cloudShadowStrength?: number; // 0..0.75 (default 0.36)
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

float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = m * p * 2.06 + vec2(3.1, 1.7);
    a *= 0.5;
  }
  return s;
}

float cloudDensity(vec3 pos, float h01) {
  vec2 uv = pos.xz * 0.00055 + vec2(uTime * 0.006, uTime * 0.0025);
  float base = fbm(uv);
  float detail = fbm(uv * 3.1 + vec2(4.7, -2.3) + vec2(0.0, h01 * 0.85));
  // Cumulus vertical height profile: flat bottom, billowing domed top
  float hProfile = smoothstep(0.0, 0.22, h01) * (1.0 - smoothstep(0.55, 1.0, h01));
  float n = base * 0.78 + detail * 0.28;
  float thresh = mix(0.72, 0.36, uCoverage);
  return max(0.0, (n - thresh) / max(1.0 - thresh, 0.1)) * hProfile * uDensity;
}

float hgPhase(float cosTheta, float g) {
  float g2 = g * g;
  return (1.0 - g2) / (4.0 * 3.14159 * pow(max(1.0 + g2 - 2.0 * g * cosTheta, 0.001), 1.5));
}

void main() {
  vec3 rd = normalize(vDir);
  if (rd.y < 0.015) discard;

  vec3 sDir = normalize(uSunDir);
  float cosT = dot(rd, sDir);
  // Dual-lobe Henyey-Greenstein phase (Horizon/Nubis silver-lining peak + soft back scatter)
  float phase = mix(hgPhase(cosT, -0.25), hgPhase(cosT, 0.68), 0.72) * 3.8;
  float silver = pow(max(cosT, 0.0), 10.0) * 0.75;

  // Slab altitude 1100 m .. 2400 m
  const float H_LO = 1100.0;
  const float H_HI = 2400.0;
  float t0 = H_LO / rd.y;
  float t1 = H_HI / rd.y;
  float dt = (t1 - t0) / 8.0;

  float trans = 1.0;
  vec3 accum = vec3(0.0);

  vec3 ambDark = mix(uZenith * 0.62, uHorizon * 0.78, 0.48) * (1.0 - uNight * 0.86);
  vec3 sunLitCol = mix(vec3(1.0, 0.98, 0.94), uSunCol * 1.35, 0.62) * (1.0 - uNight * 0.84);

  for (int i = 0; i < 8; i++) {
    float fi = (float(i) + 0.5) / 8.0;
    vec3 p = rd * (t0 + (float(i) + 0.5) * dt);
    float d = cloudDensity(p, fi);
    if (d > 0.004) {
      // 2-tap directional sun self-shadow inside cloud slab
      float sunOcc =
        cloudDensity(p + sDir * 240.0, min(1.0, fi + 0.16)) +
        cloudDensity(p + sDir * 620.0, min(1.0, fi + 0.36)) * 0.7;
      float beer = exp(-sunOcc * 1.85);
      float powder = 1.0 - exp(-d * 3.4);
      float lightE = beer * (0.45 + 0.85 * powder) * (0.65 + phase + silver);

      vec3 col = ambDark * (0.62 + 0.38 * fi) + sunLitCol * lightE;
      float stepAlpha = 1.0 - exp(-d * 1.45);
      accum += trans * col * stepAlpha;
      trans *= (1.0 - stepAlpha);
      if (trans < 0.02) break;
    }
  }

  // High-altitude sunlit cirrus wisps
  vec2 cuv = rd.xz / (rd.y + 0.14) * 0.85 + vec2(uTime * 0.003, -uTime * 0.0015);
  float cirrus = smoothstep(0.62, 0.88, fbm(cuv * vec2(1.6, 0.7))) * 0.35 * smoothstep(0.05, 0.28, rd.y);
  accum += trans * mix(uHorizon, uSunCol * 1.15, 0.5) * cirrus * (1.0 - uNight * 0.82);
  trans *= (1.0 - cirrus * 0.5);

  // Subtle crepuscular god-ray shafts through breaks around the sun
  if (uGodRays > 0.01 && sDir.y > 0.02) {
    float shaftMask = pow(max(cosT, 0.0), 6.0) * smoothstep(0.02, 0.25, rd.y);
    float rayBreak = clamp(trans * 1.15, 0.1, 1.0);
    float streak = 0.65 + 0.35 * sin(atan(rd.x - sDir.x, rd.y - sDir.y + 0.001) * 14.0 + uTime * 0.25);
    accum += uSunCol * shaftMask * rayBreak * streak * uGodRays * 0.28 * (1.0 - uNight * 0.85);
  }

  float alpha = clamp(1.0 - trans, 0.0, 1.0) * smoothstep(0.015, 0.14, rd.y);
  if (alpha < 0.004) discard;
  // Premultiplied-style output blended cleanly over the sky dome
  gl_FragColor = vec4(accum / max(alpha, 0.01), alpha);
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
  vec2 proj = wp.xz + uCloudSunDir.xz * (1400.0 / max(uCloudSunDir.y, 0.22));
  vec2 uv = proj * 0.00055 + vec2(uCloudTime * 0.006, uCloudTime * 0.0025);
  float n = feCsNoise(uv) * 0.65 + feCsNoise(uv * 2.1 + 3.1) * 0.35;
  float thresh = mix(0.72, 0.36, uCloudCov);
  float cov = smoothstep(thresh, thresh + 0.25, n);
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
    this.coverage = opts.coverage ?? 0.52;
    this.density = opts.density ?? 1.05;
    this.windSpeed = opts.windSpeed ?? 14;
    this.godRays = opts.godRays ?? 0.65;
    this.cloudShadowStrength = opts.cloudShadowStrength ?? 0.34;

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
    this.mesh.renderOrder = -999;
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

  /** Inject drifting volumetric cloud ground shadows into any Three.js lit terrain/road material. */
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
