import type * as THREE from 'three/webgpu';

type Draw = (this: Renderer, ...a: unknown[]) => void;
interface DrawParameters { vertexCount: number; firstVertex: number; instanceCount: number; firstInstance: number }
/** three's, as the backends ask it what to draw. */
interface RenderObject {
  geometry?: THREE.BufferGeometry;
  getDrawParameters?(): DrawParameters | null;
}
interface Renderer {
  _renderObjectDirect: Draw;
  _currentRenderContext: unknown;
  _objects: { get(...a: unknown[]): RenderObject };
  _nodes: { updateBefore(ro: object): void };
  _pipelines: { get(ro: object): { pipeline?: object }; isReady(ro: object): boolean };
}

/** How long the GPU may take over one frame's first draws, ms: below it the next frame gets more, above it fewer. */
const QUICK = 30;
const LONG = 60;
const FEWEST = 2;
const MOST = 64;
/** With nothing being played a frame gets this many at the least: they cost what they cost, and each frame its own passes. */
const ALONE = 16;

/** Have the backend draw one triangle of one instance of `ro`, even where there are none now (an empty pool). */
function oneTriangle(ro: RenderObject): () => void {
  const { geometry, getDrawParameters: real } = ro;
  if (!real) return () => {};
  const { index = null, attributes } = geometry ?? {};
  const enough = ((index ?? attributes?.position)?.count ?? 0) >= 3;
  ro.getDrawParameters = () => {
    const all = real.call(ro);
    if (all) return { ...all, vertexCount: Math.min(all.vertexCount, 3), instanceCount: 1 };
    return enough ? { vertexCount: 3, firstVertex: 0, instanceCount: 1, firstInstance: 0 } : null;
  };
  return () => void delete ro.getDrawParameters;
}

/**
 * Draws each pipeline for the first time, one triangle of it, a few per frame. Many drivers finish compiling a pipeline only when it first
 * draws: a new world's first frame, with all of them in it, holds up every other frame for as long as that takes.
 * An object whose pipeline has drawn already isn't drawn again here, but the passes it needs first (shadows, what a
 * post effect reads) are gone through until nothing in them is left.
 */
export class FirstDraws {
  private readonly drawn = new WeakSet<object>();
  private settled = new WeakSet<object>();
  /** Pipelines the next frame may draw. */
  private most = 4;

  constructor(private readonly renderer: THREE.WebGPURenderer) {}

  /** Objects gone through so far, and those the last {@link frame} came past and had no draw left for. */
  private done = 0;
  private left = 0;

  /** How much is gone through, 0..1, by what it knows of so far. */
  get progress(): number {
    return this.done / Math.max(1, this.done + this.left);
  }

  /** Render a frame with only the next few in it (`alone`: nobody plays meanwhile). False: there may be more. */
  frame(render: () => void, alone = false): boolean {
    this.left = 0;
    const r = this.renderer as unknown as Renderer;
    // Not the renderer this was written against: the frames after this draw everything at once.
    if (typeof r._renderObjectDirect !== 'function' || !r._objects || !r._pipelines || !r._nodes) return true;
    const { drawn, settled } = this;
    let left = alone ? Math.max(ALONE, this.most) : this.most;
    let skipped = false;
    const direct = r._renderObjectDirect;
    const own = Object.hasOwn(r, '_renderObjectDirect');
    // Every `render()` takes `_renderObjectDirect` anew (three r186): a pass inside a pass goes through here as well.
    const self = this;
    r._renderObjectDirect = function (this: Renderer, ...a) {
      if (left <= 0) {
        skipped = true;
        self.left++;
        return;
      }
      const [object, material, scene, camera, lightsNode, , clipping, passId] = a;
      const ro = this._objects.get(object, material, scene, camera, lightsNode, this._currentRenderContext, clipping, passId);
      if (settled.has(ro)) return;
      const { pipeline } = this._pipelines.get(ro);
      if (pipeline && drawn.has(pipeline)) this._nodes.updateBefore(ro);
      else {
        left--;
        const whole = oneTriangle(ro);
        try {
          direct.apply(this, a);
        } finally {
          whole();
        }
        const now = pipeline ?? this._pipelines.get(ro).pipeline;
        if (now && this._pipelines.isReady(ro)) drawn.add(now);
      }
      if (skipped) return;
      settled.add(ro);
      self.done++;
    };
    try {
      render();
    } finally {
      if (own) r._renderObjectDirect = direct;
      else delete (r as Partial<Renderer>)._renderObjectDirect;
    }
    return !skipped;
  }

  /** The frames after this show more: go through everything again, for the pipelines that haven't drawn. */
  nextRound(): void {
    this.settled = new WeakSet();
  }

  /** The GPU took `ms` over the last frame. */
  took(ms: number): void {
    if (ms < QUICK) this.most = Math.min(MOST, this.most * 2);
    else if (ms > LONG) this.most = Math.max(FEWEST, this.most >> 1);
  }
}
