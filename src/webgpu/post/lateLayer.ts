/**
 * Fresnel Engine — the post chain's late layer (`src/webgpu/post/lateLayer.ts`).
 *
 * A second, small scene drawn by its own pass **after** TAA / TAAU and motion blur and composited over the image
 * (premultiplied "over") before depth of field, bloom and tone mapping. What is in it:
 *  - writes no velocity (the pass has no MRT), so motion blur never smears it and it never smears what is behind it;
 *  - is not in the TAA history, so it never ghosts or trails;
 *  - still blooms and is tone-mapped with the rest of the frame (it is composited in HDR, before bloom);
 *  - may render at a lower resolution than the frame (`resolutionScale`), which is what transparent overdraw wants;
 *  - is occluded by the world through the depth texture the chain hands it (`sceneDepth`: the scene or pre-pass
 *    depth), which its materials compare against themselves — soft particles, not a hard depth test.
 * Its materials output premultiplied colour (`rgb · a`, `a`), so additive light (`a = 0`) and occluding smoke
 * (`a > 0`) share one blend mode and one draw. Used by `vfx/effects.ts` (`EffectsSystem`); any game may build its own.
 *
 * When `active` is false the pass draws nothing and the composite adds nothing (a uniform, no rebuild). Prewarm:
 * during `GamePipeline.prewarm`'s frames the pass calls `forPrewarm()` (make every mesh drawable) around its render,
 * so its pipelines compile with the rest. Attach the layer (`GamePipeline.setLateLayer`) before `prewarm`: attaching
 * it later rebuilds the chain.
 */
import * as THREE from 'three/webgpu';
import { screenUV, texture, uniform } from 'three/tsl';
import { compileAhead } from '../core/compileAhead';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export interface LateLayer {
  /** The layer's own scene (nothing in it is in the main scene). */
  readonly scene: THREE.Scene;
  /** Texture node the layer's materials read scene depth from; the chain points it at its depth texture. */
  readonly sceneDepth: N;
  /**
   * Texture node the layer's materials read the scene colour (before the layer) from, for refraction / heat haze, or
   * null if none of them does (then the chain does not copy the colour: one full-screen pass less).
   */
  readonly sceneColor: N | null;
  /**
   * When `sceneColor` is non-null, whether any active effect needs it this frame. Returning false lets the post
   * chain shrink its scene-colour copy to 1×1 without rebuilding pipelines (zero cost when idle). Defaults to true.
   */
  readonly sceneColorNeeded?: boolean;
  /**
   * Whether the late pass allocates its own hardware depth attachment (read when the chain is built). Built-in effects (`EffectsSystem`, `LensFlares`,
   * `FireVolume`) set `depthTest: false, depthWrite: false` and read `sceneDepth` manually; defaults to true so
   * pre-baked shader books targeting depth-attached passes keep matching without extra compiles.
   */
  readonly needsDepthBuffer?: boolean;
  /**
   * Texture node whose `a` is how much of the sky shows through the drawn clouds (1: clear), for lights that stand in
   * the sky. The chain points it at this frame's volumetric clouds, or at a clear sky where it draws none.
   */
  readonly sceneClouds?: N;
  /** Resolution of the late pass relative to the frame (1 = full; 0.5 = half each way). */
  readonly resolutionScale: number;
  /** Anything to draw this frame. */
  readonly active: boolean;
  /** Make every mesh drawable for a prewarm frame (visible, at least one instance); returns the undo. */
  forPrewarm(): () => void;
  /** Small draws of its own, once this frame's depth is there and before the layer draws (`prewarm`: draw them all). */
  beforeDraw?(renderer: THREE.Renderer, prewarm: boolean): void;
  /**
   * Something that came after `prewarm` is to be compiled before it is first drawn: who to hand the compiling to, or
   * null. Asked once a frame; the pass then goes through the whole layer without drawing (`core/compileAhead.ts`).
   */
  takeCompileAhead?(): ((ready: Promise<void>) => void) | null;
}

/**
 * The `sceneDepth` node for a late layer: a depth texture read at the fragment's screen position, pointed at a 1×1
 * placeholder until the chain hands it the real one (same node: materials built on it see the swap).
 */
export function placeholderDepthNode(): N {
  const d = new THREE.DepthTexture(1, 1);
  d.name = 'late layer: placeholder depth';
  return texture(d, screenUV);
}

const clearCol = new THREE.Color();

/**
 * The late pass: a `PassNode` that clears to transparent black, skips its render while the layer is idle, and
 * forces the layer drawable in prewarm frames. `uOn` is 1 when this frame's render ran.
 */
export class LateLayerPassNode extends THREE.PassNode {
  readonly uOn = uniform(0);
  private readonly layer: LateLayer;
  private readonly isPrewarming: () => boolean;

  constructor(layer: LateLayer, camera: THREE.Camera, isPrewarming: () => boolean) {
    super(THREE.PassNode.COLOR, layer.scene, camera, { samples: 0, depthBuffer: layer.needsDepthBuffer !== false });
    this.layer = layer;
    this.isPrewarming = isPrewarming;
    (this as N).diagName = 'late layer';
    if (layer.resolutionScale < 0.999) this.setResolutionScale(Math.max(0.25, layer.resolutionScale));
  }

  updateBefore(frame: THREE.NodeFrame): boolean | undefined {
    const prewarm = this.isPrewarming();
    const ahead = prewarm ? null : this.layer.takeCompileAhead?.();
    if (ahead) ahead(this.compile(frame));
    if (!this.layer.active && !prewarm) {
      this.uOn.value = 0;
      return undefined;
    }
    const r = frame.renderer as THREE.Renderer;
    this.layer.beforeDraw?.(r, prewarm);
    r.getClearColor(clearCol);
    const alpha = r.getClearAlpha();
    r.setClearColor(0x000000, 0);
    const undo = prewarm ? this.layer.forPrewarm() : null;
    try {
      super.updateBefore(frame);
    } finally {
      undo?.();
      r.setClearColor(clearCol, alpha);
    }
    this.uOn.value = 1;
    return undefined;
  }

  /** Every pipeline of the layer, made for this very pass. What is there already costs next to nothing. */
  private compile(frame: THREE.NodeFrame): Promise<void> {
    const undo = this.layer.forPrewarm();
    try {
      return compileAhead(frame.renderer as unknown as THREE.WebGPURenderer, () => {
        this.layer.beforeDraw?.(frame.renderer as unknown as THREE.Renderer, true); // (What an extra draws aside, `LensFlares`, too.)
        super.updateBefore(frame);
      });
    } catch (error) {
      return Promise.reject(error);
    } finally {
      undo();
    }
  }
}
