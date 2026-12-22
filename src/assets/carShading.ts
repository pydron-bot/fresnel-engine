/**
 * TSL shading for single-draw, vertex-tagged vehicle geometry (`VehicleGlbLibrary` archetypes, `TrafficSystem`):
 * every vertex carries `aPartKind` (paint, glass, head/tail light, tyre, trim, siren blue/red), `aPartColor`,
 * `aWheelPivot` (front-wheel steering pivot, `z = 1` on steered wheels, `-1` on rear axles) and `aDecalUv` (`vehicle_decals.png`, `-1`
 * when none). Ported 1:1 from the former GLSL `onBeforeCompile` patches.
 */
import * as THREE from 'three/webgpu';
import { attribute, cos, dot, float, instanceColor, mix, normalize, normalLocal, positionGeometry, positionLocal, select, sin, smoothstep, step, texture, varying, vec3, vec4 } from 'three/tsl';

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

/**
 * Roll around the local axle before steering. The per-car input holds cosine,
 * sine and the hub height in metres. Grounded tyres use that height as their
 * rolling radius. The front and rear pivot signs distinguish wheels from
 * bodywork (e.g. a rubber wheelhouse, which also has the tyre material).
 */
export function rollWheels(v: N, roll: N, normal = false): N {
  const pivot = attribute('aWheelPivot', 'vec3');
  const up = normal ? v.y : v.y.sub(roll.z);
  const forward = normal ? v.z : v.z.sub(pivot.y);
  const y = roll.x.mul(up).sub(roll.y.mul(forward));
  const z = roll.y.mul(up).add(roll.x.mul(forward));
  return select(pivot.z.abs().greaterThan(0.5), vec3(v.x, normal ? y : y.add(roll.z), normal ? z : z.add(pivot.y)), v);
}

/** A panel's normal leant towards that of an ellipsoid the size of a car body, on paint and glass facing outwards. */
export function roundPanels(n: N, amount: number): N {
  const at: N = positionGeometry;
  const round: N = normalize(vec3(at.x.mul(1.25), at.y.sub(0.55).mul(1.5), at.z.mul(0.24)));
  const out: N = smoothstep(0, 0.35, dot(n, round));
  const shell: N = step(attribute('aPartKind', 'float'), PART.glass + 0.5);
  return normalize(n.add(round.mul(out.mul(shell).mul(amount))));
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
 * The vertex normal turned with its steered wheel (1:1 the original's `beginnormal_vertex` patch: the same rotation
 * as {@link steerWheels}, so a turned wheel's tread and sidewall shade as turned, not as if still pointing ahead).
 */
export function steerNormal(n: N, steer: N): N {
  const piv: N = attribute('aWheelPivot', 'vec3');
  const cs: N = cos(steer);
  const sn: N = sin(steer);
  const turned: N = vec3(cs.mul(n.x).add(sn.mul(n.z)), n.y, sn.negate().mul(n.x).add(cs.mul(n.z)));
  return select(piv.z.greaterThan(0.5), turned, n);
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
  /** Cosine, sine and hub height for wheel roll, in model space. */
  wheelRollNode: N = null;
  /**
   * Steering for the normals only, when the position is steered by `positionNode` (single-draw cars: so the shadow
   * pass steers the wheels too). `steerNode` turns both.
   */
  steerNormalNode: N = null;

  /**
   * 0..1: how much of a rounded body's curve the flat paint and glass panels shade with (0, the default: as modelled).
   * Normals only, on outward faces. Set it before the material first compiles.
   */
  roundness = 0;

  override setupPosition(builder: THREE.NodeBuilder): THREE.Node {
    if (this.roundness > 0) normalLocal.assign(roundPanels(normalLocal, this.roundness));
    const steer = this.steerNode ?? this.steerNormalNode;
    if (this.wheelRollNode) {
      normalLocal.assign(rollWheels(normalLocal, this.wheelRollNode, true));
      // On single cars the positionNode rolls and steers the shadow pass too.
      if (this.steerNode) positionLocal.assign(rollWheels(positionLocal, this.wheelRollNode));
    }
    if (steer) normalLocal.assign(steerNormal(normalLocal, steer));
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
