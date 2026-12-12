/**
 * Half-Resolution Ground-Truth Ambient Occlusion (GTAO) + Screen-Space Contact Shadows (`GtaoPass`)
 * for Fresnel Engine:
 *  - Reconstructs view-space position & normal directly from the hardware `DepthTexture` (zero extra scene draws!)
 *  - Evaluates 4-direction horizon-based occlusion (GTAO) + optional 6-step screen-space sun contact shadows
 *  - Runs a depth-aware separable bilateral blur at half resolution to eliminate banding/noise while keeping edges razor sharp
 *  - Multiplies softly into HDR scene color before bloom & tone mapping
 */
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const AO_FRAG = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform mat4 uInvProj;
uniform mat4 uProj;
uniform float uRadius;
uniform float uIntensity;
uniform float uContactStrength;
uniform vec3 uSunViewDir;
varying vec2 vUv;

vec3 viewPosAt(vec2 uv) {
  float d = texture2D(tDepth, uv).r;
  vec4 ndc = vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec4 vp = uInvProj * ndc;
  return vp.xyz / max(vp.w, 1e-5);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  float rawD = texture2D(tDepth, vUv).r;
  if (rawD >= 0.9998) {
    gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0);
    return;
  }

  vec3 P = viewPosAt(vUv);
  float dist = -P.z;
  // Fade AO gracefully in far distance so distant mountains/skyline stay clean
  float distFade = 1.0 - smoothstep(45.0, 110.0, dist);
  if (distFade <= 0.001) {
    gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0);
    return;
  }

  // Reconstruct view-space normal using closest depth neighbor (avoids halo edges!)
  vec3 pR = viewPosAt(vUv + vec2(uTexel.x, 0.0));
  vec3 pL = viewPosAt(vUv - vec2(uTexel.x, 0.0));
  vec3 pU = viewPosAt(vUv + vec2(0.0, uTexel.y));
  vec3 pD = viewPosAt(vUv - vec2(0.0, uTexel.y));
  vec3 dx = abs(pR.z - P.z) < abs(P.z - pL.z) ? (pR - P) : (P - pL);
  vec3 dy = abs(pU.z - P.z) < abs(P.z - pD.z) ? (pU - P) : (P - pD);
  vec3 N = normalize(cross(dx, dy));

  float jitter = hash12(gl_FragCoord.xy) * 6.2831853;
  // Screen-space sampling radius scaled by inverse depth, clamped for cache coherence
  float screenR = clamp((uRadius * uProj[1][1]) / max(dist, 0.5), 0.004, 0.065);
  float aspect = uTexel.y / max(uTexel.x, 1e-6);

  float occ = 0.0;
  const int DIRS = 4;
  const int STEPS = 3;
  for (int i = 0; i < DIRS; i++) {
    float ang = jitter + float(i) * (6.2831853 / float(DIRS));
    vec2 dir = vec2(cos(ang) / aspect, sin(ang));
    float maxH = 0.0;
    for (int s = 1; s <= STEPS; s++) {
      float f = (float(s) / float(STEPS));
      vec2 suv = vUv + dir * screenR * f;
      if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) continue;
      vec3 Q = viewPosAt(suv);
      vec3 V = Q - P;
      float lenSq = dot(V, V);
      float len = sqrt(max(lenSq, 1e-6));
      float h = dot(N, V / len) - 0.14;
      float falloff = clamp(1.0 - len / (uRadius * 1.45), 0.0, 1.0);
      maxH = max(maxH, max(0.0, h) * falloff * falloff);
    }
    occ += maxH;
  }
  occ /= float(DIRS);
  float ao = clamp(1.0 - occ * uIntensity * distFade, 0.25, 1.0);

  // Micro screen-space contact shadows along sun view-space direction
  float contact = 1.0;
  if (uContactStrength > 0.01 && dist < 55.0) {
    vec3 rayDir = normalize(uSunViewDir);
    float rayLen = 0.65;
    float occluded = 0.0;
    for (int k = 1; k <= 5; k++) {
      float t = (float(k) / 5.0) * rayLen;
      vec3 sp = P + rayDir * t;
      vec4 clip = uProj * vec4(sp, 1.0);
      vec2 suv = (clip.xy / max(clip.w, 1e-5)) * 0.5 + 0.5;
      if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) break;
      float sd = viewPosAt(suv).z;
      float diff = sd - sp.z; // view-space Z is negative; sd > sp.z means surface is closer to camera
      if (diff > 0.025 && diff < 0.42) {
        occluded = 1.0;
        break;
      }
    }
    float cFade = 1.0 - smoothstep(28.0, 55.0, dist);
    contact = 1.0 - occluded * uContactStrength * 0.45 * cFade;
  }

  gl_FragColor = vec4(ao * contact, rawD, 0.0, 1.0);
}`;

const BLUR_FRAG = /* glsl */ `
uniform sampler2D tAo;
uniform vec2 uDir;
varying vec2 vUv;

void main() {
  vec2 center = texture2D(tAo, vUv).rg;
  float sum = center.r * 0.28;
  float wSum = 0.28;
  float cD = center.g;

  for (int i = -2; i <= 2; i++) {
    if (i == 0) continue;
    vec2 s = texture2D(tAo, vUv + uDir * float(i)).rg;
    float depthDiff = abs(s.g - cD);
    float w = exp(-float(i * i) * 0.35) * exp(-depthDiff * 900.0);
    sum += s.r * w;
    wSum += w;
  }
  gl_FragColor = vec4(sum / max(wSum, 1e-4), cD, 0.0, 1.0);
}`;

const COMP_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tAo;
varying vec2 vUv;

void main() {
  vec4 c = texture2D(tDiffuse, vUv);
  float ao = texture2D(tAo, vUv).r;
  // Multi-bounce color-preserving AO approximation (Jimenez 2016) so bright albedo doesn't turn muddy grey!
  vec3 a = 2.0404 * c.rgb - 0.3324;
  vec3 b = -4.7951 * c.rgb + 0.6417;
  vec3 d = 2.7552 * c.rgb + 0.6903;
  vec3 multiBounce = max(vec3(ao), ((ao * a + b) * ao + d) * ao);
  gl_FragColor = vec4(c.rgb * mix(vec3(ao), clamp(multiBounce, 0.0, 1.0), 0.55), c.a);
}`;

export interface GtaoOptions {
  radius?: number;
  intensity?: number;
  contactShadows?: number;
}

export class GtaoPass extends Pass {
  private readonly aoRt: THREE.WebGLRenderTarget;
  private readonly blurRt: THREE.WebGLRenderTarget;
  private readonly aoMat: THREE.ShaderMaterial;
  private readonly blurMat: THREE.ShaderMaterial;
  private readonly compMat: THREE.ShaderMaterial;
  private readonly fsQuad = new FullScreenQuad();
  private readonly invProj = new THREE.Matrix4();
  private readonly sunView = new THREE.Vector3(0.4, 0.7, 0.5);

  radius: number;
  intensity: number;
  contactShadows: number;
  depthTexture: THREE.DepthTexture | null = null;

  constructor(width: number, height: number, private readonly camera: THREE.PerspectiveCamera, opts: GtaoOptions = {}) {
    super();
    this.radius = opts.radius ?? 1.65;
    this.intensity = opts.intensity ?? 1.25;
    this.contactShadows = opts.contactShadows ?? 0.65;
    this.needsSwap = true;

    const hw = Math.max(1, width >> 1);
    const hh = Math.max(1, height >> 1);
    const rtOpts: THREE.RenderTargetOptions = {
      format: THREE.RGFormat,
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    };
    this.aoRt = new THREE.WebGLRenderTarget(hw, hh, rtOpts);
    this.blurRt = new THREE.WebGLRenderTarget(hw, hh, rtOpts);

    this.aoMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: AO_FRAG,
      uniforms: {
        tDepth: { value: null },
        uTexel: { value: new THREE.Vector2(1 / hw, 1 / hh) },
        uInvProj: { value: this.invProj },
        uProj: { value: camera.projectionMatrix },
        uRadius: { value: this.radius },
        uIntensity: { value: this.intensity },
        uContactStrength: { value: this.contactShadows },
        uSunViewDir: { value: this.sunView },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.blurMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: BLUR_FRAG,
      uniforms: {
        tAo: { value: null },
        uDir: { value: new THREE.Vector2() },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.compMat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: COMP_FRAG,
      uniforms: {
        tDiffuse: { value: null },
        tAo: { value: this.aoRt.texture },
      },
      depthTest: false,
      depthWrite: false,
    });
  }

  /** Set world-space sun direction for screen-space contact shadows. */
  setSunDirection(worldDir: THREE.Vector3): void {
    this.sunView.copy(worldDir).transformDirection(this.camera.matrixWorldInverse).normalize();
  }

  override setSize(width: number, height: number): void {
    const hw = Math.max(1, width >> 1);
    const hh = Math.max(1, height >> 1);
    this.aoRt.setSize(hw, hh);
    this.blurRt.setSize(hw, hh);
    (this.aoMat.uniforms.uTexel.value as THREE.Vector2).set(1 / hw, 1 / hh);
  }

  /** Compute half-res blurred AO + contact shadow texture without a full-res composite pass. */
  renderAoOnly(renderer: THREE.WebGLRenderer): THREE.Texture | null {
    if (!this.depthTexture || this.intensity <= 0.001) return null;

    this.invProj.copy(this.camera.projectionMatrix).invert();
    this.aoMat.uniforms.tDepth.value = this.depthTexture;
    this.aoMat.uniforms.uProj.value = this.camera.projectionMatrix;
    this.aoMat.uniforms.uRadius.value = this.radius;
    this.aoMat.uniforms.uIntensity.value = this.intensity;
    this.aoMat.uniforms.uContactStrength.value = this.contactShadows;

    this.fsQuad.material = this.aoMat;
    renderer.setRenderTarget(this.aoRt);
    this.fsQuad.render(renderer);

    this.blurMat.uniforms.tAo.value = this.aoRt.texture;
    (this.blurMat.uniforms.uDir.value as THREE.Vector2).set(1.25 / this.aoRt.width, 0);
    this.fsQuad.material = this.blurMat;
    renderer.setRenderTarget(this.blurRt);
    this.fsQuad.render(renderer);

    this.blurMat.uniforms.tAo.value = this.blurRt.texture;
    (this.blurMat.uniforms.uDir.value as THREE.Vector2).set(0, 1.25 / this.aoRt.height);
    this.fsQuad.material = this.blurMat;
    renderer.setRenderTarget(this.aoRt);
    this.fsQuad.render(renderer);

    return this.aoRt.texture;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    if (!this.depthTexture || this.intensity <= 0.001) {
      // Passthrough copy
      this.compMat.uniforms.tDiffuse.value = readBuffer.texture;
      this.fsQuad.material = this.compMat;
      renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
      this.fsQuad.render(renderer);
      return;
    }

    this.invProj.copy(this.camera.projectionMatrix).invert();
    this.aoMat.uniforms.tDepth.value = this.depthTexture;
    this.aoMat.uniforms.uProj.value = this.camera.projectionMatrix;
    this.aoMat.uniforms.uRadius.value = this.radius;
    this.aoMat.uniforms.uIntensity.value = this.intensity;
    this.aoMat.uniforms.uContactStrength.value = this.contactShadows;

    // 1. Half-res GTAO + Contact Shadows
    this.fsQuad.material = this.aoMat;
    renderer.setRenderTarget(this.aoRt);
    this.fsQuad.render(renderer);

    // 2. Bilateral Horizontal Blur
    this.blurMat.uniforms.tAo.value = this.aoRt.texture;
    (this.blurMat.uniforms.uDir.value as THREE.Vector2).set(1.25 / this.aoRt.width, 0);
    this.fsQuad.material = this.blurMat;
    renderer.setRenderTarget(this.blurRt);
    this.fsQuad.render(renderer);

    // 3. Bilateral Vertical Blur
    this.blurMat.uniforms.tAo.value = this.blurRt.texture;
    (this.blurMat.uniforms.uDir.value as THREE.Vector2).set(0, 1.25 / this.aoRt.height);
    renderer.setRenderTarget(this.aoRt);
    this.fsQuad.render(renderer);

    // 4. Composite into HDR scene color
    this.compMat.uniforms.tDiffuse.value = readBuffer.texture;
    this.compMat.uniforms.tAo.value = this.aoRt.texture;
    this.fsQuad.material = this.compMat;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.fsQuad.render(renderer);
  }

  override dispose(): void {
    this.aoRt.dispose();
    this.blurRt.dispose();
    this.aoMat.dispose();
    this.blurMat.dispose();
    this.compMat.dispose();
    this.fsQuad.dispose();
  }
}
