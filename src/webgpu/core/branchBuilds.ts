/**
 * Each branch of a shader's `If` / `select` built once.
 *
 * three r186 builds a branch in a cache of its own (`ConditionalNode.setup`: isolated, in a context that says which
 * block it is), then builds what came out of it again outside that cache, where nothing knows it was built: the
 * branch's function runs again and makes all its nodes anew. Nothing reads the second copy (the later stages go by the
 * first), but an `If` inside an `If` does it at each level: five deep, the innermost runs 32 times. Curbside's paving
 * made 42,800 nodes to use 3,000.
 *
 * The second build also leaves marks behind: a value two arms share counts as computed in the first, and the other arm
 * reads a variable that was never set there (the coordinates of Curbside's pavement tiles).
 *
 * Here such a context keeps what it built to itself, so there is no second time. Apart from that fault, the shader code
 * stays the same.
 * Reaches into three r186's internals; what it doesn't find, it leaves alone. Install once, before the first build
 * ({@link GamePipeline.create} does).
 */
import * as THREE from 'three/webgpu';

interface ContextLike {
  node: unknown;
  value: { nodeBlock?: unknown };
}
interface ContextProto {
  setup(this: ContextLike, builder: unknown): unknown;
}

let installed = false;

/** Install the patch (idempotent). Returns false where three's internals weren't found (nothing patched). */
export function installSingleBranchBuilds(): boolean {
  if (installed) return true;
  const proto = (THREE as unknown as { ContextNode?: { prototype: ContextProto } }).ContextNode?.prototype;
  if (typeof proto?.setup !== 'function') {
    console.warn('[branchBuilds] three internals not found: branches are built as three does');
    return false;
  }
  installed = true;
  const setup = proto.setup;
  proto.setup = function (builder) {
    const built = setup.call(this, builder);
    // A branch: the context names as its block the very node it holds.
    return this.value?.nodeBlock !== undefined && this.value.nodeBlock === this.node ? null : built;
  };
  return true;
}
