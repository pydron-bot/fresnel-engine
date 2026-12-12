/**
 * Reusable Physical Day/Sunset/Night Sky Atmosphere & Time-of-Day PMREM IBL (`SkyAtmosphere`).
 * Drives sky dome Rayleigh/Mie scattering, sun/moon directional light, hemisphere fill, exponential fog,
 * and automatic Day / Sunset / Night PMREM reflection environment swapping.
 */
import * as THREE from 'three';
import { bakeProceduralSkyIbl } from '../render/webgl/skyIbl';

export interface SkyAtmosphereOptions {
  /** Initial hour of day in [0, 24) (default 17.3 golden hour). */
  hour?: number;
  /** Shadow map resolution (default 2048). */
  shadowMapSize?: number;
  /** Camera-centered shadow frustum half-width in meters (default 58). */
  shadowHalfSpan?: number;
}

export class SkyAtmosphere {
  hour: number;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly fog: THREE.FogExp2;
  readonly dome: THREE.Mesh;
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

  constructor(
    private readonly scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    opts: SkyAtmosphereOptions = {},
  ) {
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

          // Layered sunlit procedural cumulus & cirrus clouds projected onto sky dome!
          if (d.y > 0.025) {
            vec2 uv = d.xz / (d.y + 0.18) * 1.15 + vec2(uTime * 0.008, uTime * 0.003);
            float base = cloudFbm(uv);
            float detail = cloudFbm(uv * 2.6 + vec2(4.2, -1.9));
            float cov = smoothstep(0.46, 0.76, base * 0.78 + detail * 0.28);
            // Directional sun-facing self-shadowing across cloud deck
            float litSample = cloudFbm(uv + sDir.xz * 0.24);
            float sunLit = clamp(0.45 + (base - litSample) * 2.2 + pow(sd, 5.0) * 0.45, 0.15, 1.35);
            vec3 cloudShadow = mix(uZenith * 0.78, uHorizon * 0.85, 0.45);
            vec3 cloudLight = mix(vec3(0.98, 0.99, 1.0), uSunCol * 1.18, 0.48);
            vec3 cloudCol = mix(cloudShadow, cloudLight, clamp(sunLit, 0.0, 1.0));
            cloudCol *= (1.0 - uNight * 0.82);
            float horizonFade = smoothstep(0.025, 0.16, d.y);
            sky = mix(sky, cloudCol, cov * horizonFade * (0.86 - uNight * 0.35));
          }

          // Crisp starfield at night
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
    this.dome.renderOrder = -1000;
    scene.add(this.dome);

    this.bakeEnvironments(renderer);
    this.update(new THREE.Vector3());
  }

  bakeEnvironments(renderer: THREE.WebGLRenderer): void {
    this.envDay?.dispose();
    this.envSunset?.dispose();
    this.envNight?.dispose();
    this.envDay = bakeProceduralSkyIbl(renderer, {
      zenith: 0x366fd0, horizon: 0xd6ebff, ground: 0x2f342a,
      keyColor: 0xfff4de, keyDir: [0.5, 0.72, 0.48],
    });
    this.envSunset = bakeProceduralSkyIbl(renderer, {
      zenith: 0x263464, horizon: 0xf48b58, ground: 0x231d1b,
      keyColor: 0xffb36a, keyDir: [-0.72, 0.22, 0.65],
      accents: [{ color: 0xff7090, dir: [0.5, 0.28, -0.7], intensity: 1.8 }],
    });
    this.envNight = bakeProceduralSkyIbl(renderer, {
      zenith: 0x091026, horizon: 0x1a284c, ground: 0x0b0e14,
      keyColor: 0x8db4ff, keyDir: [0.4, 0.68, -0.6],
      accents: [{ color: 0x4aa8ff, dir: [-0.6, 0.25, 0.6], intensity: 1.6 }],
    });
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

    // Physical sky & sun palette interpolation (deeper daylight zenith & crisp atmospheric perspective!)
    this.skyZenith.setHex(0x1b529e).lerp(new THREE.Color(0x212c5e), dusk).lerp(new THREE.Color(0x060b1c), this.night);
    this.skyHorizon.setHex(0xbcd8f4).lerp(new THREE.Color(0xf48b56), dusk).lerp(new THREE.Color(0x14203b), this.night);
    this.sunColor.setHex(0xfff3dc).lerp(new THREE.Color(0xff9244), dusk).lerp(new THREE.Color(0x7ea6e8), this.night);

    this.sun.color.copy(this.sunColor);
    this.sun.intensity = THREE.MathUtils.lerp(3.45, 0.68, this.night) * (1 - dusk * 0.15);
    this.hemi.color.copy(this.skyHorizon).lerp(this.skyZenith, 0.5);
    this.hemi.groundColor.setHex(0x3a372f).lerp(new THREE.Color(0x0d121a), this.night);
    this.hemi.intensity = THREE.MathUtils.lerp(0.68, 0.34, this.night);

    this.fog.color.copy(this.skyHorizon);
    // Clear, crisp daylight visibility (0.00145) deepening naturally at dusk & night!
    this.fog.density = THREE.MathUtils.lerp(0.00145, 0.0028, this.night) + dusk * 0.00055;
    this.domeMat.uniforms.uNight.value = this.night;
    this.domeMat.uniforms.uTime.value = typeof performance !== 'undefined' ? performance.now() * 0.001 : 0;
    this.dome.position.copy(cameraPos);

    // Swap PMREM environment cleanly across Day / Sunset / Night
    const nextSlot: 'day' | 'sunset' | 'night' = this.night > 0.65 ? 'night' : dusk > 0.35 ? 'sunset' : 'day';
    if (nextSlot !== this.envSlot) {
      this.envSlot = nextSlot;
      this.scene.environment = nextSlot === 'night' ? this.envNight : nextSlot === 'sunset' ? this.envSunset : this.envDay;
    }
    this.scene.environmentIntensity = THREE.MathUtils.lerp(1.0, 0.65, this.night);

    // Camera-centered texel-snapped directional shadow frustum (zero shadow swimming!)
    const lightDir = this.night > 0.55 ? this.sunDir.clone().set(0.35, 0.72, -0.58).normalize() : this.sunDir;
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
    this.scene.remove(this.dome, this.sun, this.sun.target, this.hemi);
    this.dome.geometry.dispose();
    this.domeMat.dispose();
    this.envDay?.dispose();
    this.envSunset?.dispose();
    this.envNight?.dispose();
  }
}
