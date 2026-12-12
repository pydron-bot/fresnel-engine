/**
 * Unified Cinematic Final Pass (`CinematicGradePass`) for Fresnel Engine:
 *  - Optional Bokeh Depth of Field (8-tap Vogel disk scaled by physical Circle-of-Confusion from hardware depth)
 *  - Optional Radial / Velocity Speed Motion Blur (for high-speed driving & swoops)
 *  - AgX Filmic Tone Mapping + Punchy Grade + Vignette
 *  - Subpixel Edge Anti-Aliasing (FXAA 3.11 luma-guided edge smoothing, active on all tiers!)
 */
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { AGX_GLSL } from './agxGlsl';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform sampler2D tAo;
uniform sampler2D tSsr;
uniform sampler2D tBloom;
uniform float uHasAo;
uniform float uHasSsr;
uniform float uBloomStrength;
uniform vec2 uTexel;
uniform float uNear;
uniform float uFar;
uniform float uExposure;
uniform float uPunchy;
uniform float uVignette;
uniform float uAspect;
uniform float uAaOn;
uniform float uDofStrength;
uniform float uDofFocus;
uniform float uDofRange;
uniform float uMotionBlur;
varying vec2 vUv;

${AGX_GLSL}

float linearizeDepth(float d) {
  float z = d * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / max(uFar + uNear - z * (uFar - uNear), 1e-4);
}

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

vec3 sampleColor(vec2 uv) {
  return texture2D(tDiffuse, clamp(uv, vec2(0.001), vec2(0.999))).rgb;
}

void main() {
  vec3 hdr = sampleColor(vUv);

  // 1. Bokeh Depth of Field (8-tap Vogel disk weighted by CoC)
  if (uDofStrength > 0.005) {
    float centerDist = linearizeDepth(texture2D(tDepth, vUv).r);
    float coc = clamp(abs(centerDist - uDofFocus) / max(uDofRange, 1.0), 0.0, 1.0) * uDofStrength;
    if (coc > 0.02) {
      vec3 acc = hdr;
      float wSum = 1.0;
      float rad = coc * 9.0;
      for (int i = 0; i < 8; i++) {
        float a = float(i) * 2.3999632; // golden angle
        float r = sqrt((float(i) + 0.5) / 8.0) * rad;
        vec2 off = vec2(cos(a), sin(a)) * uTexel * r;
        vec3 sc = sampleColor(vUv + off);
        // Slight bokeh highlight weighting
        float bw = 1.0 + max(0.0, luma(sc) - 0.9) * 0.4;
        acc += sc * bw;
        wSum += bw;
      }
      hdr = acc / wSum;
    }
  }

  // 2. Radial Speed Motion Blur (stronger toward screen edges, sharp center!)
  if (uMotionBlur > 0.005) {
    vec2 fromCenter = vUv - 0.5;
    float edgeMask = smoothstep(0.14, 0.65, length(fromCenter));
    if (edgeMask > 0.01) {
      vec2 stepUv = fromCenter * uMotionBlur * edgeMask * 0.014;
      vec3 acc = hdr;
      for (int i = 1; i <= 4; i++) {
        acc += sampleColor(vUv - stepUv * float(i));
      }
      hdr = acc * 0.2;
    }
  }

  // 3. Subpixel FXAA Edge Anti-Aliasing (on HDR before AgX or post-luma)
  if (uAaOn > 0.5) {
    vec3 rgbNW = sampleColor(vUv + vec2(-uTexel.x, -uTexel.y));
    vec3 rgbNE = sampleColor(vUv + vec2( uTexel.x, -uTexel.y));
    vec3 rgbSW = sampleColor(vUv + vec2(-uTexel.x,  uTexel.y));
    vec3 rgbSE = sampleColor(vUv + vec2( uTexel.x,  uTexel.y));

    float lM  = luma(hdr / (1.0 + hdr));
    float lNW = luma(rgbNW / (1.0 + rgbNW));
    float lNE = luma(rgbNE / (1.0 + rgbNE));
    float lSW = luma(rgbSW / (1.0 + rgbSW));
    float lSE = luma(rgbSE / (1.0 + rgbSE));

    float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
    float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
    float range = lMax - lMin;

    if (range >= max(0.045, lMax * 0.125)) {
      vec2 dir;
      dir.x = -((lNW + lNE) - (lSW + lSE));
      dir.y =  ((lNW + lSW) - (lNE + lSE));
      float dirReduce = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078125);
      float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
      dir = clamp(dir * rcpDirMin, vec2(-5.0), vec2(5.0)) * uTexel;

      vec3 rgbA = 0.5 * (sampleColor(vUv + dir * (1.0 / 3.0 - 0.5)) + sampleColor(vUv + dir * (2.0 / 3.0 - 0.5)));
      vec3 rgbB = rgbA * 0.5 + 0.25 * (sampleColor(vUv + dir * -0.5) + sampleColor(vUv + dir * 0.5));
      float lB = luma(rgbB / (1.0 + rgbB));
      hdr = (lB < lMin || lB > lMax) ? rgbA : rgbB;
    }
  }

  // 3.5 Fused GTAO + Half-Res SSR + EnergyBloom composite (1 tap each instead of 3 full-res passes!)
  if (uHasAo > 0.5) {
    float ao = texture2D(tAo, vUv).r;
    hdr *= mix(vec3(ao), vec3(1.0), smoothstep(0.9, 2.2, luma(hdr)) * 0.45);
  }
  if (uHasSsr > 0.5) {
    vec4 refl = texture2D(tSsr, vUv);
    hdr = mix(hdr, max(hdr, refl.rgb * 0.92), refl.a);
  }
  if (uBloomStrength > 0.001) {
    hdr += texture2D(tBloom, vUv).rgb * uBloomStrength;
  }

  // 4. AgX Filmic Tone Mapping + Vignette + sRGB Transfer
  vec3 c = feAgxToneMapping(hdr * uExposure, uPunchy);
  vec2 d = (vUv - 0.5) * vec2(uAspect, 1.0);
  c *= 1.0 - uVignette * smoothstep(0.4, 1.15, length(d));
  gl_FragColor = sRGBTransferOETF(vec4(c, 1.0));
}`;

export class CinematicGradePass extends Pass {
  private readonly mat: THREE.ShaderMaterial;
  private readonly fsQuad = new FullScreenQuad();

  depthTexture: THREE.DepthTexture | null = null;
  aoTexture: THREE.Texture | null = null;
  ssrTexture: THREE.Texture | null = null;
  bloomTexture: THREE.Texture | null = null;
  bloomStrength = 0;
  aaEnabled = true;
  dofStrength = 0;
  dofFocus = 18;
  dofRange = 16;
  motionBlur = 0;
  exposure = 1.05;
  punchy = 0.45;
  vignette = 0.24;

  constructor(width: number, height: number, private readonly camera: THREE.PerspectiveCamera) {
    super();
    this.needsSwap = true;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: null },
        tAo: { value: null },
        tSsr: { value: null },
        tBloom: { value: null },
        uHasAo: { value: 0 },
        uHasSsr: { value: 0 },
        uBloomStrength: { value: 0 },
        uTexel: { value: new THREE.Vector2(1 / Math.max(1, width), 1 / Math.max(1, height)) },
        uNear: { value: camera.near },
        uFar: { value: camera.far },
        uExposure: { value: this.exposure },
        uPunchy: { value: this.punchy },
        uVignette: { value: this.vignette },
        uAspect: { value: camera.aspect },
        uAaOn: { value: 1 },
        uDofStrength: { value: 0 },
        uDofFocus: { value: this.dofFocus },
        uDofRange: { value: this.dofRange },
        uMotionBlur: { value: 0 },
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
    const u = this.mat.uniforms;
    u.tDiffuse.value = readBuffer.texture;
    u.tDepth.value = this.depthTexture;
    u.tAo.value = this.aoTexture;
    u.tSsr.value = this.ssrTexture;
    u.tBloom.value = this.bloomTexture;
    u.uHasAo.value = this.aoTexture ? 1 : 0;
    u.uHasSsr.value = this.ssrTexture ? 1 : 0;
    u.uBloomStrength.value = this.bloomTexture ? this.bloomStrength : 0;
    u.uNear.value = this.camera.near;
    u.uFar.value = this.camera.far;
    u.uExposure.value = this.exposure;
    u.uPunchy.value = this.punchy;
    u.uVignette.value = this.vignette;
    u.uAspect.value = this.camera.aspect;
    u.uAaOn.value = this.aaEnabled ? 1 : 0;
    u.uDofStrength.value = this.depthTexture ? this.dofStrength : 0;
    u.uDofFocus.value = this.dofFocus;
    u.uDofRange.value = this.dofRange;
    u.uMotionBlur.value = this.motionBlur;

    this.fsQuad.material = this.mat;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.fsQuad.render(renderer);
  }

  override dispose(): void {
    this.mat.dispose();
    this.fsQuad.dispose();
  }
}
