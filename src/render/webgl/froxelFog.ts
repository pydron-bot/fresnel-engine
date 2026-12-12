/**
 * 3D Froxel Volumetric Fog (`src/render/webgl/froxelFog.ts`) for Fresnel Engine (`v3.7.0`):
 *  - Cornette-Shanks anisotropic scattering phase function (smoothly improves on Henyey-Greenstein)
 *  - Frustum-aligned exponential height-fog raymarching / depth-slice integration with Beer-Lambert
 *    transmittance & directional sun in-scattering!
 */
import * as THREE from 'three';

/** Physically normalized Cornette-Shanks phase function `P(cosTheta, g)`. */
export function cornetteShanksPhase(cosTheta: number, g = 0.62): number {
  const g2 = g * g;
  const num = 3 * (1 - g2) * (1 + cosTheta * cosTheta);
  const den = 8 * Math.PI * (2 + g2) * Math.pow(Math.max(1e-4, 1 + g2 - 2 * g * cosTheta), 1.5);
  return num / den;
}

export interface FroxelFogOptions {
  density?: number;
  heightFalloff?: number;
  baseHeight?: number;
  anisotropy?: number;
  maxDistance?: number;
  slices?: number;
  fogColor?: THREE.ColorRepresentation;
  sunColor?: THREE.ColorRepresentation;
}

/** Frustum-slice Volumetric Froxel Fog Pass (`FroxelFogPass`). */
export class FroxelFogPass {
  density: number;
  heightFalloff: number;
  baseHeight: number;
  anisotropy: number;
  maxDistance: number;
  readonly fogColor: THREE.Color;
  readonly sunColor: THREE.Color;
  readonly material: THREE.ShaderMaterial;

  private readonly quadScene = new THREE.Scene();
  private readonly quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh;
  private readonly invProj = new THREE.Matrix4();

  constructor(opts: FroxelFogOptions = {}) {
    this.density = opts.density ?? 0.014;
    this.heightFalloff = opts.heightFalloff ?? 0.09;
    this.baseHeight = opts.baseHeight ?? 0;
    this.anisotropy = opts.anisotropy ?? 0.65;
    this.maxDistance = opts.maxDistance ?? 140;
    this.fogColor = new THREE.Color(opts.fogColor ?? 0x8db2cf);
    this.sunColor = new THREE.Color(opts.sunColor ?? 0xffdfb2);
    const slices = Math.max(8, Math.min(32, Math.round(opts.slices ?? 16)));

    this.material = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: null },
        tDepth: { value: null },
        uInvProj: { value: new THREE.Matrix4() },
        uCamMatrixWorld: { value: new THREE.Matrix4() },
        uCamPos: { value: new THREE.Vector3() },
        uSunDir: { value: new THREE.Vector3(0.45, 0.5, 0.6).normalize() },
        uFogColor: { value: this.fogColor },
        uSunColor: { value: this.sunColor },
        uDensity: { value: this.density },
        uHeightFalloff: { value: this.heightFalloff },
        uBaseHeight: { value: this.baseHeight },
        uAnisotropy: { value: this.anisotropy },
        uMaxDist: { value: this.maxDistance },
        uTime: { value: 0 },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tColor;
        uniform sampler2D tDepth;
        uniform mat4 uInvProj;
        uniform mat4 uCamMatrixWorld;
        uniform vec3 uCamPos;
        uniform vec3 uSunDir;
        uniform vec3 uFogColor;
        uniform vec3 uSunColor;
        uniform float uDensity;
        uniform float uHeightFalloff;
        uniform float uBaseHeight;
        uniform float uAnisotropy;
        uniform float uMaxDist;
        uniform float uTime;
        varying vec2 vUv;

        float cornetteShanks(float mu, float g) {
          float g2 = g * g;
          return (3.0 * (1.0 - g2) * (1.0 + mu * mu)) /
                 (25.132741 * (2.0 + g2) * pow(max(1e-4, 1.0 + g2 - 2.0 * g * mu), 1.5));
        }

        void main() {
          vec4 base = texture2D(tColor, vUv);
          float rawDepth = texture2D(tDepth, vUv).r;
          vec4 clip = vec4(vUv * 2.0 - 1.0, rawDepth * 2.0 - 1.0, 1.0);
          vec4 viewPos = uInvProj * clip;
          viewPos /= max(1e-5, viewPos.w);
          vec3 worldPt = (uCamMatrixWorld * viewPos).xyz;
          vec3 ray = worldPt - uCamPos;
          float totalDist = rawDepth >= 0.9999 ? uMaxDist : min(uMaxDist, length(ray));
          vec3 rd = normalize(ray);

          float mu = dot(rd, normalize(uSunDir));
          float phase = cornetteShanks(mu, uAnisotropy);
          float jitter = fract(sin(dot(vUv, vec2(12.9898, 78.233)) + uTime) * 43758.5453);

          vec3 scatter = vec3(0.0);
          float transmittance = 1.0;
          const int SLICES = ${slices};
          float dt = totalDist / float(SLICES);

          for (int i = 0; i < SLICES; i++) {
            float t = (float(i) + jitter) * dt;
            vec3 p = uCamPos + rd * t;
            float h = max(0.0, p.y - uBaseHeight);
            float wisp = 0.8 + 0.25 * sin(p.x * 0.08 + uTime * 0.25) * cos(p.z * 0.07 - uTime * 0.18);
            float sigma = uDensity * exp(-h * uHeightFalloff) * wisp;
            float sliceT = exp(-sigma * dt);
            vec3 inScatter = uFogColor * 0.55 + uSunColor * (phase * 4.5);
            scatter += transmittance * inScatter * (1.0 - sliceT);
            transmittance *= sliceT;
            if (transmittance < 0.02) break;
          }

          gl_FragColor = vec4(base.rgb * transmittance + scatter, base.a);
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
    sunDir: THREE.Vector3,
    time: number,
    outTarget: THREE.WebGLRenderTarget | null,
  ): void {
    this.invProj.copy(camera.projectionMatrix).invert();
    this.material.uniforms.tColor.value = sceneColor;
    this.material.uniforms.tDepth.value = depthTex;
    this.material.uniforms.uInvProj.value.copy(this.invProj);
    this.material.uniforms.uCamMatrixWorld.value.copy(camera.matrixWorld);
    this.material.uniforms.uCamPos.value.copy(camera.position);
    this.material.uniforms.uSunDir.value.copy(sunDir).normalize();
    this.material.uniforms.uDensity.value = this.density;
    this.material.uniforms.uHeightFalloff.value = this.heightFalloff;
    this.material.uniforms.uBaseHeight.value = this.baseHeight;
    this.material.uniforms.uAnisotropy.value = this.anisotropy;
    this.material.uniforms.uMaxDist.value = this.maxDistance;
    this.material.uniforms.uTime.value = time;

    renderer.setRenderTarget(outTarget);
    renderer.render(this.quadScene, this.quadCam);
  }

  dispose(): void {
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}
