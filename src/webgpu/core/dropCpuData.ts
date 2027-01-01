/**
 * Releases CPU-side backing copies of static textures and static vertex attributes that Three.js
 * WebGPU has already uploaded to the GPU. Safe on phone devices where a lost GPU context reloads
 * the page anyway.
 */
import * as THREE from 'three/webgpu';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

export interface CpuTextureTracker {
  /** Releases uploaded static DataTexture/CompressedTexture CPU arrays and mipmaps. Returns bytes freed. */
  release(scene?: THREE.Scene, minBytes?: number): number;
  /** Stops tracking and clears references (call on renderer dispose). */
  dispose(): void;
}

const MIN_TEX_BYTES = 8192;
/** What is certain never to be written again. By the mesh, not by the attribute: a car's `color` takes its dents and dirt. */
const STATIC_MESHES = new Set(['kerb-stones', 'island-paving', 'Star field']);

/**
 * Let go of a picture's pixels, but remember where they were. Whoever still changes the picture holds on to its pixels, so
 * a later `needsUpdate` finds them and puts them back; with nobody holding them there is nothing new to send.
 */
function dropPixels(t: Any, src: Any): void {
  const pixels = new WeakRef(src.data as object), { data: _, ...size } = { data: src.data, width: src.width, height: src.height, ...(src.depth !== undefined ? { depth: src.depth } : {}) };
  t.source.data = { data: null, ...size };
  Object.defineProperty(t, 'needsUpdate', {
    configurable: true,
    set(on: boolean) {
      const back = on ? pixels.deref() : undefined;
      if (!back) return;
      delete t.needsUpdate;
      t.source.data = { data: back, ...size };
      t.userData.cpuReleased = false;
      t.needsUpdate = true;
    },
  });
}

function tryReleaseTex(t: Any, backend: Any, uploadedVersion: number | undefined, minBytes: number): number {
  if (!t || t.userData?.keepCpuData || t.userData?.cpuReleased) return 0;
  if (t.isRenderTargetTexture || t.isDepthTexture || t.isFramebufferTexture || t.isCanvasTexture || t.isVideoTexture) return 0;
  if (!t.isDataTexture && !t.isDataArrayTexture && !t.isData3DTexture && !t.isCompressedTexture) return 0;
  if (t.type === THREE.FloatType || (t.type === THREE.HalfFloatType && !t.userData?.staticCpuData) || (Array.isArray(t.updateRanges) && t.updateRanges.length > 0)) return 0;
  if (uploadedVersion !== undefined && t.version !== uploadedVersion) return 0;
  if (backend?.has && !backend.has(t)) return 0;
  let texFreed = 0;
  const srcData = t.source?.data as Any;
  if (srcData?.data && ArrayBuffer.isView(srcData.data) && srcData.data.byteLength >= minBytes) {
    texFreed += srcData.data.byteLength;
    dropPixels(t, srcData);
  }
  if (Array.isArray(t.mipmaps) && t.mipmaps.length > 0) {
    let mipBytes = 0;
    for (const m of t.mipmaps) {
      if (m?.data && ArrayBuffer.isView(m.data)) mipBytes += m.data.byteLength;
    }
    if (mipBytes >= minBytes || texFreed > 0) {
      texFreed += mipBytes;
      t.mipmaps = [];
    }
  }
  if (texFreed > 0) t.userData.cpuReleased = true;
  return texFreed;
}

const trackerByRenderer = new WeakMap<THREE.WebGPURenderer, CpuTextureTracker>();

/**
 * Singleton {@link trackUploadedCpuTextures} per renderer so map transitions never double-wrap
 * `renderer.info.createTexture`.
 */
export function cpuTextureTrackerOf(renderer: THREE.WebGPURenderer): CpuTextureTracker {
  let tr = trackerByRenderer.get(renderer);
  if (!tr) {
    tr = trackUploadedCpuTextures(renderer);
    trackerByRenderer.set(renderer, tr);
  }
  return tr;
}

/**
 * Hooks `renderer.info.createTexture` / `destroyTexture` so every texture actually uploaded to WebGPU
 * can have its CPU backing store released once it is settled (never touches dynamic/canvas/RT textures
 * or textures flagged `userData.keepCpuData = true`).
 */
export function trackUploadedCpuTextures(renderer: THREE.WebGPURenderer): CpuTextureTracker {
  const seen = new Map<THREE.Texture, number>();
  const info = renderer.info as Any;
  const origCreate = info?.createTexture;
  const origDestroy = info?.destroyTexture;
  if (typeof origCreate === 'function' && typeof origDestroy === 'function') {
    info.createTexture = (t: THREE.Texture, ...args: Any[]) => {
      origCreate.call(info, t, ...args);
      seen.set(t, t.version);
    };
    info.destroyTexture = (t: THREE.Texture, ...args: Any[]) => {
      origDestroy.call(info, t, ...args);
      seen.delete(t);
    };
  }
  return {
    release(scene?: THREE.Scene, minBytes = MIN_TEX_BYTES): number {
      let freed = 0;
      const backend = (renderer as Any).backend;
      for (const [tex, uploadedVersion] of seen) {
        freed += tryReleaseTex(tex, backend, uploadedVersion, minBytes);
      }
      if (scene) {
        scene.traverse((obj) => {
          const mats = (obj as Any).material;
          if (!mats) return;
          const list = Array.isArray(mats) ? mats : [mats];
          for (const m of list) {
            if (!m) continue;
            for (const v of Object.values(m)) {
              if (v && (v as Any).isTexture && !seen.has(v as THREE.Texture)) {
                freed += tryReleaseTex(v, backend, undefined, minBytes);
              }
            }
          }
        });
      }
      return freed;
    },
    dispose(): void {
      if (typeof origCreate === 'function' && info?.createTexture) info.createTexture = origCreate;
      if (typeof origDestroy === 'function' && info?.destroyTexture) info.destroyTexture = origDestroy;
      seen.clear();
    },
  };
}

/**
 * Releases the CPU-side arrays of meshes that never change once WebGPU has them: those named in `STATIC_MESHES` and any
 * with `userData.staticVisualOnly`. All others keep theirs, whatever their attributes are called: written to later, an
 * emptied array is an error of the GPU in the middle of play.
 */
export function releaseUploadedCpuAttributes(scene: THREE.Scene, renderer: THREE.WebGPURenderer): number {
  const backend = (renderer as Any).backend;
  if (!backend?.has) return 0;
  let freed = 0;
  const done = new WeakSet<object>();
  scene.traverse((obj) => {
    const g = (obj as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (!g || g.userData?.keepCpuData) return;
    if (!STATIC_MESHES.has(obj.name) && !obj.userData?.staticVisualOnly) return;
    if (g.index && g.index.usage !== THREE.DynamicDrawUsage && g.index.usage !== THREE.StreamDrawUsage) {
      const idx = g.index as Any;
      if (idx.array && ArrayBuffer.isView(idx.array) && idx.array.byteLength >= MIN_TEX_BYTES && !done.has(idx) && backend.has(idx)) {
        done.add(idx);
        freed += idx.array.byteLength;
        const Ctor = idx.array.constructor as new (len: number) => ArrayBufferView;
        idx.array = new Ctor(0);
      }
    }
    for (const attr of Object.values(g.attributes)) {
      const a = attr as Any;
      if (!a || a.isInterleavedBufferAttribute) continue;
      if (a.usage === THREE.DynamicDrawUsage || a.usage === THREE.StreamDrawUsage) continue;
      if (!a.array || !ArrayBuffer.isView(a.array) || a.array.byteLength < MIN_TEX_BYTES) continue;
      if (done.has(a)) continue;
      if (!backend.has(a)) continue;
      done.add(a);
      freed += a.array.byteLength;
      const Ctor = a.array.constructor as new (len: number) => ArrayBufferView;
      a.array = new Ctor(0);
    }
  });
  return freed;
}

/**
 * Deterministically drops non-shared CPU typed arrays and DataTexture payloads from a scene that has
 * already been retired (`pipeline.retire([scene])`) so ArrayBuffer memory drops before the next town
 * begins decoding — without waiting for V8/JavaScriptCore GC heuristics. Skips `keepCpuData` resources.
 */
export function releaseDeadSceneCpuArrays(scene: THREE.Scene, minBytes = MIN_TEX_BYTES): number {
  let freed = 0;
  const done = new WeakSet<object>();
  scene.traverse((obj) => {
    const g = (obj as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (g && !g.userData?.keepCpuData) {
      if (g.index && !done.has(g.index)) {
        const idx = g.index as Any;
        if (idx.array && ArrayBuffer.isView(idx.array) && idx.array.byteLength >= minBytes) {
          done.add(g.index);
          freed += idx.array.byteLength;
          const Ctor = idx.array.constructor as new (len: number) => ArrayBufferView;
          idx.array = new Ctor(0);
        }
      }
      for (const attr of Object.values(g.attributes)) {
        const a = attr as Any;
        if (!a || a.isInterleavedBufferAttribute || done.has(a)) continue;
        if (a.array && ArrayBuffer.isView(a.array) && a.array.byteLength >= minBytes) {
          done.add(a);
          freed += a.array.byteLength;
          const Ctor = a.array.constructor as new (len: number) => ArrayBufferView;
          a.array = new Ctor(0);
        }
      }
    }
    const mats = (obj as Any).material;
    if (!mats) return;
    const list = Array.isArray(mats) ? mats : [mats];
    for (const m of list) {
      if (!m) continue;
      for (const v of Object.values(m)) {
        const t = v as Any;
        if (!t || !t.isTexture || done.has(t) || t.userData?.keepCpuData || t.userData?.cpuReleased) continue;
        if (t.isRenderTargetTexture || t.isDepthTexture || t.isFramebufferTexture || t.isCanvasTexture || t.isVideoTexture) continue;
        if (!t.isDataTexture && !t.isDataArrayTexture && !t.isData3DTexture && !t.isCompressedTexture) continue;
        if (t.type === THREE.FloatType || (t.type === THREE.HalfFloatType && !t.userData?.staticCpuData)) continue;
        done.add(t);
        const srcData = t.source?.data as Any;
        if (srcData?.data && ArrayBuffer.isView(srcData.data) && srcData.data.byteLength >= minBytes) {
          freed += srcData.data.byteLength;
          dropPixels(t, srcData);
          t.userData.cpuReleased = true;
        }
        if (Array.isArray(t.mipmaps) && t.mipmaps.length > 0) {
          for (const mm of t.mipmaps) if (mm?.data && ArrayBuffer.isView(mm.data)) freed += mm.data.byteLength;
          t.mipmaps = [];
        }
      }
    }
  });
  return freed;
}
