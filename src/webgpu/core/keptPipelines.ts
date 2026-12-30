/**
 * What was compiled stays compiled while the page is open.
 *
 * three r186 drops a render pipeline and its shader programs with the last object drawn with them. A town that is left
 * by road takes its shaders with it, and on the way back every one of them, the same to the letter, was compiled again
 * (Curbside, City to Port Sterling and back: 42 of the 44). On an iPhone each holds the picture for up to two seconds.
 *
 * Here a pipeline nobody draws with any more is put aside instead, and found again by whoever writes the same shader in
 * the same state. The ones left longest go once there are more than `most`. Compute pipelines go as before: three knows
 * them by the node they were made for, so no other world would find them. Works for WebGL 2's programs as well.
 */
import type * as THREE from 'three/webgpu';

interface Program { code: string; stage: 'vertex' | 'fragment' | 'compute'; usedTimes: number }
interface Pipeline { cacheKey: string; usedTimes: number; vertexProgram?: Program; fragmentProgram?: Program }
interface Pipelines {
  caches: Map<string, Pipeline>;
  _releasePipeline(p: Pipeline): void;
  _releaseProgram(p: Program): void;
}

/** Six of Curbside's towns have about 350 between them on a phone. */
export const MOST_KEPT = 400;

/** Install once per renderer, after its `init()`. Returns how many are put aside now. */
export function keepPipelines(renderer: THREE.WebGPURenderer, most = MOST_KEPT): () => number {
  const pipes = (renderer as unknown as { _pipelines?: Pipelines | null })._pipelines;
  // Not the renderer this was written against: it lets go of them as it does.
  if (typeof pipes?._releasePipeline !== 'function' || typeof pipes._releaseProgram !== 'function') return () => 0;
  const letPipeline = pipes._releasePipeline, letProgram = pipes._releaseProgram;
  /** The one left longest first. Some are drawn with again: those are taken out when they are come upon. */
  const aside = new Set<Pipeline>();
  const wanted = (program: Program): boolean => {
    if (program.usedTimes > 0) return true;
    for (const p of pipes.caches.values()) if (p.vertexProgram === program || p.fragmentProgram === program) return true;
    return false;
  };
  const tidy = (): void => {
    if (aside.size <= most) return;
    for (const p of aside) if (p.usedTimes > 0 || pipes.caches.get(p.cacheKey) !== p) aside.delete(p);
    for (const p of aside) {
      if (aside.size <= most) return;
      aside.delete(p);
      letPipeline.call(pipes, p);
      for (const program of [p.vertexProgram, p.fragmentProgram]) if (program && !wanted(program)) letProgram.call(pipes, program);
    }
  };
  pipes._releasePipeline = (p) => {
    if (!p.vertexProgram) return letPipeline.call(pipes, p);
    aside.delete(p);
    aside.add(p);
    tidy();
  };
  pipes._releaseProgram = (program) => {
    if (program.stage === 'compute' || !wanted(program)) letProgram.call(pipes, program);
  };
  return () => [...aside].filter((p) => p.usedTimes <= 0).length;
}
