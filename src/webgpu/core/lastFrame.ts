/**
 * Where a corner was in the last frame, for materials that place their corners themselves. Three takes the plain
 * `position` attribute for it, which for a field of things made from one template is the template at the origin: with
 * motion vectors (temporal antialiasing, motion blur) everything would seem to fly in from there and smear.
 */
import { Fn, positionPrevious } from 'three/tsl';
import type { NodeBuilder } from 'three/webgpu';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Does the pass being built write how far each pixel moved, and so ask where a corner was in the last frame? */
export const needsLastFrame = (b: NodeBuilder): boolean => (b as unknown as { needsPreviousData(): boolean }).needsPreviousData();

/** A `positionNode`: `now()` places the corner, `before()` where it stood a frame ago (left out: at the same spot). */
export function withLastFrame(now: () => N, before?: () => N): N {
  return Fn((builder: NodeBuilder) => {
    const at: N = now().toVar();
    if (needsLastFrame(builder)) (positionPrevious as N).assign(before ? before() : at);
    return at;
  })();
}
