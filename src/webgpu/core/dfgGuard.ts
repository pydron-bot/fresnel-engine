/**
 * Standard and physical materials survive losing three's DFG table (r186: a 16 × 16 texture they all share, sent to
 * the GPU once). Read as zeros, its two parts add up to 0 and three divides by that sum, so every such surface in the
 * sun is NaN, which is drawn black: road, walls and cars, while Lambert and basic materials stay right. Safari drops
 * GPU work without an error or a lost device when the page goes to the background or another app's GPU work fails.
 * Where the table holds nothing usable, Karis's fit of the same two numbers stands in.
 */
import * as THREE from 'three/webgpu';
import { exp2, min, normalView, positionViewDirection, roughness, select, vec2, vec4 } from 'three/tsl';

// biome-ignore lint: TSL nodes are untyped here
type N = any;
const HELD = Symbol('dfg');
let installed = false;

/** `table`, or the fit where the table's sum is below any the real one holds (its smallest is about 0.35). */
function guarded(table: N): N {
  const r: N = (roughness as N).mul(vec4(-1, -0.0275, -0.572, 0.022)).add(vec4(1, 0.0425, 1.04, -0.04)).toVar();
  const facing = (normalView as N).dot(positionViewDirection).clamp();
  const a: N = (min as N)(r.x.mul(r.x), exp2(facing.mul(-9.28) as N) as N).mul(r.x).add(r.y);
  const sum = table.x.add(table.y);
  return (select(sum.greaterThan(0.2).and(sum.lessThan(1.5)), table, vec2(a.mul(-1.04).add(r.z), a.mul(1.04).add(r.w))) as N).toConst('dfgSafe');
}

/** Idempotent, for the whole page. False where three's internals weren't found (nothing is changed then). */
export function installDfgGuard(): boolean {
  if (installed) return true;
  const proto = (THREE as N).PhysicalLightingModel?.prototype;
  if (!proto) return false;
  // Three's constructor and `start` assign `this.dfg`: the assignment comes here.
  Object.defineProperty(proto, 'dfg', {
    configurable: true,
    get(this: N) { return this[HELD] ?? null; },
    set(this: N, node: N) { this[HELD] = node ? guarded(node) : null; },
  });
  installed = true;
  return true;
}
