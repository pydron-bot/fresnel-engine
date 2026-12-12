/**
 * Half-Resolution Screen-Space Wet & Glossy Reflections (`SsrPass`) for Fresnel Engine (`v3.0.1`):
 *  - Raymarches reflections at **half resolution** (4× fewer pixels -> 2–3× faster!) into a HalfFloat target,
 *    then composites bilinearly onto horizontal wet surfaces (roads, plazas, puddles, lakes)
 *  - Only active on `High` & `Ultra` tiers so mobile `Phone`/`Medium` tiers hold locked 60 fps!
 */
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const SSR_MARCH_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform mat4 uInvProj;
uniform mat4 uProj;
uniform vec3 uUpView;
uniform float uStrength;
uniform float uMaxDist;
varying vec2 vUv;

vec3 viewPosFromDepth(vec2 uv, float d) {
  vec4 ndc = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec4 vp = uInvProj * ndc;
  return vp.xyz / max(vp.w, 1e-5);
}

vec3 viewPosAt(vec2 uv) {
  return viewPosFromDepth(uv, texture2D(tDepth, uv).r);
}

void main() {
  if (uStrength <= 0.005) {
    gl_FragColor = vec4(0.0);
    return;
  }

  float rawD = texture2D(tDepth, vUv).r;
  if (rawD >= 0.9997) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec3 P = viewPosFromDepth(vUv, rawD);
  float dist = -P.z;
  if (dist > 80.0) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec3 pR = viewPosAt(vUv + vec2(uTexel.x, 0.0));
  vec3 pL = viewPosAt(vUv - vec2(uTexel.x, 0.0));
  vec3 pU = viewPosAt(vUv + vec2(0.0, uTexel.y));
  vec3 pD = viewPosAt(vUv - vec2(0.0, uTexel.y));
  vec3 dx = abs(pR.z - P.z) < abs(P.z - pL.z) ? (pR - P) : (P - pL);
  vec3 dy = abs(pU.z - P.z) < abs(P.z - pD.z) ? (pU - P) : (P - pD);
  vec3 N = normalize(cross(dx, dy));

  float upMask = smoothstep(0.78, 0.96, dot(N, uUpView));
  if (upMask <= 0.005) {
    gl_FragColor = vec4(0.0);
    return;
  }

  vec3 V = normalize(P);
  vec3 R = reflect(V, N);
  if (R.z > 0.15) {
    gl_FragColor = vec4(0.0);
    return;
  }

  float ndotv = clamp(dot(N, -V), 0.0, 1.0);
  float fresnel = 0.12 + 0.88 * pow(1.0 - ndotv, 4.0);

  // Fast 12-step quadratic march + 1 midpoint refinement (4× cheaper at half resolution!)
  const int STEPS = 12;
  float stepLen = uMaxDist / float(STEPS);
  vec3 hitCol = vec3(0.0);
  float hitWeight = 0.0;
  vec3 prevP = P;

  for (int i = 1; i <= STEPS; i++) {
    float t = (float(i) - 0.35) * stepLen * (0.42 + 0.11 * float(i));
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
    vec3 surfP = viewPosFromDepth(suv, sdRaw);
    float diff = sp.z - surfP.z;
    float thickness = 0.42 + 0.045 * abs(sp.z);
    if (diff < 0.0 && diff > -thickness) {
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

  float reflAmt = clamp(hitWeight * fresnel * upMask * uStrength, 0.0, 0.68);
  gl_FragColor = vec4(hitCol, reflAmt);
}`;

const SSR_COMP_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tSsr;
varying vec2 vUv;

void main() {
  vec4 base = texture2D(tDiffuse, vUv);
  vec4 refl = texture2D(tSsr, vUv);
  vec3 outCol = mix(base.rgb, max(base.rgb, refl.rgb * 0.92), refl.a);
  gl_FragColor = vec4(outCol, base.a);
}`;

export class SsrPass extends Pass {
  private readonly ssrRt: THREE.WebGLRenderTarget;
  private readonly marchMat: THREE.ShaderMaterial;
  private readonly compMat: THREE.ShaderMaterial;
  private readonly fsQuad = new FullScreenQuad();
  private readonly invProj = new THREE.Matrix4();
  private readonly upView = new THREE.Vector3(0, 1, 0);

  strength = 0;
  maxDistance = 26;
  depthTexture: THREE.DepthTexture | null = null;

  constructor(width: number, height: number, private readonly camera: THREE.PerspectiveCamera) {
    super();
    this.needsSwap = true;
    const hw = Math.max(1, width >> 1);
    const hh = Math.max(1, height >> 1);
    this.ssrRt = new THREE.WebGLRenderTarget(hw, hh, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
    this.marchMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: SSR_MARCH_FRAG,
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: null },
        uTexel: { value: new THREE.Vector2(1 / hw, 1 / hh) },
        uInvProj: { value: this.invProj },
        uProj: { value: camera.projectionMatrix },
        uUpView: { value: this.upView },
        uStrength: { value: 0 },
        uMaxDist: { value: this.maxDistance },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.compMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: SSR_COMP_FRAG,
      uniforms: {
        tDiffuse: { value: null },
        tSsr: { value: this.ssrRt.texture },
      },
      depthTest: false,
      depthWrite: false,
    });
  }

  override setSize(width: number, height: number): void {
    const hw = Math.max(1, width >> 1);
    const hh = Math.max(1, height >> 1);
    this.ssrRt.setSize(hw, hh);
    (this.marchMat.uniforms.uTexel.value as THREE.Vector2).set(1 / hw, 1 / hh);
  }

  /** Run half-res SSR raymarch only and return its reflection texture (for fused final composite). */
  renderSsrOnly(renderer: THREE.WebGLRenderer, sceneTexture: THREE.Texture): THREE.Texture | null {
    if (!this.depthTexture || this.strength <= 0.005) return null;
    this.invProj.copy(this.camera.projectionMatrix).invert();
    this.upView.set(0, 1, 0).transformDirection(this.camera.matrixWorldInverse).normalize();

    this.marchMat.uniforms.tDiffuse.value = sceneTexture;
    this.marchMat.uniforms.tDepth.value = this.depthTexture;
    this.marchMat.uniforms.uProj.value = this.camera.projectionMatrix;
    this.marchMat.uniforms.uStrength.value = this.strength;
    this.marchMat.uniforms.uMaxDist.value = this.maxDistance;

    this.fsQuad.material = this.marchMat;
    renderer.setRenderTarget(this.ssrRt);
    this.fsQuad.render(renderer);
    return this.ssrRt.texture;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    this.renderSsrOnly(renderer, readBuffer.texture);
    this.compMat.uniforms.tDiffuse.value = readBuffer.texture;
    this.compMat.uniforms.tSsr.value = this.ssrRt.texture;
    this.fsQuad.material = this.compMat;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.fsQuad.render(renderer);
  }

  override dispose(): void {
    this.ssrRt.dispose();
    this.marchMat.dispose();
    this.compMat.dispose();
    this.fsQuad.dispose();
  }
}
