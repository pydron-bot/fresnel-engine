/**
 * CoD: Advanced Warfare Energy-Conserving Bloom (Jimenez, SIGGRAPH 2014) for Three.js WebGLRenderer.
 *
 * Replaces `UnrealBloomPass` with a 13-tap Karis-averaged downsample + 9-tap tent upsample mip pyramid:
 *  - Built-in NaN / Inf / firefly luminance clamping (no separate sanitize hack required!)
 *  - Smooth, artifact-free HDR neon, plasma, headlight, and visor glow without shimmering or haze bloat
 *  - Compatible with BOTH `EffectComposer` AND Three r186 `renderer.setEffects([pass])`!
 */
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const DOWNSAMPLE_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uTexelSize;
  uniform float uThreshold;
  uniform float uKnee;
  uniform float uFirstPass;
  uniform float uMaxLuma;
  varying vec2 vUv;

  vec3 safeColor(vec3 c) {
    // Reject NaN/Inf and clamp extreme HDR spikes before filtering
    vec3 clean = mix(vec3(0.0), max(c, vec3(0.0)), vec3(equal(c, c)));
    float mx = max(clean.r, max(clean.g, clean.b));
    if (mx > uMaxLuma) clean *= uMaxLuma / mx;
    return clean;
  }

  vec3 softThreshold(vec3 c) {
    float br = max(c.r, max(c.g, c.b));
    float rq = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    rq = (rq * rq) / max(4.0 * uKnee, 1e-4);
    float w = max(rq, br - uThreshold) / max(br, 1e-4);
    return c * max(w, 0.0);
  }

  float karisWeight(vec3 c) {
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    return 1.0 / (1.0 + max(l, 0.0));
  }

  vec3 tap(vec2 off) {
    vec3 c = safeColor(texture2D(tDiffuse, clamp(vUv + off * uTexelSize, vec2(0.001), vec2(0.999))).rgb);
    return uFirstPass > 0.5 ? softThreshold(c) : c;
  }

  void main() {
    // Jimenez 2014 13-tap box filter (5 overlapping 2x2 quads)
    vec3 a = tap(vec2(-2.0,  2.0));
    vec3 b = tap(vec2( 0.0,  2.0));
    vec3 c = tap(vec2( 2.0,  2.0));
    vec3 d = tap(vec2(-2.0,  0.0));
    vec3 e = tap(vec2( 0.0,  0.0));
    vec3 f = tap(vec2( 2.0,  0.0));
    vec3 g = tap(vec2(-2.0, -2.0));
    vec3 h = tap(vec2( 0.0, -2.0));
    vec3 i = tap(vec2( 2.0, -2.0));
    vec3 j = tap(vec2(-1.0,  1.0));
    vec3 k = tap(vec2( 1.0,  1.0));
    vec3 l = tap(vec2(-1.0, -1.0));
    vec3 m = tap(vec2( 1.0, -1.0));

    if (uFirstPass > 0.5) {
      // Karis luminance weighting on first mip suppresses sub-pixel specular & neon fireflies
      vec3 g0 = (a + b + d + e) * 0.25;
      vec3 g1 = (b + c + e + f) * 0.25;
      vec3 g2 = (d + e + g + h) * 0.25;
      vec3 g3 = (e + f + h + i) * 0.25;
      vec3 g4 = (j + k + l + m) * 0.25;
      float w0 = karisWeight(g0) * 0.125;
      float w1 = karisWeight(g1) * 0.125;
      float w2 = karisWeight(g2) * 0.125;
      float w3 = karisWeight(g3) * 0.125;
      float w4 = karisWeight(g4) * 0.5;
      vec3 col = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / max(w0 + w1 + w2 + w3 + w4, 1e-5);
      gl_FragColor = vec4(col, 1.0);
    } else {
      vec3 col = e * 0.125
        + (a + c + g + i) * 0.03125
        + (b + d + f + h) * 0.0625
        + (j + k + l + m) * 0.125;
      gl_FragColor = vec4(col, 1.0);
    }
  }
`;

const UPSAMPLE_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uTexelSize;
  uniform float uRadius;
  varying vec2 vUv;

  void main() {
    vec2 r = uTexelSize * uRadius;
    // 9-tap 3x3 tent filter (Jimenez 2014)
    vec3 col = texture2D(tDiffuse, vUv + vec2(-r.x,  r.y)).rgb * 1.0;
    col     += texture2D(tDiffuse, vUv + vec2( 0.0,  r.y)).rgb * 2.0;
    col     += texture2D(tDiffuse, vUv + vec2( r.x,  r.y)).rgb * 1.0;
    col     += texture2D(tDiffuse, vUv + vec2(-r.x,  0.0)).rgb * 2.0;
    col     += texture2D(tDiffuse, vUv).rgb * 4.0;
    col     += texture2D(tDiffuse, vUv + vec2( r.x,  0.0)).rgb * 2.0;
    col     += texture2D(tDiffuse, vUv + vec2(-r.x, -r.y)).rgb * 1.0;
    col     += texture2D(tDiffuse, vUv + vec2( 0.0, -r.y)).rgb * 2.0;
    col     += texture2D(tDiffuse, vUv + vec2( r.x, -r.y)).rgb * 1.0;
    gl_FragColor = vec4(col * (1.0 / 16.0), 1.0);
  }
`;

const COMPOSITE_FRAG = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform float uStrength;
  varying vec2 vUv;

  void main() {
    vec4 scene = texture2D(tScene, vUv);
    vec3 bloom = texture2D(tBloom, vUv).rgb;
    // Energy-conserving soft mix / additive bloom
    vec3 outCol = scene.rgb + bloom * uStrength;
    gl_FragColor = vec4(outCol, scene.a);
  }
`;

export interface EnergyBloomOptions {
  strength?: number;
  radius?: number;
  threshold?: number;
  knee?: number;
  mipCount?: number;
  maxLuma?: number;
}

export class EnergyBloomPass extends Pass {
  strength: number;
  radius: number;
  threshold: number;
  knee: number;
  maxLuma: number;
  mipCount: number;

  private mips: THREE.WebGLRenderTarget[] = [];
  private readonly downMat: THREE.ShaderMaterial;
  private readonly upMat: THREE.ShaderMaterial;
  private readonly compMat: THREE.ShaderMaterial;
  private readonly quad: FullScreenQuad;
  private width = 0;
  private height = 0;

  constructor(width = 1280, height = 720, opts: EnergyBloomOptions = {}) {
    super();
    this.strength = opts.strength ?? 0.36;
    this.radius = opts.radius ?? 1.15;
    this.threshold = opts.threshold ?? 0.92;
    this.knee = opts.knee ?? 0.45;
    this.maxLuma = opts.maxLuma ?? 16.0;
    this.mipCount = Math.max(3, Math.min(7, opts.mipCount ?? 6));
    this.needsSwap = true;

    this.downMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: DOWNSAMPLE_FRAG,
      uniforms: {
        tDiffuse: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 640, 1 / 360) },
        uThreshold: { value: this.threshold },
        uKnee: { value: this.knee },
        uFirstPass: { value: 1.0 },
        uMaxLuma: { value: this.maxLuma },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.upMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: UPSAMPLE_FRAG,
      uniforms: {
        tDiffuse: { value: null },
        uTexelSize: { value: new THREE.Vector2(1 / 640, 1 / 360) },
        uRadius: { value: this.radius },
      },
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });

    this.compMat = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: COMPOSITE_FRAG,
      uniforms: {
        tScene: { value: null },
        tBloom: { value: null },
        uStrength: { value: this.strength },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.quad = new FullScreenQuad(this.downMat);
    this.setSize(width, height);
  }

  setSize(width: number, height: number): void {
    const w = Math.max(2, Math.floor(width));
    const h = Math.max(2, Math.floor(height));
    if (w === this.width && h === this.height && this.mips.length > 0) return;
    this.width = w;
    this.height = h;
    for (const rt of this.mips) rt.dispose();
    this.mips = [];

    let mw = Math.max(2, Math.floor(w / 2));
    let mh = Math.max(2, Math.floor(h / 2));
    for (let i = 0; i < this.mipCount; i++) {
      this.mips.push(new THREE.WebGLRenderTarget(mw, mh, {
        type: THREE.HalfFloatType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
      }));
      mw = Math.max(2, Math.floor(mw / 2));
      mh = Math.max(2, Math.floor(mh / 2));
    }
  }

  setMipCount(count: number): void {
    const clamped = Math.max(2, Math.min(8, Math.round(count)));
    if (clamped === this.mipCount) return;
    this.mipCount = clamped;
    const w = this.width;
    const h = this.height;
    this.width = 0;
    this.height = 0;
    if (w > 0 && h > 0) this.setSize(w, h);
  }

  /** Run Karis downsample + tent upsample and return bloom mip 0 texture (for fused final composite). */
  renderBloomOnly(renderer: THREE.WebGLRenderer, readBuffer: THREE.WebGLRenderTarget): THREE.Texture {
    if (readBuffer.width !== this.width || readBuffer.height !== this.height) {
      this.setSize(readBuffer.width, readBuffer.height);
    }

    const oldAutoClear = renderer.autoClear;
    const oldTone = renderer.toneMapping;
    renderer.autoClear = false;
    renderer.toneMapping = THREE.NoToneMapping;

    // 1. Progressive 13-tap Karis downsample chain (opaque fullscreen quads: no clear needed!)
    this.quad.material = this.downMat;
    this.downMat.uniforms.uThreshold.value = this.threshold;
    this.downMat.uniforms.uKnee.value = this.knee;
    this.downMat.uniforms.uMaxLuma.value = this.maxLuma;

    let srcTex: THREE.Texture = readBuffer.texture;
    let srcW = readBuffer.width;
    let srcH = readBuffer.height;
    for (let i = 0; i < this.mips.length; i++) {
      const dst = this.mips[i];
      this.downMat.uniforms.tDiffuse.value = srcTex;
      this.downMat.uniforms.uTexelSize.value.set(1 / srcW, 1 / srcH);
      this.downMat.uniforms.uFirstPass.value = i === 0 ? 1.0 : 0.0;
      renderer.setRenderTarget(dst);
      this.quad.render(renderer);
      srcTex = dst.texture;
      srcW = dst.width;
      srcH = dst.height;
    }

    // 2. Additive 9-tap tent upsample pyramid
    this.quad.material = this.upMat;
    this.upMat.uniforms.uRadius.value = this.radius;
    for (let i = this.mips.length - 1; i > 0; i--) {
      const src = this.mips[i];
      const dst = this.mips[i - 1];
      this.upMat.uniforms.tDiffuse.value = src.texture;
      this.upMat.uniforms.uTexelSize.value.set(1 / src.width, 1 / src.height);
      renderer.setRenderTarget(dst);
      this.quad.render(renderer);
    }

    renderer.toneMapping = oldTone;
    renderer.autoClear = oldAutoClear;
    return this.mips[0].texture;
  }

  render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    const bloomTex = this.renderBloomOnly(renderer, readBuffer);
    const oldAutoClear = renderer.autoClear;
    const oldTone = renderer.toneMapping;
    renderer.autoClear = false;
    renderer.toneMapping = THREE.NoToneMapping;

    // 3. Composite scene + bloom into output target (or screen when renderToScreen is true)
    this.quad.material = this.compMat;
    this.compMat.uniforms.tScene.value = readBuffer.texture;
    this.compMat.uniforms.tBloom.value = bloomTex;
    this.compMat.uniforms.uStrength.value = this.strength;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);

    renderer.toneMapping = oldTone;
    renderer.autoClear = oldAutoClear;
  }

  dispose(): void {
    for (const rt of this.mips) rt.dispose();
    this.mips = [];
    this.downMat.dispose();
    this.upMat.dispose();
    this.compMat.dispose();
    this.quad.dispose();
  }
}
