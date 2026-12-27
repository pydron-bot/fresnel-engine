import * as T from 'three/webgpu';
import { observeLoss } from '../features/restoreView';

let shared: Promise<T.WebGPURenderer> | undefined;
/** Three keeps every renderer that ever lit a glossy surface, through a table that they all read. So every visit
 * to the designer uses the same one. */
export function studio() {
  return (shared ??= (async () => {
    const renderer = new T.WebGPURenderer({
      antialias: true,
      forceWebGL: new URLSearchParams(location.search).get('backend') === 'webgl',
    });
    await renderer.init();
    observeLoss(renderer, () => {
      shared = undefined;
    });
    return renderer;
  })().catch((e) => {
    shared = undefined;
    throw e;
  }));
}
