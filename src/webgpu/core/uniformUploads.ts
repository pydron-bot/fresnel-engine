/**
 * Fewer uniform-buffer uploads (6.17.1, OPTIMIZATION_BACKLOG item 3). three uploads each uniform buffer's dirty
 * ranges with one `writeBuffer` (WebGL 2: `bufferSubData`) per run of exactly adjacent ranges, so a buffer whose
 * changed uniforms have unchanged ones between them costs one call per gap. Render Lab made ~1,500 such calls a
 * frame, mostly ~12 bytes each. Ranges closer than {@link GAP_BYTES} are merged here before three uploads them: the
 * bytes in between are the CPU copy's current values, so uploading them changes nothing. ~1,500 → ~300 calls, about
 * 0.8 ms of main thread a frame when the GPU isn't the bottleneck (P1000, Render Lab at 320×180).
 */

/** Ranges at most this many bytes apart become one upload. */
export const GAP_BYTES = 1024;

interface Range { start: number; count: number }
interface BufferBinding { isBuffer?: boolean; buffer?: ArrayLike<number> & { BYTES_PER_ELEMENT?: number }; updateRanges?: Range[] }

/**
 * Merge `ranges` (sorted, in array elements) in place where the gap between two is at most `gap` elements.
 * Leaves unsorted or overlapping lists as they are. Returns the new length.
 */
export function mergeRanges(ranges: Range[], gap: number): number {
  const n = ranges.length;
  if (n < 2) return n;
  for (let i = 1; i < n; i++) if (ranges[i].start < ranges[i - 1].start + ranges[i - 1].count) return n;
  let w = 0;
  let start = ranges[0].start;
  let end = start + ranges[0].count;
  for (let i = 1; i < n; i++) {
    const r = ranges[i];
    if (r.start - end <= gap) { end = r.start + r.count; continue; }
    ranges[w].start = start; ranges[w].count = end - start; w++;
    start = r.start; end = r.start + r.count;
  }
  ranges[w].start = start; ranges[w].count = end - start; w++;
  ranges.length = w;
  return w;
}

/** Live switch (A/B measurements): false uploads three's ranges as they come. */
export const uniformUploadMerge = { enabled: true };

const installed = new WeakSet<object>();

/** Wrap the backend's `updateBinding` (WebGPU and WebGL 2 backends alike) to merge near ranges first. */
export function installUniformUploadMerge(backend: unknown, gapBytes = GAP_BYTES): void {
  const be = backend as { updateBinding?: (b: BufferBinding) => unknown };
  if (!be || typeof be.updateBinding !== 'function' || installed.has(be)) return;
  installed.add(be);
  const orig = be.updateBinding.bind(be);
  be.updateBinding = (binding: BufferBinding) => {
    const r = binding.updateRanges;
    if (uniformUploadMerge.enabled && r && r.length > 1) mergeRanges(r, Math.floor(gapBytes / (binding.buffer?.BYTES_PER_ELEMENT ?? 4)));
    return orig(binding);
  };
}
