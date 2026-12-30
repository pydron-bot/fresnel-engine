import type * as THREE from 'three/webgpu';
import { flushLateLinks } from './lateLinks';

type Handle = (...a: unknown[]) => void;
interface Internals {
  _renderObjectDirect?: Handle;
  _currentRenderContext: unknown;
  _objects?: { get(...a: unknown[]): { drawRange: unknown; group: unknown } };
  _nodes: { updateBefore(ro: unknown): void; updateForRender(ro: unknown): void; updateAfter(ro: unknown): void };
  _geometries: { updateForRender(ro: unknown): void };
  _bindings: { updateForRender(ro: unknown): void };
  _pipelines?: { getForRender(ro: unknown, promises: Promise<unknown>[]): unknown };
}

/**
 * Have the pipelines of whatever `draw` draws compiled beside the game instead of in it: `draw` runs now, in this
 * task, building its shaders and drawing nothing. Settles once the pipelines are ready; whoever draws one of the
 * objects sooner finds it missing from the picture. For a drawing of its own, outside a frame
 * (`GamePipeline.prewarm` does this for frames). three r186's `compileAsync` goes on after a wait, when the renderer
 * may be drawing another world (`game/worldSlot.ts`).
 */
export function compileAhead(renderer: THREE.WebGPURenderer, draw: () => void): Promise<void> {
  const r = renderer as unknown as Internals;
  // Not the renderer this was written against: what it draws is compiled when it is drawn.
  if (typeof r._renderObjectDirect !== 'function' || !r._objects || !r._pipelines || !r._nodes) return Promise.resolve();
  const promises: Promise<unknown>[] = [];
  const own = Object.prototype.hasOwnProperty.call(r, '_renderObjectDirect'), previous = r._renderObjectDirect;
  r._renderObjectDirect = function (this: Internals, object, material, scene, camera, lightsNode, group, clippingContext, passId) {
    const ro = this._objects!.get(object, material, scene, camera, lightsNode, this._currentRenderContext, clippingContext, passId);
    ro.drawRange = (object as THREE.Mesh).geometry.drawRange;
    ro.group = group;
    this._nodes.updateBefore(ro);
    this._geometries.updateForRender(ro);
    this._nodes.updateForRender(ro);
    this._bindings.updateForRender(ro);
    this._pipelines!.getForRender(ro, promises);
    this._nodes.updateAfter(ro);
  };
  try {
    draw();
  } finally {
    if (own) r._renderObjectDirect = previous;
    else delete r._renderObjectDirect;
  }
  if (promises.length === 0) return Promise.resolve();
  const settled = Promise.allSettled(promises);
  return flushLateLinks(renderer).then(() => settled).then(() => {});
}
