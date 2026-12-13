/**
 * TSL shading for single-draw, vertex-tagged vehicle geometry (`VehicleGlbLibrary` archetypes, `TrafficSystem`):
 * every vertex carries `aPartKind` (paint, glass, head/tail light, tyre, trim, siren blue/red), `aPartColor`,
 * `aWheelPivot` (front-wheel steering pivot, `z = 1` on steered wheels) and `aDecalUv` (`vehicle_decals.png`, `-1`
 * when none). Ported 1:1 from the former GLSL `onBeforeCompile` patches.
 */
import * as THREE from 'three/webgpu';
import { attribute, cos, float, instanceColor, mix, positionLocal, select, sin, texture, varying, vec3, vec4 } from 'three/tsl';

/** TSL node graphs mix many node types; typed loosely, checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Part kind ids stored in `aPartKind` (mirrors `CAR_PART_KIND`). */
export const PART = { paint: 0, glass: 1, headlight: 2, taillight: 3, tyre: 4, trim: 5, sirenBlue: 6, sirenRed: 7 } as const;

/** The vertex's part kind (float varying; compare with {@link isPart}). */
export function partKind(): N {
  // One shared node: every slot of every car material reads the same varying (one interpolator, not one per use).
  partKindNode ??= varying(attribute('aPartKind', 'float'), 'vCarPartKind');
  return partKindNode;
}
let partKindNode: N = null;

/** `kind == id` for a part-kind node. */
export function isPart(kind: N, id: number): N {
  return kind.greaterThan(id - 0.5).and(kind.lessThan(id + 0.5));
}

/** Front-wheel steering about `aWheelPivot.xy` (model x/z) by `steer` radians; other vertices pass through. */
export function steerWheels(p: N, steer: N): N {
  const piv = attribute('aWheelPivot', 'vec3');
  const cs = cos(steer);
  const sn = sin(steer);
  const dx = p.x.sub(piv.x);
  const dz = p.z.sub(piv.y);
  const rx = piv.x.add(dx.mul(cs)).add(dz.mul(sn));
  const rz = piv.y.sub(dx.mul(sn)).add(dz.mul(cs));
  return select(piv.z.greaterThan(0.5), vec3(rx, p.y, rz), p);
}

/**
 * Base colour: paint (with the decal atlas composited where `aDecalUv.x >= 0`) on paint vertices, the part's own
 * colour elsewhere.
 */
export function carPartColor(paint: N, decals: THREE.Texture | null): N {
  const kind = partKind();
  let painted: N = paint;
  if (decals) {
    const duv = varying(attribute('aDecalUv', 'vec2'));
    const dc = texture(decals, duv);
    // (Not `paint.mix(...)`: TSL's chained `t.mix(a, b)` means mix(a, b, t).)
    painted = select(duv.x.greaterThanEqual(0), mix(paint, dc.rgb, dc.a.mul(0.92)), paint);
  }
  const part = varying(attribute('aPartColor', 'vec3'));
  return vec4(select(isPart(kind, PART.paint), painted, part), 1);
}

/** Per-part scalar override (roughness / metalness): `table[kind]` when present, else `fallback`. */
export function perPart(table: Partial<Record<number, number>>, fallback: N): N {
  const kind = partKind();
  let out: N = fallback;
  for (const [k, v] of Object.entries(table)) out = select(isPart(kind, Number(k)), float(v as number), out);
  return out;
}

/** Per-part emissive: `terms[kind]` added for that kind (each a vec3 node), zero elsewhere. */
export function perPartEmissive(terms: Partial<Record<number, N>>): N {
  const kind = partKind();
  let out: N = vec3(0);
  for (const [k, v] of Object.entries(terms)) out = select(isPart(kind, Number(k)), v, out);
  return out;
}

/**
 * `MeshStandardNodeMaterial` for vertex-tagged car geometry:
 * - `steerNode`: per-draw/instance steering angle applied to the wheel vertices BEFORE instancing (in model space,
 *   as the GLSL `begin_vertex` patch did; the shadow/depth passes use the unsteered shape, also as before).
 * - The base colour node decides paint vs. part colour itself, so the per-instance colour is NOT multiplied on top
 *   (`instanceColor` is read explicitly as the paint by {@link instancePaint}).
 */
export class CarPartMaterial extends THREE.MeshStandardNodeMaterial {
  steerNode: N = null;

  override setupPosition(builder: THREE.NodeBuilder): THREE.Node {
    if (this.steerNode) positionLocal.assign(steerWheels(positionLocal, this.steerNode));
    return super.setupPosition(builder);
  }

  override setupDiffuseColor(builder: THREE.NodeBuilder): void {
    const object = (builder as N).object as { instanceColor?: unknown };
    const saved = object.instanceColor;
    object.instanceColor = null;
    try {
      super.setupDiffuseColor(builder);
    } finally {
      object.instanceColor = saved;
    }
  }
}

/** The InstancedMesh's per-instance colour (`setColorAt`) as a vec3 node, for {@link carPartColor}. */
export function instancePaint(): N {
  return instanceColor;
}
