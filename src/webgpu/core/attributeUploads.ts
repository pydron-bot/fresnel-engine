/**
 * Upload a vertex or instance buffer only when it changed. three (r186, `Attributes.update`) re-sends every
 * `DynamicDrawUsage` buffer on every render call, whatever its `version`; with no update range set that is the whole
 * array, capacity included. Curbside on the phone tier sent 1,284 KB a frame, 1,239 KB of it repeats of data the GPU
 * already had (`scripts/attribute-upload-probe.mjs`).
 *
 * The rule this relies on is three's documented one: set `needsUpdate` after writing into an attribute's array. An
 * update range counts as a change too. A buffer that is written without either is sent once and then goes stale; the
 * probe lists such buffers.
 */
import type * as THREE from 'three/webgpu';

type GpuAttribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
interface Versioned { version: number; updateRanges: { length: number } }

/** Live switch (A/B measurements): false uploads as three does. */
export const attributeUploadSkip = { enabled: true };

const installed = new WeakSet<object>();

/** Wrap the backend's `updateAttribute` (WebGPU and WebGL 2 backends alike) to skip buffers whose version it already sent. */
export function installAttributeUploadSkip(backend: unknown): void {
  const be = backend as { updateAttribute?: (a: GpuAttribute) => unknown };
  if (!be || typeof be.updateAttribute !== 'function' || installed.has(be)) return;
  installed.add(be);
  const orig = be.updateAttribute.bind(be);
  /** The version last sent, per buffer (the attributes of an interleaved buffer share one). */
  const sent = new WeakMap<object, number>();
  be.updateAttribute = (attribute: GpuAttribute) => {
    const ia = attribute as THREE.InterleavedBufferAttribute;
    const buffer = (ia.isInterleavedBufferAttribute ? ia.data : attribute) as unknown as Versioned;
    if (attributeUploadSkip.enabled && buffer.updateRanges.length === 0 && sent.get(buffer) === buffer.version) return undefined;
    const r = orig(attribute);
    sent.set(buffer, buffer.version);
    return r;
  };
}
