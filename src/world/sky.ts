/**
 * Reusable Physical Day/Sunset/Night Sky Atmosphere & Time-of-Day PMREM IBL (`SkyAtmosphere`).
 * Drives sky dome Rayleigh/Mie scattering, sun/moon directional light, hemisphere fill, exponential fog,
 * and automatic Day / Sunset / Night PMREM reflection environment swapping.
 */
import * as THREE from 'three';
import { bakeProceduralSkyIbl } from '../render/webgl/skyIbl';
import { VolumetricCloudLayer, type VolumetricCloudOptions } from './volumetricClouds';

export interface SkyAtmosphereOptions {
  /** Initial hour of day in [0, 24) (default 17.3 golden hour). */
  hour?: number;
  /** Shadow map resolution (default 2048). */
  shadowMapSize?: number;
  /** Camera-centered shadow frustum half-width in meters (default 58). */
  shadowHalfSpan?: number;
  /** Enable 3D raymarched volumetric clouds + sun god rays (default `true`). */
  volumetricClouds?: boolean | VolumetricCloudOptions;
}

export class SkyAtmosphere {
  hour: number;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly fog: THREE.FogExp2;
  readonly dome: THREE.Mesh;
  readonly clouds: VolumetricCloudLayer | null;
  readonly sunDir = new THREE.Vector3(0.4, 0.4, 0.8);
  readonly sunColor = new THREE.Color(0xffdfa8);
  readonly skyHorizon = new THREE.Color(0xe6a87a);
  readonly skyZenith = new THREE.Color(0x284b8a);
  night = 0;

  private readonly shadowHalfSpan: number;
  private readonly domeMat: THREE.ShaderMaterial;
  private envDay: THREE.Texture | null = null;
  private envSunset: THREE.Texture | null = null;
  private envNight: THREE.Texture | null = null;
  private envSlot: 'day' | 'sunset' | 'night' | '' = '';
  private readonly rendererRef: THREE.WebGLRenderer;
  // Zero-GC scratch colors & vectors for per-frame SkyAtmosphere.update()
  private readonly cZenithDusk = new THREE.Color(0x212c5e);
  private readonly cZenithNight = new THREE.Color(0x040714);
  private readonly cHorizDusk = new THREE.Color(0xf48b56);
  private readonly cHorizNight = new THREE.Color(0x0f1a33);
  private readonly cSunDusk = new THREE.Color(0xff9244);
  private readonly cSunNight = new THREE.Color(0x7ea6e8);
  private readonly cGroundNight = new THREE.Color(0x0d121a);
  private readonly tmpLightDir = new THREE.Vector3();

  constructor(
    private readonly scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    opts: SkyAtmosphereOptions = {},
  ) {
    this.rendererRef = renderer;
    this.hour = opts.hour ?? 17.3;
    this.shadowHalfSpan = opts.shadowHalfSpan ?? 58;

    this.hemi = new THREE.HemisphereLight(0x8fb5ff, 0x3b352c, 0.65);
    scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xffe0b2, 2.8);
    this.sun.castShadow = (opts.shadowMapSize ?? 2048) > 0;
    const sz = Math.max(512, opts.shadowMapSize ?? 2048);
    this.sun.shadow.mapSize.set(sz, sz);
    const sc = this.sun.shadow.camera;
    sc.left = -this.shadowHalfSpan;
    sc.right = this.shadowHalfSpan;
    sc.top = this.shadowHalfSpan;
    sc.bottom = -this.shadowHalfSpan;
    sc.near = 2;
    sc.far = 260;
    sc.updateProjectionMatrix();
    this.sun.shadow.bias = -0.00045;
    this.sun.shadow.normalBias = 0.035;
    scene.add(this.sun, this.sun.target);

    this.fog = new THREE.FogExp2(0x9ab0c8, 0.0028);
    scene.fog = this.fog;

    this.domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      depthFunc: THREE.LessEqualDepth,
      fog: false,
      uniforms: {
        uZenith: { value: this.skyZenith },
        uHorizon: { value: this.skyHorizon },
        uSunDir: { value: this.sunDir },
        uSunCol: { value: this.sunColor },
        uNight: { value: 0 },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          vec4 clipPos = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_Position = vec4(clipPos.xy, clipPos.w * 0.99999, clipPos.w);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith, uHorizon, uSunDir, uSunCol;
        uniform float uNight, uTime;
        varying vec3 vDir;
        float hash31(vec3 p) {
          p = fract(p * vec3(0.1031, 0.1030, 0.0973));
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }
        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        float cloudFbm(vec2 p) {
          float s = 0.0;
          float a = 0.5;
          mat2 m = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            s += a * vnoise(p);
            p = m * p * 2.08 + vec2(1.7, 3.1);
            a *= 0.5;
          }
          return s;
        }
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 sky = mix(uHorizon, uZenith, pow(h, 0.56));
          // Mie forward-scattering solar glow + crisp limb-darkened sun disc
          vec3 sDir = normalize(uSunDir);
          float sd = max(dot(d, sDir), 0.0);
          float mie = pow(sd, 9.0) * 0.42 + pow(sd, 64.0) * 0.85;
          float disc = smoothstep(0.9991, 0.99965, sd) * 7.5;
          sky += uSunCol * (mie + disc) * (1.0 - uNight * 0.72);

          // Crisp starfield at night (volumetric clouds & sun shafts render in VolumetricCloudLayer!)
          if (uNight > 0.15 && d.y > 0.04) {
            vec3 sc = floor(d * 260.0);
            float st = smoothstep(0.9965, 0.9998, hash31(sc)) * smoothstep(0.04, 0.28, d.y);
            sky += vec3(0.82, 0.9, 1.0) * st * uNight * 2.2;
          }
          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(40, 32, 20), this.domeMat);
    this.dome.frustumCulled = false;
    // Render AFTER opaque city/terrain geometry so hardware Early-Z skips occluded sky pixels!
    this.dome.renderOrder = 500;
    scene.add(this.dome);

    if (opts.volumetricClouds !== false) {
      const cOpts = typeof opts.volumetricClouds === 'object' ? opts.volumetricClouds : {};
      this.clouds = new VolumetricCloudLayer(scene, cOpts);
    } else {
      this.clouds = null;
    }

    // Lazy-bake PMREM IBL on demand in update() instead of stalling startup with 3 synchronous bakes!
    this.update(new THREE.Vector3());
  }

  private getOrBakeEnv(slot: 'day' | 'sunset' | 'night'): THREE.Texture {
    if (slot === 'day') {
      if (!this.envDay) {
        this.envDay = bakeProceduralSkyIbl(this.rendererRef, {
          zenith: 0x366fd0, horizon: 0xd6ebff, ground: 0x2f342a,
          keyColor: 0xfff4de, keyDir: [0.5, 0.72, 0.48],
        });
      }
      return this.envDay;
    }
    if (slot === 'sunset') {
      if (!this.envSunset) {
        this.envSunset = bakeProceduralSkyIbl(this.rendererRef, {
          zenith: 0x263464, horizon: 0xf48b58, ground: 0x231d1b,
          keyColor: 0xffb36a, keyDir: [-0.72, 0.22, 0.65],
          accents: [{ color: 0xff7090, dir: [0.5, 0.28, -0.7], intensity: 1.8 }],
        });
      }
      return this.envSunset;
    }
    if (!this.envNight) {
      this.envNight = bakeProceduralSkyIbl(this.rendererRef, {
        zenith: 0x091026, horizon: 0x1a284c, ground: 0x0b0e14,
        keyColor: 0x8db4ff, keyDir: [0.4, 0.68, -0.6],
        accents: [{ color: 0x4aa8ff, dir: [-0.6, 0.25, 0.6], intensity: 1.6 }],
      });
    }
    return this.envNight;
  }

  bakeEnvironments(_renderer?: THREE.WebGLRenderer): void {
    this.envDay?.dispose();
    this.envSunset?.dispose();
    this.envNight?.dispose();
    this.envDay = null;
    this.envSunset = null;
    this.envNight = null;
    this.envSlot = '';
  }

  setShadowMapSize(size: number): void {
    this.sun.castShadow = size > 0;
    if (size > 0 && this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
  }

  /** Advance lighting, sky dome, PMREM IBL & camera-centered texel-snapped shadow frustum. */
  update(cameraPos: THREE.Vector3): void {
    const angle = ((this.hour - 6) / 24) * Math.PI * 2;
    const elev = Math.sin(angle);
    const azim = Math.cos(angle);
    this.sunDir.set(azim * 0.82, Math.max(-0.4, elev), 0.56).normalize();
    this.night = THREE.MathUtils.smoothstep(-elev, -0.05, 0.16);
    const dusk = Math.max(0, 1 - Math.abs(elev - 0.12) / 0.24) * (1 - this.night * 0.6);

    // Physical sky & sun palette interpolation (zero-GC scratch colors!)
    this.skyZenith.setHex(0x1b529e).lerp(this.cZenithDusk, dusk).lerp(this.cZenithNight, this.night);
    this.skyHorizon.setHex(0xbcd8f4).lerp(this.cHorizDusk, dusk).lerp(this.cHorizNight, this.night);
    this.sunColor.setHex(0xfff3dc).lerp(this.cSunDusk, dusk).lerp(this.cSunNight, this.night);

    this.sun.color.copy(this.sunColor);
    this.sun.intensity = THREE.MathUtils.lerp(3.45, 0.68, this.night) * (1 - dusk * 0.15);
    this.hemi.color.copy(this.skyHorizon).lerp(this.skyZenith, 0.5);
    this.hemi.groundColor.setHex(0x3a372f).lerp(this.cGroundNight, this.night);
    this.hemi.intensity = THREE.MathUtils.lerp(0.68, 0.34, this.night);

    this.fog.color.copy(this.skyHorizon);
    // Clear, crisp daylight visibility (0.00145) deepening naturally at dusk & night!
    this.fog.density = THREE.MathUtils.lerp(0.00145, 0.0028, this.night) + dusk * 0.00055;
    this.domeMat.uniforms.uNight.value = this.night;
    const nowSec = typeof performance !== 'undefined' ? performance.now() * 0.001 : 0;
    this.domeMat.uniforms.uTime.value = nowSec;
    this.dome.position.copy(cameraPos);
    this.clouds?.update(cameraPos, nowSec, this.skyZenith, this.skyHorizon, this.sunDir, this.sunColor, this.night);

    // Swap PMREM environment cleanly across Day / Sunset / Night (lazy-baked on first visit!)
    const nextSlot: 'day' | 'sunset' | 'night' = this.night > 0.65 ? 'night' : dusk > 0.35 ? 'sunset' : 'day';
    if (nextSlot !== this.envSlot) {
      this.envSlot = nextSlot;
      this.scene.environment = this.getOrBakeEnv(nextSlot);
    }
    this.scene.environmentIntensity = THREE.MathUtils.lerp(1.0, 0.65, this.night);

    // Camera-centered texel-snapped directional shadow frustum (zero shadow swimming & zero GC!)
    const lightDir =
      this.night > 0.55
        ? this.tmpLightDir.set(0.35, 0.72, -0.58).normalize()
        : this.tmpLightDir.copy(this.sunDir);
    const mapSz = Math.max(512, this.sun.shadow.mapSize.x);
    const texel = (this.shadowHalfSpan * 2) / mapSz;
    const sx = Math.round(cameraPos.x / texel) * texel;
    const sz = Math.round(cameraPos.z / texel) * texel;
    this.sun.target.position.set(sx, 0, sz);
    this.sun.position.set(sx + lightDir.x * 115, Math.max(22, lightDir.y * 115), sz + lightDir.z * 115);
    this.sun.target.updateMatrixWorld();
    this.sun.updateMatrixWorld();
  }

  dispose(): void {
    this.clouds?.dispose();
    this.scene.remove(this.dome, this.sun, this.sun.target, this.hemi);
    this.dome.geometry.dispose();
    this.domeMat.dispose();
    this.envDay?.dispose();
    this.envSunset?.dispose();
    this.envNight?.dispose();
  }
}
