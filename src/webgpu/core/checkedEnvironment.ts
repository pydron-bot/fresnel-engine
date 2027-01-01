/**
 * An environment map that is only ever replaced by one that was looked at. A single NaN in it draws every standard
 * material black, and a sky that re-bakes into the texture in use has nothing to fall back to.
 *
 * Each bake goes into a spare target, is read back without waiting (`textureCheck.ts`), and is copied over the one in
 * use when it turned out good, some frames later. The materials keep one texture throughout: a new one would rebuild
 * every lit material. A bad bake is dropped and made again; the last good one stays.
 *
 * The first bake has nothing to wait behind, so it is in use at once. If it turns out bad it is wiped: without an
 * environment, sun and fill still light everything.
 *
 * A bake drawn over some frames gets its target from {@link CheckedEnvironment.begin} and is looked at once it is whole
 * ({@link CheckedEnvironment.finish}): until then the materials have the one before it.
 */
import * as THREE from 'three/webgpu';
import { lightingHealth, noteLighting } from '../../core/lightingHealth';
import { gpuIdle } from './gpuIdle';
import { checkTexture, type Verdict, type Within } from './textureCheck';

/** Bad bakes in a row that are made again at once. */
const TRIES = 3;
/** Asked for the next bake this many times (once a frame) without an answer about the last: there won't be one. */
const PATIENCE = 240;

export class CheckedEnvironment {
  private live: THREE.RenderTarget | null = null;
  private spare: THREE.RenderTarget | null = null;
  /** Being drawn over some frames ({@link begin}): one of the two. */
  private open: THREE.RenderTarget | null = null;
  private asked = 0;
  /** Counts up from 0 while a bake is being looked at, else -1. */
  private waiting = -1;
  private bad = 0;
  private disposed = false;
  private state = undefined as unknown as THREE.RendererUtils.RendererState;

  /** `draw` bakes into the target it is given, or into a new one. */
  constructor(
    private readonly renderer: THREE.WebGPURenderer,
    private readonly draw: (into: THREE.RenderTarget | null) => THREE.RenderTarget,
    /** Where its own draws belong: they come between frames, when the renderer may have another world up. */
    private readonly within: Within = (fn) => fn(),
  ) {}

  /** The texture for the materials: the same one from the first bake on. */
  get texture(): THREE.Texture | null {
    return this.live?.texture ?? null;
  }

  /** The last bake was bad: make it again. */
  again = false;

  /** A whole bake is still being looked at. */
  get looking(): boolean {
    return this.waiting >= 0;
  }

  /**
   * False, and nothing is drawn, while the last bake is still being looked at: ask again next frame. With `now` that
   * bake is dropped for this one. One begun and not finished is drawn over.
   */
  bake(now = false): boolean {
    if (!this.free(now)) return false;
    this.again = false;
    const baked = this.draw(this.open ?? (this.live ? this.spare : null));
    this.open = null;
    this.take(baked);
    this.look(baked);
    return true;
  }

  /** The target for a bake drawn over some frames (from `make` if there is none yet); null when {@link bake} would say false. */
  begin(make: () => THREE.RenderTarget, now = false): THREE.RenderTarget | null {
    if (!this.free(now)) return null;
    this.again = false;
    if (!this.open) this.take((this.open = (this.live ? this.spare : null) ?? make()));
    return this.open;
  }

  /** What was {@link begin}ned is whole: look at it. */
  finish(): void {
    const baked = this.open;
    this.open = null;
    if (baked && !this.disposed) this.look(baked);
  }

  private free(now: boolean): boolean {
    if (this.disposed) return false;
    if (now) this.waiting = -1;
    if (this.waiting >= 0 && ++this.waiting > PATIENCE) this.settle('unread');
    return this.waiting < 0;
  }

  private take(baked: THREE.RenderTarget): void {
    // Whoever frees the targets (a game that changes its world does) also calls off the check of what was in them.
    if (!baked.hasEventListener('dispose', this.drop)) baked.addEventListener('dispose', this.drop);
    if (!this.live) this.live = baked;
    else if (baked !== this.live) this.spare = baked;
  }

  private look(baked: THREE.RenderTarget): void {
    this.waiting = 0;
    const asked = ++this.asked;
    void checkTexture(this.renderer, baked.texture, undefined, () => asked !== this.asked, this.within).then((verdict) => {
      if (asked === this.asked) this.within(() => this.settle(verdict));
    });
  }

  private readonly drop = (): void => {
    this.waiting = -1;
    this.asked++;
  };

  private settle(verdict: Verdict): void {
    this.drop();
    if (verdict === 'good') {
      lightingHealth.good++;
      this.bad = 0;
      this.publish();
      this.releaseSpare();
      return;
    }
    this.bad++;
    if (verdict === 'unread') lightingHealth.unread++;
    else lightingHealth.refused++;
    // Black all over, or can't be read, time after time: that is how it is here, not a fault to wait out.
    const take = verdict !== 'broken' && this.bad >= TRIES;
    this.again = this.bad < TRIES;
    if (this.bad <= TRIES) {
      const done = take ? 'used as it is' : this.spare ? 'refused, the one before it stays' : verdict === 'broken' ? 'wiped' : 'baked again';
      noteLighting(`the sky's environment was ${verdict} on the GPU: ${done}`);
    }
    if (take) {
      this.publish();
      this.releaseSpare();
    }
    // (Also the spare: a bake doesn't draw on every pixel, and what is left between would be found broken again.)
    else if (verdict === 'broken') this.wipe(this.spare ?? this.live);
  }

  /** Free the idle staging cubemap after GPU copy finishes (never during retries or in-flight bakes). */
  private releaseSpare(): void {
    const spare = this.spare;
    if (!spare || this.open === spare) return;
    const seq = this.asked;
    void gpuIdle(this.renderer).then(() => {
      if (this.disposed || this.spare !== spare || this.open === spare || this.asked !== seq) return;
      spare.removeEventListener('dispose', this.drop);
      spare.dispose();
      this.spare = null;
    });
  }

  private publish(): void {
    if (!this.spare || !this.live) return;
    const src = this.spare.texture;
    const dst = this.live.texture;
    if ((src as { isCubeTexture?: boolean }).isCubeTexture !== true) {
      this.renderer.copyTextureToTexture(src, dst);
      return;
    }
    const levels = Math.max(1, src.mipmaps?.length || 1);
    const be = (this.renderer as unknown as {
      backend?: {
        isWebGPUBackend?: boolean;
        gl?: WebGL2RenderingContext;
        state?: {
          currentBoundFramebuffers?: Record<number, WebGLFramebuffer | null>;
          bindFramebuffer?: (target: number, fb: WebGLFramebuffer | null) => void;
          bindTexture?: (target: number, tex: WebGLTexture | null) => void;
        };
        get?(o: object): { textureGPU?: WebGLTexture };
      };
    }).backend;
    if (be?.gl && be.get) {
      // WebGL 2's `copyTextureToTexture` in three r188 passes `TEXTURE_CUBE_MAP` to `glFramebufferTexture2D` /
      // `copyTexSubImage2D`, which fails. Copy each face and mip explicitly into the live cube texture.
      const { gl, state } = be;
      const srcGPU = be.get(src)?.textureGPU;
      const dstGPU = be.get(dst)?.textureGPU;
      if (!srcGPU || !dstGPU) return;
      const fb = gl.createFramebuffer();
      if (!fb) return;
      const prevRead = state?.currentBoundFramebuffers?.[gl.READ_FRAMEBUFFER] ?? null;
      try {
        if (state?.bindFramebuffer) state.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
        else gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
        if (state?.bindTexture) state.bindTexture(gl.TEXTURE_CUBE_MAP, dstGPU);
        else gl.bindTexture(gl.TEXTURE_CUBE_MAP, dstGPU);
        for (let mip = 0; mip < levels; mip++) {
          const w = Math.max(1, (src.mipmaps?.[mip] as { width?: number } | undefined)?.width ?? (this.spare.width >> mip));
          const h = Math.max(1, (src.mipmaps?.[mip] as { height?: number } | undefined)?.height ?? (this.spare.height >> mip));
          for (let face = 0; face < 6; face++) {
            const target = gl.TEXTURE_CUBE_MAP_POSITIVE_X + face;
            gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, target, srcGPU, mip);
            gl.copyTexSubImage2D(target, mip, 0, 0, 0, 0, w, h);
          }
        }
      } finally {
        gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X, null, 0);
        if (state?.bindFramebuffer) state.bindFramebuffer(gl.READ_FRAMEBUFFER, prevRead);
        else gl.bindFramebuffer(gl.READ_FRAMEBUFFER, prevRead);
        gl.deleteFramebuffer(fb);
      }
      return;
    }
    const zero = new THREE.Vector3(0, 0, 0);
    for (let mip = 0; mip < levels; mip++) {
      const w = Math.max(1, (src.mipmaps?.[mip] as { width?: number } | undefined)?.width ?? (this.spare.width >> mip));
      const h = Math.max(1, (src.mipmaps?.[mip] as { height?: number } | undefined)?.height ?? (this.spare.height >> mip));
      this.renderer.copyTextureToTexture(src, dst, new THREE.Box3(zero, new THREE.Vector3(w, h, 6)), zero, mip, mip);
    }
  }

  private wipe(target: THREE.RenderTarget | null): void {
    this.state = THREE.RendererUtils.resetRendererState(this.renderer, this.state);
    this.renderer.setRenderTarget(target);
    this.renderer.clear();
    THREE.RendererUtils.restoreRendererState(this.renderer, this.state);
  }

  dispose(): void {
    this.disposed = true;
    this.drop();
    for (const rt of [this.live, this.spare, this.open]) {
      rt?.dispose();
      // (A material somewhere may keep the texture, so its target: not this, and the world `draw` belongs to, as well.)
      rt?.removeEventListener('dispose', this.drop);
    }
  }
}
