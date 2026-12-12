/**
 * Advanced Water & Underwater Optics Suite (`src/world/advancedWater.ts`) for Fresnel Engine (`v3.6.0`):
 *  - `CrestWaveField`: 4-cascade Gerstner/spectral wave displacement + analytical normal + foam metric,
 *    plus GPU shader water mesh supporting interactive wake ripples, Fresnel sky reflection & crest whitecaps.
 *  - `WakeRippleSim`: 2D ping-pong damped wave-equation heightfield (`DataTexture`) for boat wakes & footsteps.
 *  - `StreamSurface`: Spline-extruded flowing stream with scrolling UV flow, shoreline rock foam & seamless
 *    alpha confluence fade where the stream meets a pond/lake.
 *  - `CAUSTICS_GLSL` + `UnderwaterPass`: Physically motivated underwater view with Beer-Lambert spectral
 *    absorption, Snell's Window (~48.6° critical angle ring), sun shafts & caustic shimmer.
 */
import * as THREE from 'three';

export interface CrestWaveCascade {
  wavelength: number;
  amplitude: number;
  steepness: number;
  speed: number;
  dirX: number;
  dirZ: number;
}

export interface CrestWaveSample {
  height: number;
  normal: THREE.Vector3;
  foam: number;
}

export const DEFAULT_CREST_CASCADES: readonly CrestWaveCascade[] = [
  { wavelength: 24.0, amplitude: 0.24, steepness: 0.35, speed: 1.35, dirX: 0.86, dirZ: 0.51 },
  { wavelength: 11.5, amplitude: 0.12, steepness: 0.38, speed: 1.75, dirX: -0.45, dirZ: 0.89 },
  { wavelength: 5.2, amplitude: 0.055, steepness: 0.42, speed: 2.15, dirX: 0.62, dirZ: -0.78 },
  { wavelength: 2.3, amplitude: 0.022, steepness: 0.45, speed: 2.6, dirX: -0.92, dirZ: -0.39 },
];

/** 4-Cascade Crest-style Gerstner wave field (CPU queryable for boats/buoyancy + GPU mesh builder). */
export class CrestWaveField {
  readonly cascades: CrestWaveCascade[];
  waterLevel: number;
  chopScale: number;

  constructor(opts: { waterLevel?: number; chopScale?: number; cascades?: CrestWaveCascade[] } = {}) {
    this.waterLevel = opts.waterLevel ?? 0;
    this.chopScale = opts.chopScale ?? 1.0;
    this.cascades = (opts.cascades ?? DEFAULT_CREST_CASCADES).map((c) => {
      const len = Math.hypot(c.dirX, c.dirZ) || 1;
      return { ...c, dirX: c.dirX / len, dirZ: c.dirZ / len };
    });
  }

  /** Analytical height, normal, and crest foam factor at world `(x, z, time)`. */
  sample(x: number, z: number, time: number, outNormal?: THREE.Vector3): CrestWaveSample {
    let h = this.waterLevel;
    let dx = 0;
    let dz = 0;
    let jacobian = 1.0;

    for (let i = 0; i < this.cascades.length; i++) {
      const c = this.cascades[i];
      const k = (Math.PI * 2) / Math.max(0.25, c.wavelength);
      const amp = c.amplitude * this.chopScale;
      const phase = k * (c.dirX * x + c.dirZ * z) - c.speed * time;
      const s = Math.sin(phase);
      const co = Math.cos(phase);
      h += amp * s;
      const slope = k * amp * co;
      dx += c.dirX * slope;
      dz += c.dirZ * slope;
      jacobian -= c.steepness * k * amp * s;
    }

    const n = (outNormal ?? new THREE.Vector3()).set(-dx, 1, -dz).normalize();
    const foam = THREE.MathUtils.clamp(1.0 - jacobian, 0, 1);
    return { height: h, normal: n, foam };
  }

  /** Build a high-detail GPU-animated Crest water mesh (DoubleSide so underside renders cleanly!). */
  createMesh(opts: {
    size?: number;
    segments?: number;
    sunDir?: THREE.Vector3;
    deepColor?: THREE.ColorRepresentation;
    shallowColor?: THREE.ColorRepresentation;
    wakeSim?: WakeRippleSim;
  } = {}): { mesh: THREE.Mesh; uniforms: Record<string, THREE.IUniform> } {
    const size = opts.size ?? 80;
    const segments = opts.segments ?? 96;
    const geo = new THREE.PlaneGeometry(size, size, segments, segments);
    geo.rotateX(-Math.PI / 2);

    const uniforms: Record<string, THREE.IUniform> = {
      uTime: { value: 0 },
      uChop: { value: this.chopScale },
      uSunDir: { value: (opts.sunDir ?? new THREE.Vector3(0.45, 0.72, 0.52)).clone().normalize() },
      uDeepColor: { value: new THREE.Color(opts.deepColor ?? 0x082a3d) },
      uShallowColor: { value: new THREE.Color(opts.shallowColor ?? 0x1b6d7a) },
      uSkyColor: { value: new THREE.Color(0x9bc8ee) },
      uWakeTex: { value: opts.wakeSim?.texture ?? null },
      uHasWake: { value: opts.wakeSim ? 1 : 0 },
      uWakeOrigin: { value: new THREE.Vector2(opts.wakeSim?.originX ?? 0, opts.wakeSim?.originZ ?? 0) },
      uWakeSize: { value: opts.wakeSim?.worldSize ?? 40 },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uChop;
        uniform sampler2D uWakeTex;
        uniform float uHasWake;
        uniform vec2 uWakeOrigin;
        uniform float uWakeSize;
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying float vFoam;

        void addWave(vec2 xz, vec2 dir, float wl, float amp, float spd, float steep,
                     inout vec3 disp, inout vec2 slope, inout float jac) {
          float k = 6.2831853 / wl;
          float a = amp * uChop;
          float ph = k * dot(dir, xz) - spd * uTime;
          float s = sin(ph);
          float c = cos(ph);
          disp.x += dir.x * (steep * a * c);
          disp.z += dir.y * (steep * a * c);
          disp.y += a * s;
          slope += dir * (k * a * c);
          jac -= steep * k * a * s;
        }

        void main() {
          vec4 wp0 = modelMatrix * vec4(position, 1.0);
          vec3 disp = vec3(0.0);
          vec2 slope = vec2(0.0);
          float jac = 1.0;
          addWave(wp0.xz, normalize(vec2(0.86, 0.51)), 24.0, 0.24, 1.35, 0.35, disp, slope, jac);
          addWave(wp0.xz, normalize(vec2(-0.45, 0.89)), 11.5, 0.12, 1.75, 0.38, disp, slope, jac);
          addWave(wp0.xz, normalize(vec2(0.62, -0.78)), 5.2, 0.055, 2.15, 0.42, disp, slope, jac);
          addWave(wp0.xz, normalize(vec2(-0.92, -0.39)), 2.3, 0.022, 2.60, 0.45, disp, slope, jac);

          if (uHasWake > 0.5) {
            vec2 wuv = (wp0.xz - uWakeOrigin) / max(1.0, uWakeSize) + 0.5;
            if (wuv.x > 0.01 && wuv.x < 0.99 && wuv.y > 0.01 && wuv.y < 0.99) {
              float wh = texture2D(uWakeTex, wuv).r;
              float whx = texture2D(uWakeTex, wuv + vec2(0.015, 0.0)).r - wh;
              float whz = texture2D(uWakeTex, wuv + vec2(0.0, 0.015)).r - wh;
              disp.y += wh * 0.45;
              slope += vec2(whx, whz) * 4.5;
              jac -= abs(wh) * 0.65;
            }
          }

          vec3 worldPos = wp0.xyz + disp;
          vWorldPos = worldPos;
          vNormal = normalize(vec3(-slope.x, 1.0, -slope.y));
          vFoam = clamp(1.0 - jac, 0.0, 1.0);
          gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir;
        uniform vec3 uDeepColor;
        uniform vec3 uShallowColor;
        uniform vec3 uSkyColor;
        uniform float uTime;
        varying vec3 vWorldPos;
        varying vec3 vNormal;
        varying float vFoam;

        void main() {
          vec3 N = normalize(vNormal);
          if (!gl_FrontFacing) N = -N;
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 L = normalize(uSunDir);

          // Micro-ripple normal perturbation
          float r1 = sin(vWorldPos.x * 4.2 + uTime * 2.1) * cos(vWorldPos.z * 3.8 - uTime * 1.7);
          float r2 = cos(vWorldPos.x * 7.5 - uTime * 2.9) * sin(vWorldPos.z * 6.9 + uTime * 2.4);
          N = normalize(N + vec3(r1 * 0.055, 0.0, r2 * 0.055));

          float ndv = max(dot(N, V), 0.001);
          float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);

          // Underside Snell's window refraction vs total internal reflection
          if (!gl_FrontFacing) {
            // Critical angle for water->air is ~48.6 deg (cos ~ 0.66)
            float snell = smoothstep(0.58, 0.72, ndv);
            vec3 insideCol = mix(uDeepColor * 0.75, uSkyColor * 1.15, snell);
            float sunGlint = pow(max(dot(reflect(-L, -N), V), 0.0), 48.0) * snell;
            gl_FragColor = vec4(insideCol + vec3(1.0, 0.94, 0.82) * sunGlint * 1.2, 0.86);
            return;
          }

          // Subsurface wave-crest scatter + specular sun path
          float sss = pow(clamp(dot(V, -L + N * 0.45), 0.0, 1.0), 3.0) * (0.35 + vFoam * 0.65);
          vec3 waterBody = mix(uDeepColor, uShallowColor, clamp(0.25 + sss * 0.85, 0.0, 1.0));
          vec3 skyRefl = mix(uSkyColor * 0.65, uSkyColor * 1.15, clamp(reflect(-V, N).y * 0.8 + 0.25, 0.0, 1.0));
          vec3 H = normalize(L + V);
          float spec = pow(max(dot(N, H), 0.0), 220.0) * 2.4;

          vec3 col = mix(waterBody, skyRefl, clamp(fresnel * 0.92, 0.0, 0.95));
          col += vec3(1.0, 0.95, 0.86) * spec;
          col = mix(col, vec3(0.92, 0.96, 0.98), smoothstep(0.32, 0.78, vFoam) * 0.78);
          float alpha = clamp(0.76 + fresnel * 0.22 + vFoam * 0.18, 0.0, 0.97);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = this.waterLevel;
    mesh.renderOrder = 3;
    return { mesh, uniforms };
  }
}

/** 2D Damped Wave-Equation Heightfield (`WakeRippleSim`) for boat wakes, ripples & splashes. */
export class WakeRippleSim {
  readonly size: number;
  readonly worldSize: number;
  originX: number;
  originZ: number;
  damping = 0.978;
  waveSpeed = 0.22;

  private curr: Float32Array;
  private prev: Float32Array;
  private next: Float32Array;
  private readonly rgba: Float32Array;
  readonly texture: THREE.DataTexture;

  constructor(opts: { gridSize?: number; worldSize?: number; originX?: number; originZ?: number } = {}) {
    this.size = Math.max(16, opts.gridSize ?? 64);
    this.worldSize = opts.worldSize ?? 40;
    this.originX = opts.originX ?? 0;
    this.originZ = opts.originZ ?? 0;
    const n = this.size * this.size;
    this.curr = new Float32Array(n);
    this.prev = new Float32Array(n);
    this.next = new Float32Array(n);
    this.rgba = new Float32Array(n * 4);
    this.texture = new THREE.DataTexture(this.rgba, this.size, this.size, THREE.RGBAFormat, THREE.FloatType);
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
  }

  /** Stamp an impulse splash/wake at world `(wx, wz)`. */
  stamp(wx: number, wz: number, radius = 1.4, strength = 0.65): void {
    const u = (wx - this.originX) / this.worldSize + 0.5;
    const v = (wz - this.originZ) / this.worldSize + 0.5;
    if (u < 0 || u > 1 || v < 0 || v > 1) return;
    const cx = u * (this.size - 1);
    const cz = v * (this.size - 1);
    const rCells = Math.max(1, (radius / this.worldSize) * this.size);
    const x0 = Math.max(1, Math.floor(cx - rCells));
    const x1 = Math.min(this.size - 2, Math.ceil(cx + rCells));
    const z0 = Math.max(1, Math.floor(cz - rCells));
    const z1 = Math.min(this.size - 2, Math.ceil(cz + rCells));
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const d = Math.hypot(x - cx, z - cz) / rCells;
        if (d >= 1) continue;
        const w = (1 - d * d) * strength;
        this.curr[z * this.size + x] = THREE.MathUtils.clamp(this.curr[z * this.size + x] + w, -2, 2);
      }
    }
  }

  /** Advance wave equation one step and sync the GPU float `DataTexture`. */
  step(): void {
    const s = this.size;
    const c2 = this.waveSpeed;
    for (let z = 1; z < s - 1; z++) {
      const row = z * s;
      for (let x = 1; x < s - 1; x++) {
        const i = row + x;
        const lap = this.curr[i - 1] + this.curr[i + 1] + this.curr[i - s] + this.curr[i + s] - 4 * this.curr[i];
        const h = (2 * this.curr[i] - this.prev[i] + c2 * lap) * this.damping;
        this.next[i] = THREE.MathUtils.clamp(h, -2, 2);
      }
    }
    const tmp = this.prev;
    this.prev = this.curr;
    this.curr = this.next;
    this.next = tmp;

    for (let i = 0; i < this.curr.length; i++) {
      const h = this.curr[i];
      this.rgba[i * 4] = h;
      this.rgba[i * 4 + 1] = h;
      this.rgba[i * 4 + 2] = h;
      this.rgba[i * 4 + 3] = 1;
    }
    this.texture.needsUpdate = true;
  }

  sampleHeight(wx: number, wz: number): number {
    const u = (wx - this.originX) / this.worldSize + 0.5;
    const v = (wz - this.originZ) / this.worldSize + 0.5;
    if (u < 0 || u > 1 || v < 0 || v > 1) return 0;
    const ix = THREE.MathUtils.clamp(Math.round(u * (this.size - 1)), 0, this.size - 1);
    const iz = THREE.MathUtils.clamp(Math.round(v * (this.size - 1)), 0, this.size - 1);
    return this.curr[iz * this.size + ix];
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/** Spline-extruded flowing stream with scrolling ripples, bank foam & seamless pond confluence fade. */
export class StreamSurface {
  readonly mesh: THREE.Mesh;
  readonly uTime = { value: 0 };

  constructor(
    points: THREE.Vector3[],
    opts: { width?: number; segments?: number; flowSpeed?: number } = {},
  ) {
    const curve = new THREE.CatmullRomCurve3(points);
    const segs = Math.max(8, opts.segments ?? 48);
    const halfW = (opts.width ?? 2.4) * 0.5;

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3();

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const p = curve.getPoint(t);
      const tan = curve.getTangent(t).normalize();
      right.crossVectors(tan, up).normalize();
      // Gently widen right at the pond confluence (t -> 1)
      const w = halfW * (1 + Math.pow(t, 3) * 0.65);
      positions.push(p.x - right.x * w, p.y, p.z - right.z * w);
      positions.push(p.x + right.x * w, p.y, p.z + right.z * w);
      uvs.push(0, t, 1, t);
      if (i < segs) {
        const a = i * 2;
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: this.uTime,
        uSpeed: { value: opts.flowSpeed ?? 1.8 },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uSpeed;
        varying vec2 vUv;
        void main() {
          float flow = vUv.y * 14.0 - uTime * uSpeed;
          float ripple = sin(flow * 2.5 + sin(vUv.x * 9.0) * 1.4) * 0.5 + 0.5;
          float edge = abs(vUv.x - 0.5) * 2.0;
          float bankFoam = smoothstep(0.62, 0.96, edge) * (0.55 + 0.45 * ripple);
          // Smoothly blend out at headwaters (v=0) and pond confluence (v=1)
          float headFade = smoothstep(0.0, 0.08, vUv.y);
          float confluenceFade = 1.0 - smoothstep(0.78, 1.0, vUv.y);
          float edgeFade = 1.0 - smoothstep(0.84, 1.0, edge);
          vec3 col = mix(vec3(0.11, 0.42, 0.48), vec3(0.86, 0.94, 0.96), clamp(bankFoam + ripple * 0.22, 0.0, 1.0));
          float alpha = headFade * confluenceFade * edgeFade * (0.68 + bankFoam * 0.25);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.renderOrder = 4;
  }

  update(dt: number): void {
    this.uTime.value += dt;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** Procedural projected underwater caustics GLSL snippet for seabed / wet rocks. */
export const CAUSTICS_GLSL = /* glsl */ `
float feWaterCaustics(vec2 xz, float t) {
  vec2 p = xz * 0.72;
  float a = sin(p.x * 2.1 + t * 1.4 + cos(p.y * 1.9 - t * 1.1));
  float b = cos(p.y * 2.4 - t * 1.6 + sin(p.x * 2.3 + t * 0.9));
  float c = sin((p.x + p.y) * 1.7 + t * 1.25);
  return pow(clamp((a * b + c) * 0.42 + 0.52, 0.0, 1.0), 4.0);
}
`;

/**
 * Full-Screen Underwater Optical Post-Pass (`UnderwaterPass`):
 *  - Activates automatically when `cameraY < waterLevel`
 *  - Applies Beer-Lambert RGB depth absorption, Snell's Window (~48.6°) sky cone overhead,
 *    volumetric sun shafts, animated caustics & gentle underwater screen refraction!
 */
export class UnderwaterPass {
  waterLevel = 0;
  readonly material: THREE.ShaderMaterial;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh;

  constructor(waterLevel = 0) {
    this.waterLevel = waterLevel;
    this.material = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: null },
        tDepth: { value: null },
        uTime: { value: 0 },
        uSubmergedDepth: { value: 0 },
        uCamPitch: { value: 0 },
        uNear: { value: 0.2 },
        uFar: { value: 250 },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tColor;
        uniform sampler2D tDepth;
        uniform float uTime;
        uniform float uSubmergedDepth;
        uniform float uCamPitch;
        uniform float uNear;
        uniform float uFar;
        varying vec2 vUv;
        ${CAUSTICS_GLSL}

        float linearizeDepth(float d) {
          float z = d * 2.0 - 1.0;
          return (2.0 * uNear * uFar) / max(1e-4, uFar + uNear - z * (uFar - uNear));
        }

        void main() {
          if (uSubmergedDepth <= 0.001) {
            gl_FragColor = texture2D(tColor, vUv);
            return;
          }
          // Gentle underwater refraction ripple
          vec2 refractUv = vUv + vec2(
            sin(vUv.y * 22.0 + uTime * 2.3),
            cos(vUv.x * 19.0 - uTime * 1.9)
          ) * 0.0022;
          vec3 sceneCol = texture2D(tColor, clamp(refractUv, 0.002, 0.998)).rgb;
          float rawD = texture2D(tDepth, clamp(refractUv, 0.002, 0.998)).r;
          float dist = min(65.0, linearizeDepth(rawD));

          // Beer-Lambert spectral absorption (red attenuates fast, cyan/teal penetrates deepest)
          vec3 sigma = vec3(0.18, 0.065, 0.042);
          vec3 absorb = exp(-sigma * (dist + uSubmergedDepth * 0.6));
          vec3 fogCol = mix(vec3(0.03, 0.24, 0.31), vec3(0.01, 0.09, 0.14), clamp(uSubmergedDepth * 0.12, 0.0, 1.0));
          vec3 col = mix(fogCol, sceneCol * absorb, clamp(exp(-dist * 0.042), 0.08, 1.0));

          // Volumetric god-ray sun shafts & subtle caustic shimmer near the top of the frame
          float ray = sin(vUv.x * 18.0 + uTime * 0.55 + vUv.y * 3.0) * 0.5 + 0.5;
          float shafts = pow(ray, 3.0) * smoothstep(0.15, 0.95, vUv.y) * exp(-uSubmergedDepth * 0.14);
          col += vec3(0.18, 0.52, 0.58) * shafts * 0.26;
          col += vec3(0.12, 0.36, 0.42) * feWaterCaustics(vUv * 8.0, uTime) * smoothstep(0.55, 0.0, vUv.y) * 0.18;

          // Snell's Window luminous sky cone when tilting camera upward (>20 deg pitch)
          float lookUp = smoothstep(0.18, 0.72, uCamPitch + (vUv.y - 0.5) * 0.65);
          float radial = length((vUv - vec2(0.5, 0.62)) * vec2(1.4, 1.0));
          float snellRing = smoothstep(0.58, 0.32, radial) * lookUp * exp(-uSubmergedDepth * 0.1);
          col = mix(col, col + vec3(0.32, 0.64, 0.74) * 0.55, snellRing);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quadScene.add(this.quad);
  }

  render(
    renderer: THREE.WebGLRenderer,
    camera: THREE.PerspectiveCamera,
    sceneColor: THREE.Texture,
    depthTex: THREE.DepthTexture,
    time: number,
    outTarget: THREE.WebGLRenderTarget | null,
  ): boolean {
    const depthBelow = this.waterLevel - camera.position.y;
    this.material.uniforms.tColor.value = sceneColor;
    this.material.uniforms.tDepth.value = depthTex;
    this.material.uniforms.uTime.value = time;
    this.material.uniforms.uSubmergedDepth.value = Math.max(0, depthBelow);
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    this.material.uniforms.uCamPitch.value = dir.y;
    this.material.uniforms.uNear.value = camera.near;
    this.material.uniforms.uFar.value = camera.far;
    renderer.setRenderTarget(outTarget);
    renderer.render(this.quadScene, this.quadCam);
    return depthBelow > 0.001;
  }

  dispose(): void {
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}
