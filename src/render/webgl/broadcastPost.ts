/**
 * Broadcast VHS / CRT & Combat Impact Post-Processor (`BroadcastPostPass`), ported from Sign Off into Fresnel Engine:
 *  - Multisampled HalfFloat HDR scene target + 4-level Dual-Kawase bloom pyramid
 *  - NTSC YIQ composite chroma smear, rolling scanline tracking tears, RGB gun split,
 *    radial heavy-hit shockwave, ender zoom blur, meter spotlight focus, hitstop colour drain,
 *    negative impact frame, speed lines, colour grading, film grain, and optional CRT tube curvature/bezel
 *  - Supports rendering directly to screen (`target = null`) OR into a `WebGLRenderTarget` (e.g. a 3D CRT TV screen!)
 */
import * as THREE from 'three';

export interface BroadcastGrade {
  lift: [number, number, number];
  gain: [number, number, number];
  saturation: number;
  contrast: number;
  bloom: number;
}

export const NEUTRAL_BROADCAST_GRADE: Readonly<BroadcastGrade> = {
  lift: [0, 0, 0],
  gain: [1, 1, 1],
  saturation: 1.06,
  contrast: 1.06,
  bloom: 0.52,
};

const LEVELS = 4;

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const PREFILTER = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThreshold;
varying vec2 vUv;
vec3 keep(vec3 c) {
  float l = max(c.r, max(c.g, c.b));
  float knee = uThreshold * 0.25;
  float s = clamp(l - uThreshold + knee, 0.0, 2.0 * knee);
  s = s * s / (4.0 * knee + 1e-4);
  return c * max(s, l - uThreshold) / max(l, 1e-4);
}
void main() {
  vec3 c = keep(texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb);
  c += keep(texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb);
  c += keep(texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb);
  c += keep(texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb);
  gl_FragColor = vec4(min(c * 0.25, vec3(16.0)), 1.0);
}`;

const DOWN = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 4.0;
  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(c / 8.0, 1.0);
}`;

const UP = /* glsl */ `
uniform sampler2D tSrc;
uniform sampler2D tAdd;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv + uTexel * vec2(-2.0, 0.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(2.0, 0.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(0.0, -2.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(0.0, 2.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb * 2.0;
  c += texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb * 2.0;
  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb * 2.0;
  c += texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb * 2.0;
  gl_FragColor = vec4(c / 12.0 + texture2D(tAdd, vUv).rgb, 1.0);
}`;

const COMPOSITE = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform vec2 uTexel;
uniform float uTime;
uniform float uVhs;
uniform float uTear;
uniform float uSplit;
uniform float uImpact;
uniform float uDim;
uniform float uBloom;
uniform vec3 uLift;
uniform vec3 uGain;
uniform float uSaturation;
uniform float uContrast;
uniform float uGrain;
uniform float uCrt;
uniform vec4 uShock;
uniform float uZoom;
uniform vec4 uFocus;
uniform vec4 uDrain;
uniform vec4 uSpeed;
varying vec2 vUv;

float hash(float n) { return fract(sin(n) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

void main() {
  vec2 uv = vUv;
  float d = -1.0;
  float crt = uCrt * uCrt * (3.0 - 2.0 * uCrt);
  if (crt > 0.0) {
    vec2 p = (vUv - 0.5) / mix(1.0, 0.64, crt);
    p *= 1.0 + 0.18 * crt * dot(p, p);
    float r = 0.07 * crt;
    vec2 q = abs(p) - (0.5 - r);
    d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    uv = clamp(p + 0.5, 0.0, 1.0);
  }

  float line = floor(uv.y * 240.0);
  float frame = floor(uTime * 30.0);
  float jitter = (hash(line + frame * 7.0) - 0.5) * 0.0012 * uVhs;
  float band = fract(0.9 - uTime * 0.6);
  float inBand = 1.0 - smoothstep(0.0, 0.07, abs(uv.y - band));
  float tear = uTear * ((hash(line * 0.37 + frame) - 0.5) * 0.012 + inBand * 0.035 * (hash(frame) - 0.3));
  uv.x += jitter + tear;

  float aspect = uTexel.y / max(uTexel.x, 1e-6);
  vec2 fromHit = uv - uShock.xy;
  if (uShock.w > 0.0) {
    float dist = length(fromHit * vec2(aspect, 1.0));
    float ring = dist - uShock.z;
    float wave = ring * exp(-ring * ring * 900.0);
    uv -= normalize(fromHit + 1e-6) * wave * uShock.w;
  }

  vec3 c0 = texture2D(tScene, uv).rgb;
  if (uZoom > 0.0) {
    vec3 acc = c0;
    for (int i = 1; i <= 4; i++) acc += texture2D(tScene, uv - fromHit * uZoom * float(i) * 0.022).rgb;
    c0 = acc * 0.2;
  }
  vec3 col = c0;
  if (uVhs > 0.0) {
    vec3 sum = c0;
    for (int i = 1; i <= 4; i++) sum += texture2D(tScene, uv - vec2(uTexel.x * float(i) * 2.5, 0.0)).rgb;
    sum *= 0.2;
    float y = dot(c0, vec3(0.299, 0.587, 0.114));
    float ci = dot(sum, vec3(0.596, -0.274, -0.322));
    float cq = dot(sum, vec3(0.211, -0.523, 0.312));
    vec3 bled = vec3(y + 0.956 * ci + 0.621 * cq, y - 0.272 * ci - 0.647 * cq, y - 1.106 * ci + 1.703 * cq);
    col = mix(c0, max(bled, 0.0), uVhs);
  }
  if (uSplit > 0.0) {
    col.r = mix(col.r, texture2D(tScene, uv + vec2(uSplit, 0.0)).r, 0.8);
    col.b = mix(col.b, texture2D(tScene, uv - vec2(uSplit, 0.0)).b, 0.8);
  }
  col += texture2D(tBloom, uv).rgb * uBloom;

  float peak = max(col.r, max(col.g, col.b));
  if (peak > 0.8) col *= (0.8 + 0.2 * (1.0 - exp(-(peak - 0.8) / 0.2))) / peak;

  col = col * uGain + uLift * (1.0 - col);
  col = (col - 0.18) * uContrast + 0.18;
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = max(mix(vec3(l), col, uSaturation), 0.0);

  if (uDrain.w > 0.0) {
    float k = smoothstep(uDrain.z, uDrain.z + 0.15, length((vUv - uDrain.xy) * vec2(aspect, 1.0)));
    float ld = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(col, vec3(ld) * vec3(0.95, 0.97, 1.05), uDrain.w * k);
  }
  if (uImpact > 0.0) {
    float k = smoothstep(0.12, 0.3, l);
    col = mix(col, vec3(1.0 - k) * vec3(1.0, 0.92, 0.95), uImpact);
  }
  if (uFocus.w > 0.0) {
    float k = smoothstep(uFocus.z, uFocus.z + 0.35, length((vUv - uFocus.xy) * vec2(aspect, 1.0)));
    float lf = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(col, vec3(lf) * vec3(0.85, 0.9, 1.1), uFocus.w * k * 0.7);
    col *= 1.0 - uFocus.w * (0.15 + 0.55 * k);
  }
  if (uSpeed.w > 0.0) {
    vec2 sv = (vUv - uSpeed.xy) * vec2(aspect, 1.0);
    float ray = step(0.86, hash(floor(atan(sv.y, sv.x) * 70.0) + frame * 3.1));
    float edge = smoothstep(0.3, 0.75, length(sv));
    col = mix(col, vec3(0.95, 0.97, 1.0), ray * edge * uSpeed.w * 0.5);
  }

  vec2 vig = vUv - 0.5;
  col *= 1.0 - dot(vig, vig) * (0.50 + 0.35 * uVhs);
  col += (hash2(vUv * 913.0 + frame) - 0.5) * uGrain;
  col *= uDim;

  if (crt > 0.0) {
    vec2 c = vUv - 0.5;
    float flicker = 0.85 + 0.15 * hash(floor(uTime * 12.0));
    vec3 room = vec3(0.05, 0.07, 0.13) * flicker * exp(-max(d, 0.0) * 7.0) * (1.0 - dot(c, c) * 1.2);
    vec3 bezel = vec3(0.035) + vec3(0.05) * smoothstep(0.03, 0.0, abs(d - 0.012));
    vec3 outside = mix(bezel, max(room, 0.0), smoothstep(0.03, 0.045, d));
    col = mix(col, outside, crt * smoothstep(-0.002, 0.002, d));
    col += vec3(0.05) * crt * smoothstep(0.0, -0.3, c.y - 0.25) * (1.0 - smoothstep(-0.002, 0.002, d)) * smoothstep(0.35, 0.1, abs(c.x));
  }

  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  #include <colorspace_fragment>
}`;

const PASS_CAMERA = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

function makePass(frag: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: frag,
    uniforms,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
}

function makeTarget(type: THREE.TextureDataType, samples = 0, depth = false): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(1, 1, {
    type,
    samples,
    depthBuffer: depth,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
  });
}

function makeQuad(): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));
  const m = new THREE.Mesh(g);
  m.frustumCulled = false;
  return m;
}

export class BroadcastPostPass {
  vhs = 0.85;
  tear = 0;
  split = 0;
  impact = 0;
  dim = 1;
  saturation = 1;
  crt = 0;
  shockX = 0.5;
  shockY = 0.5;
  shockR = 0;
  shock = 0;
  zoom = 0;
  focusX = 0.5;
  focusY = 0.5;
  focusR = 0.2;
  focus = 0;
  drainX = 0.5;
  drainY = 0.5;
  drainR = 0.12;
  drain = 0;
  speedX = 0.5;
  speedY = 0.5;
  speed = 0;
  stillGrain = false;
  grade: BroadcastGrade = { ...NEUTRAL_BROADCAST_GRADE };

  readonly hdr: boolean;
  private readonly sceneRt: THREE.WebGLRenderTarget;
  private readonly down: THREE.WebGLRenderTarget[] = [];
  private readonly up: THREE.WebGLRenderTarget[] = [];
  private readonly quad = makeQuad();
  private readonly prefilter: THREE.ShaderMaterial;
  private readonly downMat: THREE.ShaderMaterial;
  private readonly upMats: THREE.ShaderMaterial[] = [];
  private readonly composite: THREE.ShaderMaterial;

  constructor(private readonly renderer: THREE.WebGLRenderer, samples = 4) {
    const gl = renderer.getContext();
    this.hdr = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    const type = this.hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.sceneRt = makeTarget(type, samples, true);
    for (let i = 0; i < LEVELS; i++) this.down.push(makeTarget(type));
    for (let i = 0; i < LEVELS - 1; i++) this.up.push(makeTarget(type));

    this.prefilter = makePass(PREFILTER, {
      tSrc: { value: null },
      uTexel: { value: new THREE.Vector2() },
      uThreshold: { value: this.hdr ? 1.0 : 0.8 },
    });
    this.downMat = makePass(DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } });
    for (let i = 0; i < LEVELS - 1; i++) {
      this.upMats.push(makePass(UP, { tSrc: { value: null }, tAdd: { value: null }, uTexel: { value: new THREE.Vector2() } }));
    }
    this.composite = makePass(COMPOSITE, {
      tScene: { value: this.sceneRt.texture },
      tBloom: { value: this.up[0].texture },
      uTexel: { value: new THREE.Vector2() },
      uTime: { value: 0 },
      uVhs: { value: 0.85 },
      uTear: { value: 0 },
      uSplit: { value: 0 },
      uImpact: { value: 0 },
      uDim: { value: 1 },
      uBloom: { value: 0.5 },
      uLift: { value: new THREE.Vector3() },
      uGain: { value: new THREE.Vector3(1, 1, 1) },
      uSaturation: { value: 1 },
      uContrast: { value: 1 },
      uGrain: { value: 0.018 },
      uCrt: { value: 0 },
      uShock: { value: new THREE.Vector4() },
      uZoom: { value: 0 },
      uFocus: { value: new THREE.Vector4() },
      uDrain: { value: new THREE.Vector4() },
      uSpeed: { value: new THREE.Vector4() },
    });
  }

  setSize(width: number, height: number, scale = 1): void {
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    this.sceneRt.setSize(w, h);
    (this.composite.uniforms.uTexel.value as THREE.Vector2).set(1 / w, 1 / h);
    let lw = w;
    let lh = h;
    for (let i = 0; i < LEVELS; i++) {
      lw = Math.max(1, lw >> 1);
      lh = Math.max(1, lh >> 1);
      this.down[i].setSize(lw, lh);
      if (i < LEVELS - 1) this.up[i].setSize(lw, lh);
    }
  }

  /** Render `scene` through bloom + VHS/CRT composite into `outputTarget` (`null` = screen). */
  render(
    scene: THREE.Scene,
    camera: THREE.Camera,
    timeMs: number,
    outputTarget: THREE.WebGLRenderTarget | null = null,
  ): void {
    const r = this.renderer;
    r.setRenderTarget(this.sceneRt);
    r.render(scene, camera);

    this.run(this.prefilter, this.sceneRt.texture, this.sceneRt, this.down[0]);
    for (let i = 1; i < LEVELS; i++) this.run(this.downMat, this.down[i - 1].texture, this.down[i - 1], this.down[i]);
    for (let i = LEVELS - 2; i >= 0; i--) {
      const m = this.upMats[i];
      const src = i === LEVELS - 2 ? this.down[LEVELS - 1] : this.up[i + 1];
      m.uniforms.tAdd.value = this.down[i].texture;
      this.run(m, src.texture, src, this.up[i]);
    }

    const u = this.composite.uniforms;
    const g = this.grade;
    u.uTime.value = this.stillGrain ? 0 : (timeMs / 1000) % 1000;
    u.uVhs.value = this.vhs;
    u.uTear.value = this.tear;
    u.uSplit.value = this.split * 0.006;
    u.uImpact.value = this.impact;
    u.uDim.value = this.dim;
    u.uCrt.value = this.crt;
    (u.uShock.value as THREE.Vector4).set(this.shockX, this.shockY, this.shockR, this.shock * 0.8);
    u.uZoom.value = this.zoom;
    (u.uFocus.value as THREE.Vector4).set(this.focusX, this.focusY, this.focusR, this.focus);
    (u.uDrain.value as THREE.Vector4).set(this.drainX, this.drainY, this.drainR, this.drain);
    (u.uSpeed.value as THREE.Vector4).set(this.speedX, this.speedY, 0, this.speed);
    u.uBloom.value = g.bloom / LEVELS;
    (u.uLift.value as THREE.Vector3).set(...g.lift);
    (u.uGain.value as THREE.Vector3).set(...g.gain);
    u.uSaturation.value = g.saturation * this.saturation;
    u.uContrast.value = g.contrast;
    u.uGrain.value = 0.008 + 0.01 * this.vhs;

    r.setRenderTarget(outputTarget);
    this.quad.material = this.composite;
    r.render(this.quad, PASS_CAMERA);
  }

  private run(
    m: THREE.ShaderMaterial,
    src: THREE.Texture,
    srcTarget: THREE.WebGLRenderTarget,
    dst: THREE.WebGLRenderTarget,
  ): void {
    m.uniforms.tSrc.value = src;
    (m.uniforms.uTexel.value as THREE.Vector2).set(0.5 / srcTarget.width, 0.5 / srcTarget.height);
    this.quad.material = m;
    this.renderer.setRenderTarget(dst);
    this.renderer.render(this.quad, PASS_CAMERA);
  }

  dispose(): void {
    this.sceneRt.dispose();
    for (const t of this.down) t.dispose();
    for (const t of this.up) t.dispose();
    this.prefilter.dispose();
    this.downMat.dispose();
    for (const m of this.upMats) m.dispose();
    this.composite.dispose();
    this.quad.geometry.dispose();
  }
}
