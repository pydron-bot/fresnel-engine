/**
 * Global Illumination Suite: SH L2 Irradiance Probe Grid + Chebyshev Leak Prevention + Half-Res SSGI Pass
 * (`src/render/webgl/gi.ts`) for Fresnel Engine (`v3.5.0`):
 *  - `IrradianceProbeGrid`: 3D volume of 9-band SH L2 irradiance probes with trilinear interpolation
 *    and Chebyshev depth/variance visibility weighting (prevents indirect light leaking through walls!)
 *  - `SsgiPass`: Half-resolution Screen-Space Global Illumination pass that traces multi-direction
 *    indirect diffuse color bounces from the HDR scene buffer + hardware DepthTexture!
 */
import * as THREE from 'three';

/** Evaluate 9-coefficient Spherical Harmonics (L0, L1, L2) irradiance for a unit normal. */
export function evaluateShL2(coeffs: readonly [number, number, number][], nx: number, ny: number, nz: number): THREE.Color {
  const b0 = 0.282095;
  const b1 = 0.488603 * ny;
  const b2 = 0.488603 * nz;
  const b3 = 0.488603 * nx;
  const b4 = 1.092548 * nx * ny;
  const b5 = 1.092548 * ny * nz;
  const b6 = 0.315392 * (3 * nz * nz - 1);
  const b7 = 1.092548 * nx * nz;
  const b8 = 0.546274 * (nx * nx - ny * ny);
  const basis = [b0, b1, b2, b3, b4, b5, b6, b7, b8];
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < 9 && i < coeffs.length; i++) {
    r += coeffs[i][0] * basis[i];
    g += coeffs[i][1] * basis[i];
    b += coeffs[i][2] * basis[i];
  }
  return new THREE.Color(Math.max(0, r), Math.max(0, g), Math.max(0, b));
}

/** Chebyshev upper-bound visibility factor (DDGI leak prevention across thin walls). */
export function chebyshevVisibility(dist: number, meanDist: number, meanDistSq: number): number {
  if (dist <= meanDist) return 1.0;
  const variance = Math.max(0.002, meanDistSq - meanDist * meanDist);
  const diff = dist - meanDist;
  const p = variance / (variance + diff * diff);
  return Math.max(0.05, Math.min(1.0, p * p * p));
}

export interface IrradianceProbe {
  x: number;
  y: number;
  z: number;
  /** 9 SH L2 RGB coefficients. */
  sh: [number, number, number][];
  /** Mean radial distance & squared distance for Chebyshev wall-leak suppression. */
  meanDist: number;
  meanDistSq: number;
}

export class IrradianceProbeGrid {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly min: THREE.Vector3;
  readonly max: THREE.Vector3;
  readonly probes: IrradianceProbe[] = [];

  constructor(opts: {
    min?: THREE.Vector3;
    max?: THREE.Vector3;
    nx?: number;
    ny?: number;
    nz?: number;
  } = {}) {
    this.min = (opts.min ?? new THREE.Vector3(-40, 1, -40)).clone();
    this.max = (opts.max ?? new THREE.Vector3(40, 15, 40)).clone();
    this.nx = Math.max(2, opts.nx ?? 5);
    this.ny = Math.max(2, opts.ny ?? 2);
    this.nz = Math.max(2, opts.nz ?? 5);

    for (let iz = 0; iz < this.nz; iz++) {
      const fz = iz / (this.nz - 1);
      for (let iy = 0; iy < this.ny; iy++) {
        const fy = iy / (this.ny - 1);
        for (let ix = 0; ix < this.nx; ix++) {
          const fx = ix / (this.nx - 1);
          this.probes.push({
            x: THREE.MathUtils.lerp(this.min.x, this.max.x, fx),
            y: THREE.MathUtils.lerp(this.min.y, this.max.y, fy),
            z: THREE.MathUtils.lerp(this.min.z, this.max.z, fz),
            sh: Array.from({ length: 9 }, () => [0, 0, 0] as [number, number, number]),
            meanDist: 12,
            meanDistSq: 150,
          });
        }
      }
    }
  }

  /** Bake directional sky + ground + optional local bounce into all probes in the 3D volume. */
  bakeProcedural(
    skyColor: THREE.Color,
    groundColor: THREE.Color,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    occlusionProbe?: (x: number, y: number, z: number) => { meanDist: number; meanDistSq: number },
  ): void {
    const s = sunDir.clone().normalize();
    for (const p of this.probes) {
      if (occlusionProbe) {
        const occ = occlusionProbe(p.x, p.y, p.z);
        p.meanDist = occ.meanDist;
        p.meanDistSq = occ.meanDistSq;
      }
      // L0 ambient average
      p.sh[0] = [
        (skyColor.r + groundColor.r) * 1.45 + sunColor.r * 0.25,
        (skyColor.g + groundColor.g) * 1.45 + sunColor.g * 0.25,
        (skyColor.b + groundColor.b) * 1.45 + sunColor.b * 0.25,
      ];
      // L1 Y (sky vs ground bounce) + sun direction
      p.sh[1] = [
        (skyColor.r - groundColor.r) * 0.85 + sunColor.r * s.y * 0.55,
        (skyColor.g - groundColor.g) * 0.85 + sunColor.g * s.y * 0.55,
        (skyColor.b - groundColor.b) * 0.85 + sunColor.b * s.y * 0.55,
      ];
      p.sh[2] = [sunColor.r * s.z * 0.45, sunColor.g * s.z * 0.45, sunColor.b * s.z * 0.45];
      p.sh[3] = [sunColor.r * s.x * 0.45, sunColor.g * s.x * 0.45, sunColor.b * s.x * 0.45];
      for (let k = 4; k < 9; k++) p.sh[k] = [0, 0, 0];
    }
  }

  private getProbe(ix: number, iy: number, iz: number): IrradianceProbe {
    const cx = THREE.MathUtils.clamp(ix, 0, this.nx - 1);
    const cy = THREE.MathUtils.clamp(iy, 0, this.ny - 1);
    const cz = THREE.MathUtils.clamp(iz, 0, this.nz - 1);
    return this.probes[(cz * this.ny + cy) * this.nx + cx];
  }

  /** Sample trilinearly interpolated SH L2 irradiance with Chebyshev visibility weighting! */
  sample(pos: THREE.Vector3, normal: THREE.Vector3): THREE.Color {
    const gx = THREE.MathUtils.clamp((pos.x - this.min.x) / Math.max(1e-4, this.max.x - this.min.x), 0, 1) * (this.nx - 1);
    const gy = THREE.MathUtils.clamp((pos.y - this.min.y) / Math.max(1e-4, this.max.y - this.min.y), 0, 1) * (this.ny - 1);
    const gz = THREE.MathUtils.clamp((pos.z - this.min.z) / Math.max(1e-4, this.max.z - this.min.z), 0, 1) * (this.nz - 1);

    const x0 = Math.floor(gx), y0 = Math.floor(gy), z0 = Math.floor(gz);
    const tx = gx - x0, ty = gy - y0, tz = gz - z0;
    let r = 0, g = 0, b = 0, wSum = 0;

    for (let dz = 0; dz <= 1; dz++) {
      for (let dy = 0; dy <= 1; dy++) {
        for (let dx = 0; dx <= 1; dx++) {
          const p = this.getProbe(x0 + dx, y0 + dy, z0 + dz);
          const triW = (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty) * (dz ? tz : 1 - tz);
          const dist = Math.hypot(pos.x - p.x, pos.y - p.y, pos.z - p.z);
          const cheb = chebyshevVisibility(dist, p.meanDist, p.meanDistSq);
          const w = Math.max(1e-4, triW * cheb);
          const col = evaluateShL2(p.sh, normal.x, normal.y, normal.z);
          r += col.r * w;
          g += col.g * w;
          b += col.b * w;
          wSum += w;
        }
      }
    }
    return new THREE.Color(r / wSum, g / wSum, b / wSum);
  }
}

/**
 * Half-Resolution Screen-Space Global Illumination Pass (`SsgiPass`):
 *  - Traces 6 radial screen-space indirect bounce rays per half-res pixel over the HDR color + depth buffer
 *  - Composites smooth indirect color bleeding onto `outTarget` (zero feedback loops!)
 */
export class SsgiPass {
  strength = 0.45;
  radiusPx = 28;
  private readonly rt: THREE.WebGLRenderTarget;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly giMat: THREE.ShaderMaterial;
  private readonly compMat: THREE.ShaderMaterial;
  private readonly quad: THREE.Mesh;

  constructor(width = 640, height = 360) {
    this.rt = new THREE.WebGLRenderTarget(Math.max(1, width >> 1), Math.max(1, height >> 1), {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
    });

    this.giMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene: { value: null },
        tDepth: { value: null },
        uTexel: { value: new THREE.Vector2(1 / width, 1 / height) },
        uRadius: { value: this.radiusPx },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tScene;
        uniform sampler2D tDepth;
        uniform vec2 uTexel;
        uniform float uRadius;
        varying vec2 vUv;
        void main() {
          float d0 = texture2D(tDepth, vUv).r;
          if (d0 >= 0.9999) { gl_FragColor = vec4(0.0); return; }
          vec3 bounce = vec3(0.0);
          float wSum = 0.0;
          float hash = fract(sin(dot(vUv, vec2(12.9898, 78.233))) * 43758.5453) * 6.28318;
          for (int i = 0; i < 6; i++) {
            float a = hash + float(i) * 1.0471975;
            vec2 dir = vec2(cos(a), sin(a)) * uTexel * uRadius;
            for (int s = 1; s <= 2; s++) {
              vec2 suv = clamp(vUv + dir * (float(s) * 0.5), vec2(0.002), vec2(0.998));
              float ds = texture2D(tDepth, suv).r;
              float dz = abs(ds - d0);
              float w = exp(-dz * 180.0) * (1.0 - float(s) * 0.25);
              vec3 c = texture2D(tScene, suv).rgb;
              bounce += min(c, vec3(3.0)) * w;
              wSum += w;
            }
          }
          gl_FragColor = vec4(bounce / max(1.0, wSum), 1.0);
        }
      `,
    });

    this.compMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene: { value: null },
        tGi: { value: this.rt.texture },
        uStrength: { value: this.strength },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tScene;
        uniform sampler2D tGi;
        uniform float uStrength;
        varying vec2 vUv;
        void main() {
          vec4 base = texture2D(tScene, vUv);
          vec3 gi = texture2D(tGi, vUv).rgb;
          gl_FragColor = vec4(base.rgb + gi * uStrength * 0.28, base.a);
        }
      `,
    });

    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.giMat);
    this.quadScene.add(this.quad);
  }

  setSize(width: number, height: number): void {
    this.rt.setSize(Math.max(1, width >> 1), Math.max(1, height >> 1));
    this.giMat.uniforms.uTexel.value.set(1 / Math.max(1, width), 1 / Math.max(1, height));
  }

  render(
    renderer: THREE.WebGLRenderer,
    sceneColor: THREE.Texture,
    depthTex: THREE.DepthTexture,
    outTarget: THREE.WebGLRenderTarget | null,
  ): void {
    this.giMat.uniforms.tScene.value = sceneColor;
    this.giMat.uniforms.tDepth.value = depthTex;
    this.giMat.uniforms.uRadius.value = this.radiusPx;
    this.quad.material = this.giMat;
    renderer.setRenderTarget(this.rt);
    renderer.render(this.quadScene, this.quadCam);

    this.compMat.uniforms.tScene.value = sceneColor;
    this.compMat.uniforms.uStrength.value = this.strength;
    this.quad.material = this.compMat;
    renderer.setRenderTarget(outTarget);
    renderer.render(this.quadScene, this.quadCam);
  }

  dispose(): void {
    this.rt.dispose();
    this.giMat.dispose();
    this.compMat.dispose();
    this.quad.geometry.dispose();
  }
}
