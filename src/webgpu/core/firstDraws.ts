import type * as THREE from 'three/webgpu';

type Draw = (this: Renderer, ...a: unknown[]) => void;
interface Renderer {
  _renderObjectDirect: Draw;
  _currentRenderContext: unknown;
  _objects: { get(...a: unknown[]): object };
  _nodes: { updateBefore(ro: object): void };
  _pipelines: { get(ro: object): { pipeline?: object }; isReady(ro: object): boolean };
}

/** How long the GPU may take over one frame's first draws, ms: below it the next frame gets more, above it fewer. */
const QUICK = 30;
const LONG = 60;
const FEWEST = 2;
const MOST = 64;

/**
 * Draws each pipeline for the first time, a few per frame. Many drivers finish compiling a pipeline only when it first
 * draws: a new world's first frame, with all of them in it, holds up every other frame for as long as that takes.
 * An object whose pipeline has drawn already isn't drawn again here, but the passes it needs first (shadows, what a
 * post effect reads) are gone through until nothing in them is left.
 */
export class FirstDraws {
  private readonly drawn = new WeakSet<object>();
  private readonly settled = new WeakSet<object>();
  /** Pipelines the next frame may draw. */
  private most = 4;

  constructor(private readonly renderer: THREE.WebGPURenderer) {}

  /** Render a frame with only the next few in it. False: there may be more. */
  frame(render: () => void): boolean {
    const r = this.renderer as unknown as Renderer;
    // Not the renderer this was written against: the frames after this draw everything at once.
    if (typeof r._renderObjectDirect !== 'function' || !r._objects || !r._pipelines || !r._nodes) return true;
    const { drawn, settled } = this;
    let left = this.most;
    let skipped = false;
    const direct = r._renderObjectDirect;
    const own = Object.hasOwn(r, '_renderObjectDirect');
    // Every `render()` takes `_renderObjectDirect` anew (three r186): a pass inside a pass goes through here as well.
    r._renderObjectDirect = function (this: Renderer, ...a) {
      if (left <= 0) {
        skipped = true;
        return;
      }
      const [object, material, scene, camera, lightsNode, , clipping, passId] = a;
      const ro = this._objects.get(object, material, scene, camera, lightsNode, this._currentRenderContext, clipping, passId);
      if (settled.has(ro)) return;
      const { pipeline } = this._pipelines.get(ro);
      if (pipeline && drawn.has(pipeline)) this._nodes.updateBefore(ro);
      else {
        left--;
        direct.apply(this, a);
        const now = pipeline ?? this._pipelines.get(ro).pipeline;
        if (now && this._pipelines.isReady(ro)) drawn.add(now);
      }
      if (!skipped) settled.add(ro);
    };
    try {
      render();
    } finally {
      if (own) r._renderObjectDirect = direct;
      else delete (r as Partial<Renderer>)._renderObjectDirect;
    }
    return !skipped;
  }

  /** The GPU took `ms` over the last frame. */
  took(ms: number): void {
    if (ms < QUICK) this.most = Math.min(MOST, this.most * 2);
    else if (ms > LONG) this.most = Math.max(FEWEST, this.most >> 1);
  }
}
