import type * as THREE from 'three/webgpu';

/** The parts of WebGPU used here (the engine compiles without its type package). */
interface Texture { destroy(): void }
interface Device { createTexture(d: object): Texture }
interface Context {
  getCurrentTexture(): Texture;
  getConfiguration?(): { format: string; usage?: number; viewFormats?: string[] } | null;
}
const RENDER_ATTACHMENT = 16;
const UNSEEN = ['clear', 'drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'blitFramebuffer'] as const;

/**
 * Keep the picture on the canvas while passes run that the player shouldn't see (shaders being recorded, a frame of a
 * world still getting ready). Until the returned function is called, the canvas is left alone: on WebGPU its passes go
 * to a texture nobody sees, on WebGL 2 it is neither cleared nor drawn to. Call it in the same task.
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
  let spare: Texture | null = null;
  context.getCurrentTexture = () => (spare ??= device.createTexture({
    label: 'unseen canvas',
    size: [canvas.width, canvas.height],
    format: config.format,
    usage: config.usage ?? RENDER_ATTACHMENT,
    viewFormats: config.viewFormats ?? [],
  }));
  return () => {
    delete (context as { getCurrentTexture?: unknown }).getCurrentTexture;
    // After the work that uses it, which has been submitted by now.
    spare?.destroy();
  };
}
