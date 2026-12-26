import type * as THREE from 'three/webgpu';

/** The parts of WebGPU used here (the engine compiles without its type package). */
interface Texture { destroy(): void }
interface Device { createTexture(d: object): Texture }
interface Context {
  getCurrentTexture(): Texture;
  getConfiguration?(): { format: string; usage?: number; viewFormats?: string[] } | null;
}
const RENDER_ATTACHMENT = 16;
/** What unseen frames draw into, kept from one to the next: a town got ready on the way draws well over a hundred. */
const spares = new WeakMap<object, { like: string; texture: Texture }>();
const UNSEEN = ['clear', 'drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'blitFramebuffer'] as const;

/**
 * Keep the picture on the canvas while passes run that the player shouldn't see (shaders being recorded, a frame of a
 * world still getting ready). Until the returned function is called, the canvas is left alone: on WebGPU its passes go
 * to a texture nobody sees, on WebGL 2 it is neither cleared nor drawn to. Call it in the same task. The texture is
 * kept for the next time: {@link dropSpareCanvas} once there is none.
 */
export function holdCanvas(renderer: THREE.WebGPURenderer): () => void {
  const backend = renderer.backend as unknown as { device?: Device; context?: Context; gl?: WebGL2RenderingContext; isWebGLBackend?: boolean };
  if (backend.isWebGLBackend) {
    const gl = backend.gl;
    if (!gl) return () => {};
    const own = gl as unknown as Record<string, unknown>;
    const proto = WebGL2RenderingContext.prototype as unknown as Record<string, (...a: unknown[]) => void>;
    // Cleared or drawn to (a frame drawn off screen for a world still getting ready): only where it isn't the canvas.
    for (const m of UNSEEN) own[m] = (...a: unknown[]) => void (gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING) && proto[m].apply(gl, a));
    return () => { for (const m of UNSEEN) delete own[m]; };
  }
  const { context, device } = backend;
  const canvas = renderer.domElement;
  const config = context?.getConfiguration?.();
  if (!context || !device || !config || !canvas.width || !canvas.height) return () => {};
  context.getCurrentTexture = () => {
    const kept = spares.get(device);
    const usage = config.usage ?? RENDER_ATTACHMENT, viewFormats = config.viewFormats ?? [];
    const like = [canvas.width, canvas.height, config.format, usage, viewFormats].join();
    if (kept?.like === like) return kept.texture;
    // (The work that used it has been submitted: frames are drawn in one task each.)
    kept?.texture.destroy();
    const texture = device.createTexture({ label: 'unseen canvas', size: [canvas.width, canvas.height], format: config.format, usage, viewFormats });
    spares.set(device, { like, texture });
    return texture;
  };
  return () => { delete (context as { getCurrentTexture?: unknown }).getCurrentTexture; };
}

/** No more unseen frames for now: let go of what they were drawn into. */
export function dropSpareCanvas(renderer: THREE.WebGPURenderer): void {
  const { device } = (renderer?.backend ?? {}) as unknown as { device?: Device };
  if (!device) return;
  spares.get(device)?.texture.destroy();
  spares.delete(device);
}
