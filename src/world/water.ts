/**
 * Reusable Multi-Wave Gerstner Water Surface (`WaterSurface`):
 *  - 6 directional Gerstner waves evaluated identically on GPU (vertex + normal) & CPU (`waveHeightAt`)
 *  - Fresnel sky reflections, Beer-Lambert depth tinting, shoreline foam & sparkling solar glints
 */
import * as THREE from 'three';

interface WaveSpec {
  dx: number;
  dz: number;
  amp: number;
  freq: number;
  speed: number;
}

const WAVES: WaveSpec[] = [
  { dx: 0.88, dz: 0.47, amp: 0.11, freq: 0.24, speed: 1.45 },
  { dx: -0.52, dz: 0.85, amp: 0.08, freq: 0.36, speed: 1.75 },
  { dx: 0.34, dz: -0.94, amp: 0.055, freq: 0.58, speed: 2.1 },
  { dx: -0.91, dz: -0.41, amp: 0.038, freq: 0.86, speed: 2.55 },
  { dx: 0.71, dz: 0.70, amp: 0.022, freq: 1.35, speed: 3.1 },
  { dx: -0.25, dz: 0.97, amp: 0.015, freq: 1.95, speed: 3.6 },
];

export interface WaterOptions {
  size?: number;
  segments?: number;
  waterLevel?: number;
  center?: [number, number];
}

export class WaterSurface {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly waterLevel: number;

  constructor(scene: THREE.Scene, opts: WaterOptions = {}) {
    const size = opts.size ?? 220;
    const segs = opts.segments ?? 128;
    this.waterLevel = opts.waterLevel ?? 0;
    const [cx, cz] = opts.center ?? [0, 0];

    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: {
        uTime: { value: 0 },
        uWind: { value: 0.85 },
        uSunDir: { value: new THREE.Vector3(0.4, 0.4, 0.8) },
        uSunCol: { value: new THREE.Color(0xffe0b0) },
        uSkyZenith: { value: new THREE.Color(0x2856b0) },
        uSkyHorizon: { value: new THREE.Color(0xd2e4f8) },
        uFogColor: { value: new THREE.Color(0x9ab0c8) },
        uFogDensity: { value: 0.0028 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uWind;
        varying vec3 vWorldPos;
        varying vec3 vWorldN;
        varying float vCrest;

        vec4 evalWaves(vec2 p, float t, float wScale) {
          float y = 0.0;
          vec2 grad = vec2(0.0);
          float crest = 0.0;
          ${WAVES.map((w, i) => `
          {
            float ph${i} = dot(p, vec2(${w.dx.toFixed(4)}, ${w.dz.toFixed(4)})) * ${w.freq.toFixed(4)} + t * ${w.speed.toFixed(4)};
            float a${i} = ${w.amp.toFixed(4)} * wScale;
            float s${i} = sin(ph${i});
            float c${i} = cos(ph${i});
            y += a${i} * s${i};
            grad += vec2(${w.dx.toFixed(4)}, ${w.dz.toFixed(4)}) * (a${i} * ${w.freq.toFixed(4)} * c${i});
            crest += max(0.0, s${i}) * a${i};
          }`).join('')}
          return vec4(y, grad.x, grad.y, crest);
        }

        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          float wScale = 0.45 + 0.65 * clamp(uWind, 0.0, 2.0);
          vec4 wv = evalWaves(wp.xz, uTime, wScale);
          wp.y += wv.x;
          vWorldPos = wp.xyz;
          vWorldN = normalize(vec3(-wv.y, 1.0, -wv.z));
          vCrest = wv.w;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uSunDir, uSunCol, uSkyZenith, uSkyHorizon, uFogColor;
        uniform float uFogDensity;
        varying vec3 vWorldPos;
        varying vec3 vWorldN;
        varying float vCrest;

        void main() {
          vec3 V = normalize(cameraPosition - vWorldPos);
          // High-frequency micro capillary normal ripple
          vec2 capUv = vWorldPos.xz * 2.4;
          vec2 micro = vec2(
            sin(capUv.x + uTime * 2.3) * cos(capUv.y * 1.1 - uTime * 1.7),
            cos(capUv.x * 1.2 - uTime * 1.9) * sin(capUv.y + uTime * 2.1)
          ) * 0.045;
          vec3 N = normalize(vWorldN + vec3(micro.x, 0.0, micro.y));
          float ndv = clamp(dot(N, V), 0.0, 1.0);
          float fres = 0.03 + 0.97 * pow(1.0 - ndv, 4.5);

          vec3 R = reflect(-V, N);
          vec3 skyRefl = mix(uSkyHorizon, uSkyZenith, pow(clamp(R.y, 0.0, 1.0), 0.55));
          vec3 deepCol = vec3(0.025, 0.095, 0.13);
          vec3 shallowTint = vec3(0.05, 0.24, 0.27);
          vec3 L = normalize(uSunDir);
          float sss = pow(max(dot(V, -L + N * 0.35), 0.0), 4.0) * max(L.y, 0.0) * 0.35;
          vec3 waterCol = mix(deepCol + shallowTint * (0.25 + sss), skyRefl, fres);

          // Crisp GGX-like sun sparkle
          vec3 H = normalize(V + L);
          float spec = pow(max(dot(N, H), 0.0), 180.0) * max(L.y, 0.0) * 3.8;
          waterCol += uSunCol * spec;

          // Crest whitecap foam
          float foam = smoothstep(0.14, 0.26, vCrest);
          waterCol = mix(waterCol, vec3(0.92, 0.95, 0.98), foam * 0.55);

          // Exponential distance fog matching SkyAtmosphere
          float dist = length(cameraPosition - vWorldPos);
          float fogF = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
          waterCol = mix(waterCol, uFogColor, clamp(fogF, 0.0, 1.0));

          gl_FragColor = vec4(waterCol, mix(0.86, 0.98, fres));
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.set(cx, this.waterLevel, cz);
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);
  }

  /** Evaluate exact wave height at world (x, z) on CPU for buoyancy / wakes. */
  waveHeightAt(x: number, z: number, time: number, wind = 0.85): number {
    const wScale = 0.45 + 0.65 * THREE.MathUtils.clamp(wind, 0, 2);
    let y = this.waterLevel;
    for (let i = 0; i < WAVES.length; i++) {
      const w = WAVES[i];
      y += w.amp * wScale * Math.sin((x * w.dx + z * w.dz) * w.freq + time * w.speed);
    }
    return y;
  }

  update(
    time: number,
    wind: number,
    sunDir: THREE.Vector3,
    sunCol: THREE.Color,
    skyZenith: THREE.Color,
    skyHorizon: THREE.Color,
    fog: THREE.FogExp2,
  ): void {
    const u = this.material.uniforms;
    u.uTime.value = time;
    u.uWind.value = wind;
    u.uSunDir.value.copy(sunDir);
    u.uSunCol.value.copy(sunCol);
    u.uSkyZenith.value.copy(skyZenith);
    u.uSkyHorizon.value.copy(skyHorizon);
    u.uFogColor.value.copy(fog.color);
    u.uFogDensity.value = fog.density;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
