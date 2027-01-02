/**
 * Energy-conserving bloom, as in Call of Duty: Advanced Warfare (Jorge
 * Jimenez, "Next Generation Post Processing in Call of Duty: Advanced
 * Warfare", SIGGRAPH 2014) and RDR2: no brightness threshold. The frame is
 * shrunk down a chain of half-size copies with a 13-tap filter, then grown
 * back up with a 3×3 tent filter, each level added onto the next bigger one.
 * The result is a wide, soft glow of EVERYTHING, mixed in at a few percent:
 * bright things bloom because they are bright, not because they pass a cut-off,
 * so there is no threshold to tune between day and night.
 *
 * Built as a TSL Node like three's BloomNode: the passes are drawn in updateBefore(), and the node's value is
 * the frame lerped toward the bloom.
 *
 * `mode: 'threshold'` is the same pyramid as Curbside's `EnergyBloomPass` draws it: every level down with the 13-tap
 * filter (level 0 Karis-weighted per 4-tap box), the first one through a soft threshold (`threshold`, `knee`) after
 * capping each tap at `maxLuma`, the tent upsample spread by `radius`, and the bloom ADDED to the frame at `strength`.
 * Threshold and strength are uniforms (a day → night ramp never recompiles).
 */
import * as THREE from 'three/webgpu';
import { context, float, Fn, max, min, mix, select, texture, uniform, uv, vec2, vec3, vec4, clamp, dot } from 'three/tsl';

/** TSL node graphs here mix many node types; typed loosely, checked by building them (both backends). */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const quad = new THREE.QuadMesh(new THREE.NodeMaterial());
let state = undefined as unknown as THREE.RendererUtils.RendererState;

/** Where the first level's 13 taps are, in pixels of the frame. */
const FIRST_TAPS: readonly (readonly [number, number])[] = [
  [-2, 2], [0, 2], [2, 2], [-1, 1], [1, 1], [-2, 0], [0, 0], [2, 0], [-1, -1], [1, -1], [-2, -2], [0, -2], [2, -2],
];

/** Reads the frame at a UV and each of the offsets from it (whole pixels), in their order. */
export type BloomTaps = (at: N, offsets: readonly (readonly [number, number])[]) => N[];

/**
 * {@link BloomTaps} of a full-size copy without drawing the copy: what its linear filter would give. `pixel` is what the
 * copy would hold at the middle of one of its pixels, `size` its size. Each pixel is worked out first and blended after
 * (a clamp in `pixel` then holds per pixel), and only once: whole-pixel offsets share their pixels and their weights.
 * Past an edge the edge's pixel counts (clamp to edge). Node methods only, so that a test can run it on plain numbers.
 */
export function readsOfCopy(pixel: (x: N, y: N) => N, size: N, at: N, offsets: readonly (readonly [number, number])[]): N[] {
  const p = at.mul(size).sub(0.5).toVar();
  const first = p.floor().toVar(), f = p.sub(first).toVar();
  const middles = (axis: 'x' | 'y', i: number) => {
    const of = new Map<number, N>();
    for (const o of offsets) for (const k of [o[i], o[i] + 1]) {
      if (!of.has(k)) of.set(k, first[axis].add(k).clamp(0, size[axis].sub(1)).add(0.5).div(size[axis]).toVar());
    }
    return of;
  };
  const xs = middles('x', 0), ys = middles('y', 1);
  const seen = new Map<string, N>();
  const at1 = (x: number, y: number): N => {
    const key = `${x},${y}`;
    if (!seen.has(key)) seen.set(key, pixel(xs.get(x), ys.get(y)).toVar());
    return seen.get(key);
  };
  const blend = (a: N, b: N, t: N): N => a.add(b.sub(a).mul(t));
  return offsets.map(([x, y]) => blend(blend(at1(x, y), at1(x + 1, y), f.x), blend(at1(x, y + 1), at1(x + 1, y + 1), f.x), f.y));
}

/** Finite and non-negative: one NaN would spread through all seven levels and black out the frame. */
const safe = (sample: N): N => {
  // Keep Tint from lowering nested component reads such as texel.xyz.x.
  const c = sample.toVar();
  const t = c.r.add(c.g).add(c.b);
  return select(t.greaterThanEqual(0).and(t.lessThan(1.0e30)), clamp(c, 0, 6.0e4), vec3(0));
};

export class EnergyBloomNode extends THREE.Node {
  static get type(): string { return 'EnergyBloomNode'; }
  readonly strength = uniform(0.06);
  /** 'threshold' mode: the soft threshold's radiance, its knee, the firefly cap, and the upsample's spread (texels). */
  readonly threshold = uniform(0.9);
  readonly knee = uniform(0.45);
  readonly maxLuma = uniform(64);
  readonly radius = uniform(1.15);
  private readonly levels: THREE.RenderTarget[] = [];
  private readonly src: THREE.RenderTarget | null;
  private readonly directTex: THREE.TextureNode | null;
  private readonly srcTex: N;
  /** The frame at a UV: the source texture's sample, or (6.21.0) the caller's `sampleSource`. */
  private readonly sampleSrc: (at: N) => N;
  private readonly downTex: N;
  private readonly upTex: N;
  private readonly texel = uniform(new THREE.Vector2());
  private readonly copyMat: THREE.NodeMaterial | null;
  private readonly downKarisMat = new THREE.NodeMaterial();
  private readonly downMat = new THREE.NodeMaterial();
  private readonly downBoxMat = new THREE.NodeMaterial();
  private readonly upMat = new THREE.NodeMaterial();
  private readonly size = new THREE.Vector2();
  /**
   * 6.21.0: draw the copy and the levels down without clearing their targets first (each quad writes every pixel).
   * For immediate-mode GPUs (`post.ts` `immediateModeGpu`), where a clear costs a pass over the target.
   */
  skipClears = false;
  private lastW = 0;
  private lastH = 0;
  private lastFrameId = -1;
  private built = false;

  /**
   * RDR2 and CoD:AW use 6–7 levels: 6 levels reach W/64 (soft wide glow across the frame) with lower iGPU bandwidth.
   * `sampleSource` (6.21.0): the input read at any UV, built from textures (the late layer's composite over its
   * scene-colour copy): the first level down and the composite read it there, and the full-resolution copy of the
   * input that bloom otherwise draws first (~0.4 ms on High at 1280×720 on a P1000) goes away. `input` is then unused.
   * `sampleTaps`: the first level's taps, where `sampleSource` is exact only in the middle of a pixel (they fall between).
   */
  constructor(private readonly input: N, readonly count = 6, readonly mode: 'energy' | 'threshold' = 'energy', sampleSource?: (at: N) => N, private readonly sampleTaps?: BloomTaps) {
    super('vec4');
    const rt = (name: string) => {
      const r = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
      r.texture.name = name;
      r.texture.minFilter = r.texture.magFilter = THREE.LinearFilter;
      r.texture.generateMipmaps = false;
      return r;
    };
    // If the input is already backed by a texture (e.g. TRAA or DoF output), sample it directly and skip the full-res copy pass.
    const existing: THREE.TextureNode | null = input?.isTextureNode ? input
      : typeof input?.getTextureNode === 'function' ? input.getTextureNode() : null;
    this.directTex = existing;
    const copy = !existing && !sampleSource;
    this.src = copy ? rt('bloom: source') : null;
    this.copyMat = copy ? new THREE.NodeMaterial() : null;
    for (let i = 0; i < count; i++) this.levels.push(rt(`bloom: level ${i}`));
    this.srcTex = existing ?? (this.src ? texture(this.src.texture) : null);
    this.sampleSrc = this.srcTex ? (at: N) => this.srcTex.sample(at) : sampleSource!;
    // Levels 1… read the level above through this node (its value is swapped per level in updateBefore).
    this.downTex = texture(existing ? existing.value : this.src ? this.src.texture : this.levels[0].texture);
    this.upTex = texture(this.levels[0].texture);
    this.updateBeforeType = THREE.NodeUpdateType.FRAME;
  }

  private setSize(w: number, h: number): void {
    if (w === this.lastW && h === this.lastH) return;
    this.lastW = w;
    this.lastH = h;
    this.src?.setSize(w, h);
    for (const l of this.levels) {
      w = Math.max(1, Math.round(w / 2));
      h = Math.max(1, Math.round(h / 2));
      l.setSize(w, h);
    }
  }

  /**
   * Expose the existing full-res pre-bloom texture node so downstream passes (e.g. LocalTonemapNode) avoid a duplicate
   * RTT copy. Null when built with `sampleSource` (there is no such texture).
   */
  getSourceTextureNode(): N {
    return this.srcTex;
  }

  updateBefore(frame: THREE.NodeFrame): undefined {
    if (frame.frameId === this.lastFrameId) return undefined;
    this.lastFrameId = frame.frameId;
    const renderer = frame.renderer as THREE.Renderer;
    state = THREE.RendererUtils.resetRendererState(renderer, state);
    renderer.autoClear = !this.skipClears;
    renderer.getDrawingBufferSize(this.size);
    this.setSize(this.size.x, this.size.y);
    let fromW = this.size.x, fromH = this.size.y;
    if (this.src) {
      // The frame as it is (the node's input is a chain of nodes, which can't be read at an offset).
      renderer.setRenderTarget(this.src!);
      quad.material = this.copyMat!;
      quad.render(renderer);
      fromW = this.src!.width;
      fromH = this.src!.height;
    }
    // Level 0 reads directly from this.srcTex (which is either this.directTex — triggering its PassNode updateBefore
    // before rendering — or this.src.texture), then levels 1..N-1 chain through this.downTex.
    quad.material = this.downKarisMat;
    this.texel.value.set(1 / fromW, 1 / fromH);
    renderer.setRenderTarget(this.levels[0]);
    quad.render(renderer);

    for (let i = 1; i < this.levels.length; i++) {
      // 13-tap Jimenez filter on level 1 (where aliasing matters), fast 4-tap bilinear box on deeper blurred mips
      // (threshold mode: 13 taps all the way down, as Curbside's pass does).
      quad.material = i === 1 || this.mode === 'threshold' ? this.downMat : this.downBoxMat;
      const prev = this.levels[i - 1], rt = this.levels[i];
      (this.downTex as unknown as THREE.TextureNode).value = prev.texture;
      this.texel.value.set(1 / prev.width, 1 / prev.height);
      renderer.setRenderTarget(rt);
      quad.render(renderer);
    }
    // Up: tent-filter each level and add it onto the next bigger one, so level 0 ends up holding the sum of all.
    quad.material = this.upMat;
    renderer.autoClear = false;
    for (let i = this.levels.length - 1; i > 0; i--) {
      const l = this.levels[i];
      (this.upTex as unknown as THREE.TextureNode).value = l.texture;
      this.texel.value.set(1 / l.width, 1 / l.height);
      renderer.setRenderTarget(this.levels[i - 1]);
      quad.render(renderer);
    }
    THREE.RendererUtils.restoreRendererState(renderer, state);
    return undefined;
  }

  setup(builder: THREE.NodeBuilder): N {
    const threshold = this.mode === 'threshold';
    if (!this.built) {
      this.built = true;
      const shared = context((builder as N).getSharedContext());
      if (this.copyMat) {
        this.copyMat.contextNode = shared;
        this.copyMat.fragmentNode = this.input;
        this.copyMat.needsUpdate = true;
      }

      /** 13 taps in 5 overlapping 4-tap boxes (CoD:AW). Level 0 weights each tap once by 1/(1+luma) (Karis average)
       *  and guards NaNs; deeper levels skip both since level 0 is already finite and energy-bounded. */
      /** Soft knee threshold (Curbside's `softThreshold`): keeps what is over `threshold`, eased in over `knee`. */
      const soft = (c: N): N => {
        const br = max(c.r, max(c.g, c.b));
        const rq0 = clamp(br.sub(this.threshold).add(this.knee), 0, this.knee.mul(2));
        const rq = rq0.mul(rq0).div(max(this.knee.mul(4), 1e-4));
        const w = max(rq, br.sub(this.threshold)).div(max(br, 1e-4));
        return c.mul(max(w, 0));
      };
      const makeDown = (karis: boolean) => Fn(() => {
        const first = karis ? this.sampleTaps?.(uv(), FIRST_TAPS) : undefined;
        const tap = (x: number, y: number) => {
          const at = uv().add(vec2(x, y).mul(this.texel));
          const raw = (first ? first[FIRST_TAPS.findIndex((t) => t[0] === x && t[1] === y)] : karis ? this.sampleSrc(at) : this.downTex.sample(at)).rgb;
          if (karis && threshold) return soft(min(safe(raw), vec3(this.maxLuma))).toVar();
          return (karis ? safe(raw) : raw).toVar();
        };
        const A = tap(-2, 2), B = tap(0, 2), C = tap(2, 2);
        const D = tap(-1, 1), E = tap(1, 1);
        const F = tap(-2, 0), G = tap(0, 0), H = tap(2, 0);
        const I = tap(-1, -1), J = tap(1, -1);
        const K = tap(-2, -2), L = tap(0, -2), M = tap(2, -2);
        if (!karis) {
          const c0 = D.add(E).add(I).add(J).mul(0.125);
          const c1 = A.add(B).add(F).add(G);
          const c2 = B.add(C).add(G).add(H);
          const c3 = F.add(G).add(K).add(L);
          const c4 = G.add(H).add(L).add(M);
          return vec4(c0.add(c1.add(c2).add(c3).add(c4).mul(0.03125)), 1);
        }
        // Curbside's pass: each 4-tap box averaged, then the boxes Karis-weighted (inner box 0.5, the four 0.125).
        const kw = (c: N) => float(1).div(max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 0).add(1)).toVar();
        if (threshold) {
          const g0 = A.add(B).add(F).add(G).mul(0.25), g1 = B.add(C).add(G).add(H).mul(0.25);
          const g2 = F.add(G).add(K).add(L).mul(0.25), g3 = G.add(H).add(L).add(M).mul(0.25);
          const g4 = D.add(E).add(I).add(J).mul(0.25);
          const w0 = kw(g0).mul(0.125), w1 = kw(g1).mul(0.125), w2 = kw(g2).mul(0.125), w3 = kw(g3).mul(0.125), w4 = kw(g4).mul(0.5);
          const sum = g0.mul(w0).add(g1.mul(w1)).add(g2.mul(w2)).add(g3.mul(w3)).add(g4.mul(w4));
          return vec4(sum.div(max(w0.add(w1).add(w2).add(w3).add(w4), 1e-5)), 1);
        }
        // Compute each tap's Karis weight once (shared taps B, F, G, H, L are reused across boxes).
        const wA = kw(A), wB = kw(B), wC = kw(C);
        const wD = kw(D), wE = kw(E);
        const wF = kw(F), wG = kw(G), wH = kw(H);
        const wI = kw(I), wJ = kw(J);
        const wK = kw(K), wL = kw(L), wM = kw(M);
        const box = (a: N, wa: N, b: N, wb: N, c: N, wc: N, d: N, wd: N): N =>
          a.mul(wa).add(b.mul(wb)).add(c.mul(wc)).add(d.mul(wd)).div(wa.add(wb).add(wc).add(wd));
        const c0 = box(D, wD, E, wE, I, wI, J, wJ);
        const c1 = box(A, wA, B, wB, F, wF, G, wG);
        const c2 = box(B, wB, C, wC, G, wG, H, wH);
        const c3 = box(F, wF, G, wG, K, wK, L, wL);
        const c4 = box(G, wG, H, wH, L, wL, M, wM);
        return vec4(c0.mul(0.5).add(c1.add(c2).add(c3).add(c4).mul(0.125)), 1);
      });
      this.downKarisMat.contextNode = shared;
      this.downKarisMat.fragmentNode = makeDown(true)();
      this.downKarisMat.needsUpdate = true;
      this.downMat.contextNode = shared;
      this.downMat.fragmentNode = makeDown(false)();
      this.downMat.needsUpdate = true;
      const downBox = Fn(() => {
        const s = (x: number, y: number) => this.downTex.sample(uv().add(vec2(x, y).mul(this.texel))).rgb;
        return vec4(s(-1, -1).add(s(1, -1)).add(s(-1, 1)).add(s(1, 1)).mul(0.25), 1);
      });
      this.downBoxMat.contextNode = shared;
      this.downBoxMat.fragmentNode = downBox();
      this.downBoxMat.needsUpdate = true;

      /** 3×3 tent, added (by blending) onto the next bigger level (threshold mode: its taps `radius` texels apart). */
      const step = threshold ? this.texel.mul(this.radius) : this.texel;
      const up = Fn(() => {
        const s = (x: number, y: number) => this.upTex.sample(uv().add(vec2(x, y).mul(step))).rgb;
        const c = s(0, 0).mul(4)
          .add(s(-1, 0).add(s(1, 0)).add(s(0, -1)).add(s(0, 1)).mul(2))
          .add(s(-1, -1)).add(s(1, -1)).add(s(-1, 1)).add(s(1, 1));
        return vec4(c.div(16), 1);
      });
      Object.assign(this.upMat, {
        blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
        depthTest: false, depthWrite: false,
      });
      this.upMat.contextNode = shared;
      this.upMat.fragmentNode = up();
      this.upMat.needsUpdate = true;
    }

    if (threshold) {
      // Curbside's composite: the frame plus the bloom at `strength`.
      return Fn(() => {
        const c = this.sampleSrc(uv());
        const b = texture(this.levels[0].texture).sample(uv()).rgb.toVar();
        const t = b.r.add(b.g).add(b.b);
        const bb = select(t.greaterThanEqual(0).and(t.lessThan(1.0e30)), b, vec3(0));
        return vec4(c.rgb.add(bb.mul(this.strength)), c.a);
      })();
    }
    // Lerp the frame toward the bloom: energy is moved, not added. Never let a bad bloom texel replace the image.
    return Fn(() => {
      const c = this.sampleSrc(uv());
      const b = texture(this.levels[0].texture).sample(uv()).rgb.div(this.count);
      const t = b.r.add(b.g).add(b.b);
      const bb = select(t.greaterThanEqual(0).and(t.lessThan(1.0e30)), b, c.rgb);
      return vec4(mix(c.rgb, bb, this.strength), c.a);
    })();
  }

  dispose(): void {
    this.src?.dispose();
    for (const l of this.levels) l.dispose();
    this.copyMat?.dispose();
    this.downKarisMat.dispose();
    this.downMat.dispose();
    this.downBoxMat.dispose();
    this.upMat.dispose();
    super.dispose();
  }
}
