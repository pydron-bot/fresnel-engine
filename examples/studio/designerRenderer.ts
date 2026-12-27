import * as T from 'three/webgpu';
let shared: Promise<T.WebGPURenderer> | undefined;
/** Three keeps every renderer that ever lit a glossy surface, through a table that they all read. So every visit
 * to the designer uses the same one. */
export function studio() {
  return (shared ??= (async () => {
    const renderer = new T.WebGPURenderer({
      antialias: true,
      forceWebGL: new URLSearchParams(location.search).get('backend') === 'webgl',
    });
    const lost = renderer.onDeviceLost;
    renderer.onDeviceLost = (info) => {
      shared = undefined;
      lost.call(renderer, info);
    };
    await renderer.init();
    return renderer;
  })().catch((e) => {
    shared = undefined;
    throw e;
  }));
}
