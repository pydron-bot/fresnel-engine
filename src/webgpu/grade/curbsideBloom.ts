/**
 * `curbsideBloom.ts` — Standalone 1:1 port of Curbside's CoD:AW Energy-Conserving Bloom
 * (`energyBloom.ts`: 6-mip half-float pyramid, 13-tap Karis-weighted downsample with soft threshold
 * and `maxLuma` firefly clamp, 9-tap tent upsample, and dynamic day→night threshold/strength curve).
 *
 * Lives in `src/webgpu/grade/` (does not modify `src/webgpu/post/*`).
 */
import * as THREE from 'three/webgpu';
import { clamp, dot, float, Fn, max, min, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';

export const CURBSIDE_BLOOM_DEFAULTS = {
  strength: 0.42,
  radius: 1.15,
  threshold: 0.9,
  knee: 0.45,
  maxLuma: 64,
  mipCount: 6,
} as const;

export interface CurbsideBloomParams {
  strength: number;
  radius: number;
  threshold: number;
  knee: number;
  maxLuma: number;
}

/**
 * 1:1 Curbside day→night bloom ramp (`post.ts:242-246`):
 *  - `threshold = 2.9 + (0.82 - 2.9) * night` (high threshold by day so sunlit roofs stay crisp; low at night so neon pops)
 *  - `strength  = (0.28 + 0.34 * night) * lookBloom`
 */
export function curbsideBloomForNight(night: number, lookBloom = 1): { threshold: number; strength: number } {
  return {
    threshold: 2.9 + (0.82 - 2.9) * night,
    strength: (0.28 + 0.34 * night) * lookBloom,
  };
}

/** CPU reference of `safeColor` + `softThreshold` (matches original `energyBloom.ts` GLSL to < 1e-9). */
export function evalBloomSoftThresholdCpu(
  r: number,
  g: number,
  b: number,
  threshold: number,
  knee = CURBSIDE_BLOOM_DEFAULTS.knee,
  maxLuma = CURBSIDE_BLOOM_DEFAULTS.maxLuma,
  out: [number, number, number] = [0, 0, 0],
): [number, number, number] {
  const cr = Math.min(r >= 0 ? r : 0, maxLuma);
  const cg = Math.min(g >= 0 ? g : 0, maxLuma);
  const cb = Math.min(b >= 0 ? b : 0, maxLuma);
  const br = Math.max(cr, cg, cb);
  const rqRaw = Math.min(2 * knee, Math.max(0, br - threshold + knee));
  const rq = (rqRaw * rqRaw) / Math.max(4 * knee, 1e-4);
  const w = Math.max(0, Math.max(rq, br - threshold) / Math.max(br, 1e-4));
  out[0] = cr * w;
  out[1] = cg * w;
  out[2] = cb * w;
  return out;
}

/** CPU reference of Karis luma weight `1 / (1 + max(luma, 0))` (1:1 with `energyBloom.ts`). */
export function karisWeightCpu(r: number, g: number, b: number): number {
  const luma = r * 0.2126 + g * 0.7152 + b * 0.0722;
  return 1 / (1 + Math.max(luma, 0));
}

/**
 * Standalone multi-mip Energy-Conserving Bloom pass usable on WebGPU or WebGL 2 `WebGPURenderer`.
 * Call `render(renderer, sceneTexture, width, height)` to populate `outputTexture` (mip 0),
 * or composite in TSL via `sceneColor.rgb.add(texture(bloom.outputTexture, uv()).rgb.mul(bloom.uStrength))`.
 */
export class CurbsideEnergyBloom {
  readonly uThreshold = uniform(CURBSIDE_BLOOM_DEFAULTS.threshold);
  readonly uKnee = uniform(CURBSIDE_BLOOM_DEFAULTS.knee);
  readonly uMaxLuma = uniform(CURBSIDE_BLOOM_DEFAULTS.maxLuma);
  readonly uRadius = uniform(CURBSIDE_BLOOM_DEFAULTS.radius);
  readonly uStrength = uniform(CURBSIDE_BLOOM_DEFAULTS.strength);
  private readonly uTexel = uniform(new THREE.Vector2(1 / 512, 1 / 512));
  private readonly uFirstPass = uniform(1);

  private readonly mips: THREE.RenderTarget[] = [];
  private readonly mipCount: number;
  private width = 0;
  private height = 0;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quadGeo = new THREE.PlaneGeometry(2, 2);
  private readonly downMat: THREE.MeshBasicNodeMaterial;
  private readonly upMat: THREE.MeshBasicNodeMaterial;
  private readonly quadMesh: THREE.Mesh;
  private readonly srcTexNode: ReturnType<typeof texture>;
  private readonly dummyTex: THREE.DataTexture;

  constructor(opts: Partial<CurbsideBloomParams & { mipCount: number }> = {}) {
    this.mipCount = Math.max(2, Math.min(8, Math.round(opts.mipCount ?? CURBSIDE_BLOOM_DEFAULTS.mipCount)));
    if (opts.threshold !== undefined) this.uThreshold.value = opts.threshold;
    if (opts.knee !== undefined) this.uKnee.value = opts.knee;
    if (opts.maxLuma !== undefined) this.uMaxLuma.value = opts.maxLuma;
    if (opts.radius !== undefined) this.uRadius.value = opts.radius;
    if (opts.strength !== undefined) this.uStrength.value = opts.strength;

    this.dummyTex = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
    this.dummyTex.needsUpdate = true;
    this.srcTexNode = texture(this.dummyTex);

    const safeTap = (du: number, dv: number) => {
      const sampleUv = clamp(uv().add(vec2(du, dv).mul(this.uTexel)), vec2(0.001), vec2(0.999));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const c = (this.srcTexNode.sample(sampleUv) as any).rgb;
      const clean = min(max(c, vec3(0.0)), vec3(this.uMaxLuma));
      const br = max(clean.r, max(clean.g, clean.b));
      const rq0 = clamp(br.sub(this.uThreshold).add(this.uKnee), float(0.0), this.uKnee.mul(2.0));
      const rq = rq0.mul(rq0).div(max(this.uKnee.mul(4.0), float(1e-4)));
      const w = max(float(0.0), max(rq, br.sub(this.uThreshold)).div(max(br, float(1e-4))));
      const threshed = clean.mul(w);
      return this.uFirstPass.greaterThan(0.5).select(threshed, clean);
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const karis = (c: any) =>
      float(1.0).div(float(1.0).add(max(dot(c, vec3(0.2126, 0.7152, 0.0722)), float(0.0))));

    // 13-tap CoD:AW downsample with 5-box Karis average on pass 0
    this.downMat = new THREE.MeshBasicNodeMaterial({ depthTest: false, depthWrite: false });
    this.downMat.colorNode = Fn(() => {
      const a = safeTap(-2, 2), b = safeTap(0, 2), c = safeTap(2, 2);
      const d = safeTap(-2, 0), e = safeTap(0, 0), f = safeTap(2, 0);
      const g = safeTap(-2, -2), h = safeTap(0, -2), i = safeTap(2, -2);
      const j = safeTap(-1, 1), k = safeTap(1, 1), l = safeTap(-1, -1), m = safeTap(1, -1);

      const g0 = a.add(b).add(d).add(e).mul(0.25);
      const g1 = b.add(c).add(e).add(f).mul(0.25);
      const g2 = d.add(e).add(g).add(h).mul(0.25);
      const g3 = e.add(f).add(h).add(i).mul(0.25);
      const g4 = j.add(k).add(l).add(m).mul(0.25);
      const w0 = karis(g0).mul(0.125);
      const w1 = karis(g1).mul(0.125);
      const w2 = karis(g2).mul(0.125);
      const w3 = karis(g3).mul(0.125);
      const w4 = karis(g4).mul(0.5);
      const karisAvg = g0.mul(w0).add(g1.mul(w1)).add(g2.mul(w2)).add(g3.mul(w3)).add(g4.mul(w4))
        .div(max(w0.add(w1).add(w2).add(w3).add(w4), float(1e-5)));

      const boxAvg = e.mul(0.125)
        .add(a.add(c).add(g).add(i).mul(0.03125))
        .add(b.add(d).add(f).add(h).mul(0.0625))
        .add(j.add(k).add(l).add(m).mul(0.125));

      return vec4(this.uFirstPass.greaterThan(0.5).select(karisAvg, boxAvg), 1.0);
    })();

    // 9-tap tent upsample (additive onto previous mip)
    this.upMat = new THREE.MeshBasicNodeMaterial({
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: THREE.AdditiveBlending,
    });
    this.upMat.colorNode = Fn(() => {
      const r = this.uTexel.mul(this.uRadius);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const tap = (dx: number, dy: number) =>
        (this.srcTexNode.sample(clamp(uv().add(vec2(dx, dy).mul(r)), vec2(0.001), vec2(0.999))) as any).rgb;
      const sum = tap(-1, 1)
        .add(tap(0, 1).mul(2.0))
        .add(tap(1, 1))
        .add(tap(-1, 0).mul(2.0))
        .add(tap(0, 0).mul(4.0))
        .add(tap(1, 0).mul(2.0))
        .add(tap(-1, -1))
        .add(tap(0, -1).mul(2.0))
        .add(tap(1, -1))
        .mul(1.0 / 16.0);
      return vec4(sum, 1.0);
    })();

    this.quadMesh = new THREE.Mesh(this.quadGeo, this.downMat);
    this.quadMesh.frustumCulled = false;
    this.quadScene.add(this.quadMesh);
  }

  /** Set dynamic Curbside day→night bloom curve (`post.ts:242-246`). */
  setNight(night: number, lookBloom = 1): void {
    const { threshold, strength } = curbsideBloomForNight(night, lookBloom);
    this.uThreshold.value = threshold;
    this.uStrength.value = strength;
  }

  /** Mip 0 bloom texture (additive onto linear HDR scene before `agxGradeNode`). */
  get outputTexture(): THREE.Texture {
    return this.mips[0]?.texture ?? this.dummyTex;
  }

  /** Ensure the 6-level half-float mip pyramid matches `(width, height)`. */
  setSize(width: number, height: number): void {
    const w = Math.max(4, Math.round(width));
    const h = Math.max(4, Math.round(height));
    if (w === this.width && h === this.height && this.mips.length === this.mipCount) return;
    this.width = w;
    this.height = h;
    for (const rt of this.mips) rt.dispose();
    this.mips.length = 0;
    let mw = w;
    let mh = h;
    for (let i = 0; i < this.mipCount; i++) {
      mw = Math.max(2, Math.floor(mw / 2));
      mh = Math.max(2, Math.floor(mh / 2));
      const rt = new THREE.RenderTarget(mw, mh, {
        type: THREE.HalfFloatType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
      });
      rt.texture.generateMipmaps = false;
      this.mips.push(rt);
    }
  }

  /** Execute downsample + additive tent upsample into `this.outputTexture`. */
  render(renderer: THREE.WebGPURenderer, sceneTexture: THREE.Texture, width: number, height: number): void {
    this.setSize(width, height);
    const prevTarget = renderer.getRenderTarget();
    const prevAutoClear = renderer.autoClear;
    const prevTone = renderer.toneMapping;
    renderer.autoClear = false;
    renderer.toneMapping = THREE.NoToneMapping;

    try {
      // 1. Downsample chain (i = 0..mipCount-1)
      this.quadMesh.material = this.downMat;
      let srcTex: THREE.Texture = sceneTexture;
      let srcW = this.width;
      let srcH = this.height;
      for (let i = 0; i < this.mipCount; i++) {
        this.srcTexNode.value = srcTex;
        this.uTexel.value.set(1 / srcW, 1 / srcH);
        this.uFirstPass.value = i === 0 ? 1 : 0;
        renderer.setRenderTarget(this.mips[i]);
        renderer.render(this.quadScene, this.quadCam);
        srcTex = this.mips[i].texture;
        srcW = this.mips[i].width;
        srcH = this.mips[i].height;
      }

      // 2. Additive 9-tap tent upsample chain (i = mipCount-1..1)
      this.quadMesh.material = this.upMat;
      for (let i = this.mipCount - 1; i >= 1; i--) {
        const src = this.mips[i];
        const dst = this.mips[i - 1];
        this.srcTexNode.value = src.texture;
        this.uTexel.value.set(1 / src.width, 1 / src.height);
        renderer.setRenderTarget(dst);
        renderer.render(this.quadScene, this.quadCam);
      }
    } finally {
      renderer.setRenderTarget(prevTarget);
      renderer.autoClear = prevAutoClear;
      renderer.toneMapping = prevTone;
    }
  }

  dispose(): void {
    for (const rt of this.mips) rt.dispose();
    this.mips.length = 0;
    this.quadGeo.dispose();
    this.downMat.dispose();
    this.upMat.dispose();
    this.dummyTex.dispose();
  }
}
