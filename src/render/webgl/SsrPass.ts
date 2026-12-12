/**
 * Screen-Space Wet & Glossy Reflections (`SsrPass`) for Fresnel Engine:
 *  - Marches view-space reflected rays directly against the hardware `DepthTexture` + HDR color buffer
 *  - Targets upward-facing surfaces (wet streets, plazas, puddles, lakes) weighted by Fresnel grazing factor
 *    and configurable `wetness` (`0..1`), with smooth edge fading and zero extra scene passes!
 */
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const SSR_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform mat4 uInvProj;
uniform mat4 uProj;
uniform vec3 uUpView;
uniform float uStrength;
uniform float uMaxDist;
varying vec2 vUv;

vec3 viewPosAt(vec2 uv) {
  float d = texture2D(tDepth, uv).r;
  vec4 ndc = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec4 vp = uInvProj * ndc;
  return vp.xyz / max(vp.w, 1e-5);
}

void main() {
  vec4 base = texture2D(tDiffuse, vUv);
  if (uStrength <= 0.005) {
    gl_FragColor = base;
    return;
  }

  float rawD = texture2D(tDepth, vUv).r;
  if (rawD >= 0.9997) {
    gl_FragColor = base;
    return;
  }

  vec3 P = viewPosAt(vUv);
  float dist = -P.z;
  if (dist > 85.0) {
    gl_FragColor = base;
    return;
  }

  vec3 pR = viewPosAt(vUv + vec2(uTexel.x, 0.0));
  vec3 pL = viewPosAt(vUv - vec2(uTexel.x, 0.0));
  vec3 pU = viewPosAt(vUv + vec2(0.0, uTexel.y));
  vec3 pD = viewPosAt(vUv - vec2(0.0, uTexel.y));
  vec3 dx = abs(pR.z - P.z) < abs(P.z - pL.z) ? (pR - P) : (P - pL);
  vec3 dy = abs(pU.z - P.z) < abs(P.z - pD.z) ? (pU - P) : (P - pD);
  vec3 N = normalize(cross(dx, dy));

  // Only reflect on mostly-horizontal wet surfaces (roads, plazas, lake water)
  float upMask = smoothstep(0.76, 0.96, dot(N, uUpView));
  if (upMask <= 0.005) {
    gl_FragColor = base;
    return;
  }

  vec3 V = normalize(P);
  vec3 R = reflect(V, N);
  if (R.z > 0.15) {
    gl_FragColor = base;
    return;
  }

  // Fresnel grazing weight (brighter at shallow angles, subtle looking straight down)
  float ndotv = clamp(dot(N, -V), 0.0, 1.0);
  float fresnel = 0.12 + 0.88 * pow(1.0 - ndotv, 4.0);

  // Linear + binary-refined view-space raymarch (18 steps)
  const int STEPS = 18;
  float stepLen = uMaxDist / float(STEPS);
  vec3 hitCol = vec3(0.0);
  float hitWeight = 0.0;
  vec3 prevP = P;

  for (int i = 1; i <= STEPS; i++) {
    float t = (float(i) - 0.35) * stepLen * (0.45 + 0.08 * float(i));
    vec3 sp = P + R * t;
    vec4 clip = uProj * vec4(sp, 1.0);
    if (clip.w <= 0.05) break;
    vec2 suv = (clip.xy / clip.w) * 0.5 + 0.5;
    if (suv.x < 0.005 || suv.x > 0.995 || suv.y < 0.005 || suv.y > 0.995) break;

    float sdRaw = texture2D(tDepth, suv).r;
    if (sdRaw >= 0.9997) {
      prevP = sp;
      continue;
    }
    vec3 surfP = viewPosAt(suv);
    float diff = sp.z - surfP.z; // negative when ray went behind surface
    float thickness = 0.35 + 0.04 * abs(sp.z);
    if (diff < 0.0 && diff > -thickness) {
      // One midpoint refinement for crisp reflections
      vec3 mid = 0.5 * (prevP + sp);
      vec4 mc = uProj * vec4(mid, 1.0);
      vec2 muv = clamp((mc.xy / max(mc.w, 1e-4)) * 0.5 + 0.5, 0.0, 1.0);
      vec3 mSurf = viewPosAt(muv);
      vec2 finalUv = (mid.z - mSurf.z < 0.0) ? muv : suv;

      vec2 edge = smoothstep(0.0, 0.12, finalUv) * (1.0 - smoothstep(0.88, 1.0, finalUv));
      float distFade = 1.0 - smoothstep(uMaxDist * 0.55, uMaxDist, t);
      hitCol = texture2D(tDiffuse, finalUv).rgb;
      hitWeight = edge.x * edge.y * distFade;
      break;
    }
    prevP = sp;
  }

  float reflAmt = clamp(hitWeight * fresnel * upMask * uStrength, 0.0, 0.72);
  // Subtle additive-preserving blend so neon lights pop on wet dark asphalt!
  vec3 outCol = mix(base.rgb, max(base.rgb, hitCol * 0.92), reflAmt);
  gl_FragColor = vec4(outCol, base.a);
}`;

export class SsrPass extends Pass {
  private readonly mat: THREE.ShaderMaterial;
  private readonly fsQuad = new FullScreenQuad();
  private readonly invProj = new THREE.Matrix4();
  private readonly upView = new THREE.Vector3(0, 1, 0);

  /** Reflection strength (`0` = off, `0.2..0.75` = wet asphalt / mirror puddles). */
  strength = 0;
  maxDistance = 26;
  depthTexture: THREE.DepthTexture | null = null;

  constructor(width: number, height: number, private readonly camera: THREE.PerspectiveCamera) {
    super();
    this.needsSwap = true;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: SSR_FRAG,
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: null },
        uTexel: { value: new THREE.Vector2(1 / Math.max(1, width), 1 / Math.max(1, height)) },
        uInvProj: { value: this.invProj },
        uProj: { value: camera.projectionMatrix },
        uUpView: { value: this.upView },
        uStrength: { value: 0 },
        uMaxDist: { value: this.maxDistance },
      },
      depthTest: false,
      depthWrite: false,
    });
  }

  override setSize(width: number, height: number): void {
    (this.mat.uniforms.uTexel.value as THREE.Vector2).set(1 / Math.max(1, width), 1 / Math.max(1, height));
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    this.invProj.copy(this.camera.projectionMatrix).invert();
    this.upView.set(0, 1, 0).transformDirection(this.camera.matrixWorldInverse).normalize();

    this.mat.uniforms.tDiffuse.value = readBuffer.texture;
    this.mat.uniforms.tDepth.value = this.depthTexture;
    this.mat.uniforms.uProj.value = this.camera.projectionMatrix;
    this.mat.uniforms.uStrength.value = this.depthTexture ? this.strength : 0;
    this.mat.uniforms.uMaxDist.value = this.maxDistance;

    this.fsQuad.material = this.mat;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.fsQuad.render(renderer);
  }

  override dispose(): void {
    this.mat.dispose();
    this.fsQuad.dispose();
  }
}
