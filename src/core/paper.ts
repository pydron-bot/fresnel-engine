/**
 * The 2D context to paint a texture with. Its picture stays in the page's own memory (`willReadFrequently`): handing a
 * texture a canvas the browser keeps on the GPU waits for the browser's GPU process, and while that compiles the
 * shaders of a new place, the page stands still for as long as they take (40 shaders on a Quadro P1000: 5 s, for one
 * 2048 canvas; this way 3 to 12 ms). Painting itself takes a little longer, so not for a canvas that is shown as it is.
 *
 * (An `OffscreenCanvas` also stops waiting this way, but takes ten times as long to hand over: paint on an element
 * where there is a document.)
 */
export function textureContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null;
export function textureContext(canvas: HTMLCanvasElement | OffscreenCanvas): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
export function textureContext(canvas: HTMLCanvasElement | OffscreenCanvas): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null {
  return (canvas as HTMLCanvasElement).getContext('2d', { willReadFrequently: true });
}
