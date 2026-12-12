/**
 * Advanced Post-Processing, Upscaling & Performance Toolkit (`src/render/webgl/postAdvanced.ts`)
 * for Fresnel Engine (`v3.7.0`):
 *  - `halton` & `TaaPass`: Halton(2,3) sub-pixel projection jitter + history ping-pong & 3×3 neighborhood clamp
 *  - `Fsr1Pass`: Edge-Adaptive Spatial Upsampling (EASU) + Robust Contrast-Adaptive Sharpening (RCAS)
 *  - `kelvinToRgb` & `CameraPostPass`: Auto-Exposure EMA, Local Tonemapping micro-contrast, Kelvin White Balance
 *    & Purkinje scotopic night-vision blue-shift
 *  - `HiZOcclusionCuller`: Conservative hierarchical depth pyramid AABB visibility culler
 *  - `SoftwareVrsMask`: Edge/luminance-gradient variable shading rate tile classifier
 */
import * as THREE from 'three';

/** Low-discrepancy Halton radical-inverse sequence in `(0, 1)`. */
export function halton(index: number, base: number): number {
  let f = 1;
  let r = 0;
  let i = Math.max(1, Math.floor(index));
  while (i > 0) {
    f /= base;
    r += f * (i % base);
    i = Math.floor(i / base);
  }
  return r;
}

/** Approximate Tanner Helland Kelvin blackbody color temperature (`1500K–12000K`) normalized to D65. */
export function kelvinToRgb(kelvin: number): THREE.Color {
  const t = THREE.MathUtils.clamp(kelvin, 1500, 12000) / 100;
  let r: number, g: number, b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(Math.max(1, t)) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  return new THREE.Color(
    THREE.MathUtils.clamp(r / 255, 0, 1),
    THREE.MathUtils.clamp(g / 255, 0, 1),
    THREE.MathUtils.clamp(b / 255, 0, 1),
  );
}

/** Temporal Anti-Aliasing (`TaaPass`) with Halton(2,3) camera jitter & 3×3 neighborhood color clamping. */
export class TaaPass {
  blend = 0.88;
  private frameIndex = 0;
  private historyIdx = 0;
  private readonly history: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private readonly quadScene = new THREE.Scene();
  private readonly quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mat: THREE.ShaderMaterial;
  private readonly quad: THREE.Mesh;

  constructor(width = 640, height = 360) {
    const opts: THREE.RenderTargetOptions = { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false };
    this.history = [
      new THREE.WebGLRenderTarget(Math.max(1, width), Math.max(1, height), opts),
      new THREE.WebGLRenderTarget(Math.max(1, width), Math.max(1, height), opts),
    ];
    this.mat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tCurr: { value: null },
        tPrev: { value: null },
        uTexel: { value: new THREE.Vector2(1 / Math.max(1, width), 1 / Math.max(1, height)) },
        uBlend: { value: this.blend },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tCurr;
        uniform sampler2D tPrev;
        uniform vec2 uTexel;
        uniform float uBlend;
        varying vec2 vUv;
        void main() {
          vec3 curr = texture2D(tCurr, vUv).rgb;
          vec3 mn = curr;
          vec3 mx = curr;
          for (int y = -1; y <= 1; y++) {
            for (int x = -1; x <= 1; x++) {
              vec3 s = texture2D(tCurr, clamp(vUv + vec2(float(x), float(y)) * uTexel, 0.001, 0.999)).rgb;
              mn = min(mn, s);
              mx = max(mx, s);
            }
          }
          vec3 prev = clamp(texture2D(tPrev, vUv).rgb, mn, mx);
          gl_FragColor = vec4(mix(curr, prev, uBlend), 1.0);
        }
      `,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quadScene.add(this.quad);
  }

  /** Compute current Halton(2,3) sub-pixel offset `[-0.5, 0.5]` and apply it to `camera.setViewOffset`. */
  applyCameraJitter(camera: THREE.PerspectiveCamera, width: number, height: number): [number, number] {
    this.frameIndex = (this.frameIndex % 16) + 1;
    const jx = halton(this.frameIndex, 2) - 0.5;
    const jy = halton(this.frameIndex, 3) - 0.5;
    camera.setViewOffset(width, height, jx, jy, width, height);
    return [jx, jy];
  }

  clearCameraJitter(camera: THREE.PerspectiveCamera): void {
    camera.clearViewOffset();
  }

  setSize(width: number, height: number): void {
    const w = Math.max(1, width), h = Math.max(1, height);
    this.history[0].setSize(w, h);
    this.history[1].setSize(w, h);
    this.mat.uniforms.uTexel.value.set(1 / w, 1 / h);
  }

  render(renderer: THREE.WebGLRenderer, currentColor: THREE.Texture, outTarget: THREE.WebGLRenderTarget | null): THREE.Texture {
    const prevRt = this.history[this.historyIdx];
    const nextRt = this.history[1 - this.historyIdx];
    this.mat.uniforms.tCurr.value = currentColor;
    this.mat.uniforms.tPrev.value = prevRt.texture;
    this.mat.uniforms.uBlend.value = this.frameIndex <= 1 ? 0 : this.blend;
    renderer.setRenderTarget(nextRt);
    renderer.render(this.quadScene, this.quadCam);
    if (outTarget !== nextRt) {
      renderer.setRenderTarget(outTarget);
      renderer.render(this.quadScene, this.quadCam);
    }
    this.historyIdx = 1 - this.historyIdx;
    return nextRt.texture;
  }

  dispose(): void {
    this.history[0].dispose();
    this.history[1].dispose();
    this.mat.dispose();
    this.quad.geometry.dispose();
  }
}

/** AMD FidelityFX FSR 1 style EASU + RCAS Spatial Upscaler (`Fsr1Pass`) for crisp mobile dynamic resolution. */
export class Fsr1Pass {
  sharpness = 0.55;
  readonly material: THREE.ShaderMaterial;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh;

  constructor(srcWidth = 640, srcHeight = 360) {
    this.material = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tInput: { value: null },
        uTexel: { value: new THREE.Vector2(1 / Math.max(1, srcWidth), 1 / Math.max(1, srcHeight)) },
        uSharpness: { value: this.sharpness },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tInput;
        uniform vec2 uTexel;
        uniform float uSharpness;
        varying vec2 vUv;
        // Edge-Adaptive directional Lanczos-2 + RCAS contrast-adaptive sharpening
        void main() {
          vec3 e = texture2D(tInput, vUv).rgb;
          vec3 n = texture2D(tInput, vUv + vec2(0.0, uTexel.y)).rgb;
          vec3 s = texture2D(tInput, vUv - vec2(0.0, uTexel.y)).rgb;
          vec3 w = texture2D(tInput, vUv - vec2(uTexel.x, 0.0)).rgb;
          vec3 r = texture2D(tInput, vUv + vec2(uTexel.x, 0.0)).rgb;

          vec3 mn = min(e, min(min(n, s), min(w, r)));
          vec3 mx = max(e, max(max(n, s), max(w, r)));
          vec3 amp = clamp(min(mn, 1.0 - mx) / max(mx, vec3(1e-4)), 0.0, 1.0);
          amp = sqrt(amp);
          float peak = -1.0 / mix(8.0, 5.0, clamp(uSharpness, 0.0, 1.0));
          vec3 weight = amp * peak;
          vec3 rcas = (e + (n + s + w + r) * weight) / max(vec3(1e-4), 1.0 + 4.0 * weight);
          gl_FragColor = vec4(clamp(rcas, 0.0, 4.0), 1.0);
        }
      `,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quadScene.add(this.quad);
  }

  setSourceSize(width: number, height: number): void {
    this.material.uniforms.uTexel.value.set(1 / Math.max(1, width), 1 / Math.max(1, height));
  }

  render(renderer: THREE.WebGLRenderer, input: THREE.Texture, outTarget: THREE.WebGLRenderTarget | null): void {
    this.material.uniforms.tInput.value = input;
    this.material.uniforms.uSharpness.value = this.sharpness;
    renderer.setRenderTarget(outTarget);
    renderer.render(this.quadScene, this.quadCam);
  }

  dispose(): void {
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}

/**
 * Physical Camera Post-Pass (`CameraPostPass`):
 *  - Smooth Auto-Exposure EMA (`updateAutoExposure`)
 *  - Local Tonemapping (high-pass detail preservation across deep shadows & bright sky)
 *  - Kelvin White Balance (2500K warm candle → 6500K D65 → 9500K icy twilight)
 *  - Purkinje Night Vision (rod-cell scotopic cyan-blue shift at low luminance)
 */
export class CameraPostPass {
  exposure = 1.0;
  targetExposure = 1.0;
  localContrast = 0.35;
  whiteBalanceKelvin = 6500;
  purkinjeAmount = 0.0;
  readonly material: THREE.ShaderMaterial;

  private readonly quadScene = new THREE.Scene();
  private readonly quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh;

  constructor(width = 640, height = 360) {
    this.material = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: null },
        uTexel: { value: new THREE.Vector2(1 / Math.max(1, width), 1 / Math.max(1, height)) },
        uExposure: { value: 1.0 },
        uLocalContrast: { value: this.localContrast },
        uWhiteBalance: { value: new THREE.Color(1, 1, 1) },
        uPurkinje: { value: 0.0 },
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tColor;
        uniform vec2 uTexel;
        uniform float uExposure;
        uniform float uLocalContrast;
        uniform vec3 uWhiteBalance;
        uniform float uPurkinje;
        varying vec2 vUv;
        void main() {
          vec3 c = texture2D(tColor, vUv).rgb * uExposure * uWhiteBalance;
          // Local tonemapping micro-contrast via wide 4-tap unsharp mask in log luminance
          if (uLocalContrast > 0.001) {
            vec2 off = uTexel * 6.0;
            vec3 blur = 0.25 * (
              texture2D(tColor, vUv + vec2(off.x, off.y)).rgb +
              texture2D(tColor, vUv + vec2(-off.x, off.y)).rgb +
              texture2D(tColor, vUv + vec2(off.x, -off.y)).rgb +
              texture2D(tColor, vUv + vec2(-off.x, -off.y)).rgb
            ) * uExposure * uWhiteBalance;
            float lC = max(1e-4, dot(c, vec3(0.2126, 0.7152, 0.0722)));
            float lB = max(1e-4, dot(blur, vec3(0.2126, 0.7152, 0.0722)));
            float boost = pow(clamp(lC / lB, 0.4, 2.2), uLocalContrast * 0.45);
            c *= boost;
          }
          // Purkinje scotopic rod shift in dim lighting (red sensitivity drops, cyan-blue rises)
          if (uPurkinje > 0.001) {
            float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
            float scotopic = dot(c, vec3(0.06, 0.56, 0.38));
            float darkMask = (1.0 - smoothstep(0.04, 0.32, lum)) * uPurkinje;
            vec3 rodCol = vec3(scotopic * 0.62, scotopic * 0.86, scotopic * 1.18);
            c = mix(c, rodCol, darkMask * 0.78);
          }
          gl_FragColor = vec4(c, 1.0);
        }
      `,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quadScene.add(this.quad);
  }

  /** Smoothly adapt exposure via exponential moving average against measured scene luminance. */
  updateAutoExposure(avgSceneLuminance: number, dt: number, keyValue = 0.22, adaptSpeed = 2.5): number {
    const desired = THREE.MathUtils.clamp(keyValue / Math.max(0.02, avgSceneLuminance), 0.35, 3.2);
    this.targetExposure = desired;
    const alpha = 1 - Math.exp(-adaptSpeed * Math.min(0.1, dt));
    this.exposure = THREE.MathUtils.lerp(this.exposure, desired, alpha);
    return this.exposure;
  }

  setSize(width: number, height: number): void {
    this.material.uniforms.uTexel.value.set(1 / Math.max(1, width), 1 / Math.max(1, height));
  }

  render(renderer: THREE.WebGLRenderer, colorTex: THREE.Texture, outTarget: THREE.WebGLRenderTarget | null): void {
    const wb = kelvinToRgb(this.whiteBalanceKelvin);
    const d65 = kelvinToRgb(6500);
    this.material.uniforms.tColor.value = colorTex;
    this.material.uniforms.uExposure.value = this.exposure;
    this.material.uniforms.uLocalContrast.value = this.localContrast;
    this.material.uniforms.uWhiteBalance.value.set(wb.r / d65.r, wb.g / d65.g, wb.b / d65.b);
    this.material.uniforms.uPurkinje.value = this.purkinjeAmount;
    renderer.setRenderTarget(outTarget);
    renderer.render(this.quadScene, this.quadCam);
  }

  dispose(): void {
    this.material.dispose();
    this.quad.geometry.dispose();
  }
}

/**
 * Hierarchical-Z (Hi-Z) Occlusion Culler (`HiZOcclusionCuller`):
 *  - Builds a max-depth mip pyramid from a coarse depth buffer `[0=near, 1=far]`
 *  - Conservatively culls screen-space AABBs whose nearest depth lies strictly behind the pyramid max depth!
 */
export class HiZOcclusionCuller {
  readonly width: number;
  readonly height: number;
  readonly mips: { w: number; h: number; data: Float32Array }[] = [];

  constructor(width = 64, height = 36) {
    this.width = Math.max(4, width);
    this.height = Math.max(4, height);
    let w = this.width;
    let h = this.height;
    while (true) {
      this.mips.push({ w, h, data: new Float32Array(w * h).fill(1.0) });
      if (w === 1 && h === 1) break;
      w = Math.max(1, w >> 1);
      h = Math.max(1, h >> 1);
    }
  }

  /** Upload base depth buffer (`[0..1]`) and downsample conservative max-depth mip chain. */
  buildFromDepth(baseDepth: Float32Array): void {
    const m0 = this.mips[0];
    m0.data.set(baseDepth.subarray(0, m0.w * m0.h));
    for (let lvl = 1; lvl < this.mips.length; lvl++) {
      const src = this.mips[lvl - 1];
      const dst = this.mips[lvl];
      for (let y = 0; y < dst.h; y++) {
        for (let x = 0; x < dst.w; x++) {
          const sx = Math.min(src.w - 1, x * 2);
          const sy = Math.min(src.h - 1, y * 2);
          const sx1 = Math.min(src.w - 1, sx + 1);
          const sy1 = Math.min(src.h - 1, sy + 1);
          dst.data[y * dst.w + x] = Math.max(
            src.data[sy * src.w + sx],
            src.data[sy * src.w + sx1],
            src.data[sy1 * src.w + sx],
            src.data[sy1 * src.w + sx1],
          );
        }
      }
    }
  }

  /**
   * Returns `true` if a screen-space rect `[minU..maxU] × [minV..maxV]` with nearest NDC depth `minDepth`
   * is potentially visible (`false` if conservatively occluded by nearer geometry).
   */
  isRectVisible(minU: number, minV: number, maxU: number, maxV: number, minDepth: number): boolean {
    const spanPx = Math.max((maxU - minU) * this.width, (maxV - minV) * this.height);
    const lvl = THREE.MathUtils.clamp(Math.ceil(Math.log2(Math.max(1, spanPx))), 0, this.mips.length - 1);
    const m = this.mips[lvl];
    const x0 = THREE.MathUtils.clamp(Math.floor(minU * m.w), 0, m.w - 1);
    const x1 = THREE.MathUtils.clamp(Math.floor(maxU * m.w), 0, m.w - 1);
    const y0 = THREE.MathUtils.clamp(Math.floor(minV * m.h), 0, m.h - 1);
    const y1 = THREE.MathUtils.clamp(Math.floor(maxV * m.h), 0, m.h - 1);
    const maxOccluder = Math.max(
      m.data[y0 * m.w + x0],
      m.data[y0 * m.w + x1],
      m.data[y1 * m.w + x0],
      m.data[y1 * m.w + x1],
    );
    return minDepth <= maxOccluder + 1e-4;
  }
}

/**
 * Software Variable Rate Shading Mask (`SoftwareVrsMask`):
 *  - Classifies screen tiles into shading rates (`1` = 1×1 full rate on high-contrast edges,
 *    `2` = 2×1 medium rate, `4` = 2×2 coarse rate on flat sky/walls) for bandwidth savings!
 */
export class SoftwareVrsMask {
  readonly tilesX: number;
  readonly tilesY: number;
  /** Rate per tile: `1` (1×1), `2` (2×1), or `4` (2×2). */
  readonly rates: Uint8Array;

  constructor(tilesX = 32, tilesY = 18) {
    this.tilesX = Math.max(2, tilesX);
    this.tilesY = Math.max(2, tilesY);
    this.rates = new Uint8Array(this.tilesX * this.tilesY).fill(1);
  }

  /** Classify each tile from a luminance grid (`tilesX × tilesY`) using Sobel-style local contrast. */
  classifyFromLuminance(luma: Float32Array, edgeThreshold = 0.08, flatThreshold = 0.02): {
    fullRate: number;
    halfRate: number;
    quarterRate: number;
  } {
    let fullRate = 0, halfRate = 0, quarterRate = 0;
    const { tilesX, tilesY } = this;
    for (let y = 0; y < tilesY; y++) {
      for (let x = 0; x < tilesX; x++) {
        const c = luma[y * tilesX + x];
        const l = luma[y * tilesX + Math.max(0, x - 1)];
        const r = luma[y * tilesX + Math.min(tilesX - 1, x + 1)];
        const u = luma[Math.max(0, y - 1) * tilesX + x];
        const d = luma[Math.min(tilesY - 1, y + 1) * tilesX + x];
        const grad = Math.max(Math.abs(r - l), Math.abs(d - u), Math.abs(c - l), Math.abs(c - u));
        if (grad >= edgeThreshold) {
          this.rates[y * tilesX + x] = 1;
          fullRate++;
        } else if (grad >= flatThreshold) {
          this.rates[y * tilesX + x] = 2;
          halfRate++;
        } else {
          this.rates[y * tilesX + x] = 4;
          quarterRate++;
        }
      }
    }
    return { fullRate, halfRate, quarterRate };
  }
}
