/**
 * Where the GPU modules load their binary assets from (`textures/`, `textures-ktx2/`, `models/`, `basis/`).
 *
 * Render Lab resolved them against `document.baseURI` (its page sat next to them). In the engine the base is
 * configurable: call {@link setGpuAssetBase} once before building the PBR library / exhibits (relative URLs resolve
 * against `document.baseURI`). The Render Lab demo uses `'../assets/render-lab/'`.
 */
let base = './';

/** Set the default base URL for GPU asset loading (e.g. `'../assets/render-lab/'` or an absolute CDN URL). */
export function setGpuAssetBase(url: string): void { base = url.endsWith('/') ? url : `${url}/`; }
/** The current default asset base. */
export function gpuAssetBase(): string { return base; }
/** Resolve `path` (e.g. `'textures/terrain-grass.webp'`) against `assetBase` (default: {@link gpuAssetBase}). */
export function gpuAssetUrl(path: string, assetBase: string = base): string {
  const root = typeof document !== 'undefined' ? document.baseURI : 'http://localhost/';
  return new URL(path, new URL(assetBase.endsWith('/') ? assetBase : `${assetBase}/`, root)).href;
}
