/**
 * Humanoid body geometry (`src/assets/humanoid/body.ts`): a stylised person on the standard rig. Clothes and limbs are
 * whole surfaces (a shirt from hem to collar, a sleeve from shoulder to cuff, a trouser leg from hip to hem) that bend
 * with the joints: each vertex follows its part's bone and may blend toward a second one ({@link HUMANOID_BLEND}). The
 * head is modelled (`head.ts`), hands have fingers, shoes have soles, and every part carries baked shade (`color`:
 * under the chin and arms, inside hems, between the legs).
 *
 * Two levels of detail per part: `lod` 0 (near: first person, chase, hood views) and 1 (far: fewer sides, no ears,
 * eyes, brows or fingers). Parts carry a colour slot (the crowd palette) and, for crowd variety, a variant tag
 * (`group * 256 + option mask`, see {@link HUMANOID_VARIANT}). Geometry is in each bone's frame.
 */
import * as THREE from 'three';
import { HUMANOID_BONES, HUMANOID_PARENT, type HumanoidBone, type HumanoidDims, type HumanoidProportions } from './rig';
import { faceSurface, hairCap, type HairShape } from './head';
import { box, ellipsoid, frontOf, joinShapes, loft, mirrorX, rotateAbout, tube, type Ring } from './shapes';

export type HumanoidSlot = 'skin' | 'hair' | 'shirt' | 'pants' | 'shoes' | 'badge' | 'accent' | 'lens';

/**
 * Vertex attribute (two floats) of a part that bends with a second bone: the bone's index in `HUMANOID_BONES` and how
 * much of the vertex follows it (0 stays on the part's own bone, 1 fully on the other). `_BLEND` in the GLB.
 */
export const HUMANOID_BLEND = '_blend';

/** Crowd variety groups (a part shows when the person's pick for its group is in its option mask). */
export const HUMANOID_VARIANT = { HAIR: 0, HAT: 1, BACK: 2, FACE: 3 } as const;

/** Variant tag of a part shown for `options` of `group`. */
export function variantTag(group: number, ...options: number[]): number {
  return group * 256 + options.reduce((m, o) => m | (1 << o), 0);
}

export interface HumanoidPart {
  /** Mesh name (the body's name, `_`, the part; `_far` on the far LOD's copy). */
  readonly name: string;
  readonly bone: HumanoidBone;
  readonly slot: HumanoidSlot;
  /** In the bone's frame: `position`, `normal`, and where used `color` (baked shade) and {@link HUMANOID_BLEND}. */
  readonly geometry: THREE.BufferGeometry;
  readonly variant?: number;
  /** 0 near only, 1 far only. */
  readonly lod: 0 | 1;
}

/** What a body wears and how it is built (on top of its {@link HumanoidProportions}). */
export interface HumanoidBodySpec extends HumanoidProportions {
  /** Own hair: `default` (a short cut), `short`, `slick`, `cap` (a ball cap in the hair slot), `none`. */
  hair?: 'default' | 'short' | 'slick' | 'cap' | 'none';
  ponytail?: boolean;
  /** Sleeve length (default long). */
  sleeves?: 'long' | 'short';
  /** Zipped jacket: a zip down the front (badge slot) and a stand-up collar. */
  jacket?: boolean;
  /** Sole colour: `light` trainers (badge slot, the default) or `dark` shoes. */
  soles?: 'light' | 'dark';
  /** Long hair down the back. */
  longHair?: boolean;
  /** Narrow waist (with wider `hips`). */
  waist?: boolean;
  belly?: boolean;
  /** Own backpack (pants slot). */
  backpack?: boolean;
  /** Knee-length coat / dress off the hips. */
  coat?: boolean;
  /** Extend the forearm sleeve over the wrist seam on both detail levels. */
  wristCuffs?: boolean;
  /** Ankle-length coat split onto the legs, with a raised collar (badge slot). */
  longCoat?: boolean;
  /** Bib and straps (pants slot). */
  overalls?: boolean;
  /** Tool belt with pouches (shoes slot). */
  toolbelt?: boolean;
  /** Hood down on the back (shirt slot). */
  hood?: boolean;
  /** Headphones (shoes slot). */
  headphones?: boolean;
  /** Uniform: peaked cap (hair crown, shoes brim, badge band), badge, short sleeves, duty belt and holster. */
  police?: boolean;
  /** Crowd variety parts (hair styles, hats, bags, sunglasses). */
  variants?: boolean;
}

interface Detail {
  lod: 0 | 1;
  limb: number;
  torso: number;
  head: number;
  headStacks: number;
  dome: number;
}

const NEAR: Detail = { lod: 0, limb: 9, torso: 14, head: 10, headStacks: 6, dome: 1 };
const FAR: Detail = { lod: 1, limb: 5, torso: 7, head: 6, headStacks: 3, dome: 0 };

/** The second bone a vertex follows, and how much. `p` is in model space at rest. */
type Skin = (p: THREE.Vector3) => readonly [HumanoidBone, number];
/** Baked shade of a vertex: 1 open, 0 black. */
type Shade = (p: THREE.Vector3, n: THREE.Vector3) => number;

const ramp = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Rest positions of every bone in model space. */
export function humanoidRestPositions(dims: HumanoidDims): Record<HumanoidBone, THREE.Vector3> {
  const out = {} as Record<HumanoidBone, THREE.Vector3>;
  for (const b of HUMANOID_BONES) {
    const p = HUMANOID_PARENT[b];
    out[b] = dims.offsets[b].clone();
    if (p) out[b].add(out[p]);
  }
  return out;
}

/** Head landmarks: skull centre and half-axes. */
export function humanoidHead(dims: HumanoidDims): { c: THREE.Vector3; ax: number; ay: number; az: number } {
  const rest = humanoidRestPositions(dims);
  const k = 0.55 + 0.45 * dims.h;
  return {
    c: new THREE.Vector3(0, rest.head.y + 0.1 * k, rest.head.z + 0.018),
    ax: 0.088 * k,
    ay: 0.118 * k,
    az: 0.105 * k,
  };
}

/** Every part of `name`'s body at both levels of detail. */
export function buildHumanoidBody(name: string, spec: HumanoidBodySpec, dims: HumanoidDims): HumanoidPart[] {
  return [...bodyParts(name, spec, dims, NEAR), ...bodyParts(name, spec, dims, FAR)];
}

function bodyParts(name: string, spec: HumanoidBodySpec, d: HumanoidDims, q: Detail): HumanoidPart[] {
  const parts: HumanoidPart[] = [];
  const rest = humanoidRestPositions(d);
  const { h, sw, dp, lw } = d;
  const W = sw;
  const D = dp;
  const Hw = Math.sqrt(sw) * d.hw;
  const far = q.lod === 1;
  const suffix = far ? '_far' : '';
  const _p = new THREE.Vector3();
  const _n = new THREE.Vector3();
  interface Finish {
    variant?: number;
    skin?: Skin;
    shade?: Shade;
  }
  const add = (part: string, bone: HumanoidBone, slot: HumanoidSlot, geo: THREE.BufferGeometry, { variant, skin, shade }: Finish = {}) => {
    const pos = geo.getAttribute('position');
    const nor = geo.getAttribute('normal');
    if (skin) {
      const blend = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        const [b2, w] = skin(_p.fromBufferAttribute(pos, i));
        blend[i * 2] = HUMANOID_BONES.indexOf(b2);
        blend[i * 2 + 1] = w;
      }
      geo.setAttribute(HUMANOID_BLEND, new THREE.BufferAttribute(blend, 2));
    }
    if (shade) {
      const had = geo.getAttribute('color');
      const col = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const t = Math.max(0, shade(_p.fromBufferAttribute(pos, i), _n.fromBufferAttribute(nor, i))) * (had ? had.getX(i) : 1);
        col.fill(t, i * 3, i * 3 + 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    const o = rest[bone];
    geo.translate(-o.x, -o.y, -o.z);
    parts.push({ name: `${name}_${part}${suffix}`, bone, slot, geometry: geo, variant, lod: q.lod });
  };
  /** A left-side part and its mirror on the right. */
  const pair = (
    part: string,
    slot: HumanoidSlot,
    geo: THREE.BufferGeometry,
    which: (s: 'L' | 'R') => HumanoidBone,
    finish: { skin?: (s: 'L' | 'R') => Skin; shade?: Shade } = {},
  ) => {
    const right = mirrorX(geo);
    add(`${part}L`, which('L'), slot, geo, { skin: finish.skin?.('L'), shade: finish.shade });
    add(`${part}R`, which('R'), slot, right, { skin: finish.skin?.('R'), shade: finish.shade });
  };
  const dome = (r: number) => ({ dome: r, rings: q.dome });
  /** Rings the far model leaves out. */
  const near = (...r: Ring[]) => (far ? [] : r);
  const own = (v: number): Finish => ({ variant: spec.variants ? v : undefined });
  const V = HUMANOID_VARIANT;

  // ---------------------------------------------------------------- torso
  const hipY = rest.hips.y;
  /** Rings given with `y` in units of the body's height. */
  const at = (y: number, rx: number, rz: number, o: Partial<Ring> = {}): Ring => ({ y: y * h, rx, rz, ...o });
  const T = rest.thighL;
  const K = rest.shinL;
  const A = rest.footL;
  const thighOf = (x: number): HumanoidBone => (x >= 0 ? 'thighL' : 'thighR');
  /** Follows the legs apart: nothing on the centre line, `max` over the leg. */
  const legSway = (max: number, from: number, to: number): Skin => (p) => [thighOf(p.x), max * ramp(from * h, to * h, p.y) * ramp(0, 0.05, Math.abs(p.x))];
  const pelvisRings: Ring[] = [
    at(0.79, 0.09 * Hw, 0.075 * D, { sq: 2.4 }),
    at(0.85, 0.15 * Hw, 0.096 * D, { back: 0.106 * D, sq: 2.4 }),
    at(0.94, 0.15 * Hw, 0.094 * D, { back: 0.1 * D, sq: 2.3 }),
    at(1.0, spec.waist ? 0.126 * W : 0.136 * W, 0.086 * D),
  ];
  add('pelvis', 'hips', 'pants', loft(far ? pelvisRings.map((r) => ({ ...r, rx: r.rx * 0.93, rz: r.rz * 0.93, back: (r.back ?? r.rz) * 0.93 })) : pelvisRings, q.torso, { bottom: dome(0.022), top: 'none' }), {
    skin: legSway(0.55, 0.9, 0.79),
    shade: (p) => mix(0.6, 1, ramp(0.78 * h, 0.87 * h, p.y)) * mix(1, 0.72, ramp(0.88 * h, 0.95 * h, p.y)),
  });

  // The shirt: hem over the trousers, waist, ribcage, shoulders, collar, in one piece.
  const shirtRings: Ring[] = spec.belly
    ? [
        at(0.885, 0.172 * W, 0.112 * D, { z: 0.006, back: 0.122 * D, sq: 2.3 }),
        at(0.97, 0.178 * W, 0.142 * D, { z: 0.01, back: 0.122 * D, sq: 2.3 }),
        at(1.08, 0.18 * W, 0.162 * D, { z: 0.012, back: 0.108 * D, sq: 2.3 }),
        at(1.18, 0.174 * W, 0.142 * D, { z: 0.01, back: 0.108 * D, sq: 2.3 }),
        at(1.28, 0.17 * W, 0.116 * D, { z: 0.004, back: 0.11 * D, sq: 2.4 }),
      ]
    : [
        at(0.885, 0.167 * Hw, 0.11 * D, { back: 0.121 * D, sq: 2.3 }),
        ...near(at(0.96, 0.163 * Hw, 0.107 * D, { back: 0.115 * D, sq: 2.3 })),
        at(1.05, spec.waist ? 0.138 * W : 0.149 * W, (spec.waist ? 0.093 : 0.101) * D, { sq: 2.2 }),
        ...near(at(1.13, spec.waist ? 0.138 * W : 0.152 * W, (spec.waist ? 0.094 : 0.102) * D, { sq: 2.3 })),
        at(1.21, 0.157 * W, (spec.waist ? 0.112 : 0.106) * D, { back: 0.102 * D, sq: 2.4 }),
        at(1.29, 0.167 * W, (spec.waist ? 0.136 : 0.117) * D, { back: 0.106 * D, sq: 2.5 }),
      ];
  shirtRings.push(
    at(1.36, 0.18 * W, (spec.waist ? 0.124 : 0.118) * D, { back: 0.112 * D, sq: 2.4 }),
    ...near(at(1.415, 0.187 * W, 0.096 * D, { back: 0.104 * D, z: -0.006, sq: 2.3 })),
    at(1.452, 0.165 * W, 0.072 * D, { back: 0.084 * D, z: -0.012, sq: 2.1 }),
    ...near(at(1.476, 0.122 * W, 0.06 * D, { back: 0.07 * D, z: -0.014 })),
    at(1.496, 0.08, 0.056, { back: 0.06, z: -0.014 }),
    at(1.512, 0.058, 0.052, { z: -0.012 }),
  );
  const spine: Skin = (p) => {
    const down = 1 - ramp(0.97 * h, 1.1 * h, p.y);
    return down > 0 ? ['hips', down] : ['chest', ramp(1.13 * h, 1.31 * h, p.y)];
  };
  const underarm = (p: THREE.Vector3) => mix(1, 0.62, ramp(0.13 * W, 0.165 * W, Math.abs(p.x)) * ramp(1.12 * h, 1.24 * h, p.y) * (1 - ramp(1.38 * h, 1.43 * h, p.y)));
  const creases = (p: THREE.Vector3) => 1 - 0.1 * (0.5 + 0.5 * Math.sin(p.y * 118 + p.x * 26)) * ramp(1.26 * h, 1.12 * h, p.y);
  add('torso', 'spine', 'shirt', loft(shirtRings, q.torso, { bottom: 'none', top: 'none' }), {
    skin: spine,
    shade: (p) => underarm(p) * (far ? 1 : creases(p)) * mix(0.82, 1, ramp(0.89 * h, 0.93 * h, p.y)),
  });
  if (!far) {
    const high = spec.jacket ? 0.032 : 0.012;
    const collar = loft(
      [
        at(1.497, 0.07, 0.064, { z: -0.012 }),
        { y: 1.505 * h + high, rx: 0.064, rz: 0.061, z: -0.006 },
        { y: 1.503 * h + high, rx: 0.056, rz: 0.053, z: -0.006 },
        { y: 1.49 * h, rx: 0.05, rz: 0.046, z: -0.008 },
      ],
      10,
      { bottom: 'none', top: 'none' },
    );
    add('neckline', 'chest', 'shirt', collar, { shade: (p) => (Math.hypot(p.x, p.z + 0.008) < 0.057 ? 0.55 : 0.86) });
  }

  add(
    'neck',
    'neck',
    'skin',
    loft(
      [
        { y: 1.46 * h, rx: 0.062, rz: 0.05, z: -0.014 },
        ...near({ y: 1.51 * h, rx: 0.051, rz: 0.048, z: -0.01 }),
        { y: rest.head.y + 0.045 * h, rx: 0.049, rz: 0.05, z: 0.002 },
      ],
      far ? 5 : 9,
      { bottom: 'none', top: 'none' },
    ),
    {
      skin: (p) => (p.y < 1.5 * h ? ['chest', 1 - ramp(1.44 * h, 1.51 * h, p.y)] : ['head', ramp(1.51 * h, rest.head.y + 0.045 * h, p.y)]),
      shade: (p) => mix(0.7, 0.86, ramp(1.47 * h, 1.51 * h, p.y)) * mix(1, 0.7, ramp(rest.head.y, rest.head.y + 0.04 * h, p.y) * ramp(-0.02, 0.04, p.z)),
    },
  );

  // ---------------------------------------------------------------- head
  const hd = humanoidHead(d);
  const hc = hd.c;
  const { ax, ay, az } = hd;
  const face = far
    ? ellipsoid(hc, ax * 0.96, ay, az, q.head, q.headStacks, (lat, r) => {
        if (lat < 0) {
          const f = -lat / (Math.PI / 2);
          r.rx *= 1 - 0.22 * f;
          r.z = (r.z ?? 0) + 0.018 * f;
        }
      })
    : faceSurface(hd);
  const faceZ = (x: number, y: number) => frontOf(face, x, y) ?? hc.z + az * 0.9;
  const eyeY = hc.y + 0.13 * ay;
  const eyeX = 0.031 * (ax / 0.088);
  if (far) {
    const noseY = hc.y - 0.022;
    add('nose', 'head', 'skin', nose(new THREE.Vector3(0, noseY, faceZ(0, noseY) - 0.006)));
  } else {
    for (const s of [1, -1] as const) {
      const side = s > 0 ? 'L' : 'R';
      const ear = ellipsoid(new THREE.Vector3(s * ax * 0.985, hc.y - 0.006, hc.z - 0.012), 0.011, 0.031, 0.019, 7, 3);
      rotateAbout(ear, new THREE.Vector3(s * ax * 0.96, hc.y, hc.z - 0.012), 0, s * 0.35, 0);
      add(`ear${side}`, 'head', 'skin', ear, { shade: (p) => (Math.hypot((p.y - hc.y + 0.006) / 0.031, (p.z - hc.z + 0.012) / 0.019) < 0.5 ? 0.72 : 0.94) });
      // Eye: the white, the iris with its pupil, and a lid line over them.
      const ez = faceZ(s * eyeX, eyeY);
      const white = ellipsoid(new THREE.Vector3(s * eyeX, eyeY, ez - 0.0025), 0.0168, 0.0102, 0.0082, 9, 3);
      add(`white${side}`, 'head', 'badge', white, { shade: (p) => mix(1, 0.62, ramp(eyeY + 0.001, eyeY + 0.008, p.y)) });
      add(`eye${side}`, 'head', 'lens', ellipsoid(new THREE.Vector3(s * eyeX, eyeY - 0.0004, ez + 0.0026), 0.0078, 0.0088, 0.0042, 8, 1));
      const lid = [-1, -0.45, 0.2, 1].map((t) => new THREE.Vector3(s * (eyeX + t * 0.0165), eyeY + 0.0104 - 0.0072 * t * t, ez + 0.0032 - 0.0062 * t * t));
      add(`lid${side}`, 'head', 'skin', tube(s > 0 ? lid : [...lid].reverse(), [0.0016, 0.0034, 0.0034, 0.0022], 4), { shade: () => 0.4 });
      const by = hc.y + 0.32 * ay;
      const brow = [-0.017, -0.004, 0.009, 0.02].map((x, i) => {
        const y = by + [0.002, 0.005, 0.005, -0.003][i];
        return new THREE.Vector3(s * (eyeX + x), y, faceZ(s * (eyeX + x), y) + 0.0005);
      });
      add(`brow${side}`, 'head', 'hair', tube(s > 0 ? brow : [...brow].reverse(), [0.0042, 0.0052, 0.0044, 0.002], 4), { shade: () => 0.85 });
    }
  }
  if (!far) {
    const my = hc.y - 0.52 * ay;
    const mouth = [-0.024, -0.012, 0, 0.012, 0.024].map((x) => {
      const y = my + 26 * x * x * 0.35;
      return new THREE.Vector3(x * (ax / 0.088), y, faceZ(x, y) + 0.0004);
    });
    add('mouth', 'head', 'skin', tube(mouth, [0.001, 0.0022, 0.0024, 0.0022, 0.001], 4), { shade: () => 0.3 });
  }
  add('head', 'head', 'skin', face, far ? { shade: (p) => mix(0.75, 1, ramp(hc.y - ay, hc.y - ay * 0.6, p.y)) } : {});

  // Own hair / headwear.
  const cap = (shape: HairShape) => hairCap(hd, shape, far ? 6 : 20, far ? 1 : 4);
  if (spec.police) {
    const capY = hc.y + 0.042;
    const n = far ? 6 : 14;
    add(
      'cap',
      'head',
      'hair',
      loft(
        [
          { y: capY + 0.016, rx: ax + 0.016, rz: az + 0.016, z: hc.z },
          { y: capY + 0.05, rx: ax + 0.034, rz: az + 0.034, z: hc.z + 0.004 },
          ...near({ y: capY + 0.062, rx: ax + 0.032, rz: az + 0.034, z: hc.z + 0.004 }),
        ],
        n,
        { bottom: 'none', top: { dome: 0.02, rings: q.dome } },
      ),
      { shade: (p) => mix(0.72, 1, ramp(capY + 0.02, capY + 0.055, p.y)) },
    );
    add('brim', 'head', 'shoes', peak(hc, ax, az, 0.04, far));
    add('capband', 'head', 'badge', loft([{ y: capY - 0.006, rx: ax + 0.015, rz: az + 0.017, z: hc.z }, { y: capY + 0.02, rx: ax + 0.019, rz: az + 0.021, z: hc.z }], n, { bottom: 'none', top: 'none' }));
  } else if (spec.hair === 'cap') {
    add('hair', 'head', 'hair', cap({ thick: 0.016, top: 0.016, line: [0.36, 0.34, 0.2, -0.22], locks: 0 }), own(variantTag(V.HAIR, 0)));
    add('peak', 'head', 'hair', peak(hc, ax, az, 0.036, far), own(variantTag(V.HAIR, 0)));
  } else if (spec.hair !== 'none') {
    const style = spec.hair ?? 'default';
    const shape: HairShape =
      style === 'short'
        ? { thick: 0.008, top: 0.012, line: [0.6, 0.42, 0.02, -0.5], locks: 0.15 }
        : style === 'slick'
          ? { thick: 0.01, top: 0.012, line: [0.66, 0.44, 0.02, -0.72], locks: 0.3, quiff: 0.004 }
          : { thick: 0.015, top: 0.026, line: [0.56, 0.42, -0.06, -0.66], locks: 0.4, quiff: 0.02 };
    add('hair', 'head', 'hair', cap(shape), own(variantTag(V.HAIR, 0)));
  }
  if (spec.ponytail) {
    const top = new THREE.Vector3(0, hc.y + 0.03, hc.z - az - 0.005);
    const path = [top, top.clone().add(new THREE.Vector3(0, -0.06, -0.035)), top.clone().add(new THREE.Vector3(0, -0.16, -0.05)), top.clone().add(new THREE.Vector3(0, -0.25, -0.04))];
    add('ponytail', 'head', 'hair', tube(path, [0.024, 0.034, 0.028, 0.01], far ? 4 : 7), {
      ...own(variantTag(V.HAIR, 0)),
      skin: (p) => ['neck', 0.5 * ramp(hc.y - 0.05, hc.y - 0.2, p.y)],
      shade: (p) => mix(0.75, 1, ramp(hc.y - 0.22, hc.y, p.y)),
    });
  }
  if (spec.longHair) add('hairback', 'head', 'hair', hairFall(hc, ax, az, far), {
      ...own(variantTag(V.HAIR, 0)),
      skin: (p) => ['chest', 0.45 * ramp(hc.y - 0.06, hc.y - 0.2, p.y)],
      shade: (p) => mix(0.62, 1, ramp(hc.y - 0.2, hc.y, p.y)),
    });
  if (spec.headphones) {
    for (const s of [1, -1]) {
      const cup = rotateAbout(loft([{ y: -0.018, rx: 0.042, rz: 0.042 }, { y: 0.018, rx: 0.042, rz: 0.042 }], far ? 6 : 10), new THREE.Vector3(), 0, 0, Math.PI / 2);
      cup.translate(s * (ax + 0.02), hc.y - 0.004, hc.z - 0.006);
      add(s > 0 ? 'earcupL' : 'earcupR', 'head', 'shoes', cup);
    }
    const arc: THREE.Vector3[] = [];
    for (let i = 0; i <= (far ? 4 : 8); i++) {
      const t = (Math.PI * i) / (far ? 4 : 8);
      arc.push(new THREE.Vector3(Math.cos(t) * (ax + 0.022), hc.y + Math.sin(t) * (ay + 0.016), hc.z - 0.006));
    }
    add('headband', 'head', 'shoes', tube(arc, 0.012, 4));
  }

  // ---------------------------------------------------------------- arms (left built, right mirrored)
  const S = rest.upperArmL;
  const E = rest.lowerArmL;
  const Wr = rest.handL;
  const along = (a: THREE.Vector3, b: THREE.Vector3, y: number) => {
    const t = (y - a.y) / (b.y - a.y);
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
  };
  /** A ring of the arm at height `y`: on the upper-arm line above the elbow, on the forearm's below it. */
  const armRing = (y: number, r: number, o: Partial<Ring> = {}): Ring => ({ y, rx: r, rz: r, ...(y >= E.y ? along(S, E, y) : along(E, Wr, y)), ...o });
  const armSkin = (s: 'L' | 'R'): Skin => (p) => {
    const fore = 1 - ramp(E.y - 0.055 * h, E.y + 0.05 * h, p.y);
    if (fore > 0) return [`lowerArm${s}`, fore];
    return ['chest', 0.75 * ramp(S.y - 0.06 * h, S.y + 0.05 * h, p.y)];
  };
  const armShade: Shade = (p, n) => mix(1, 0.7, ramp(0.1, -0.9, n.x * Math.sign(p.x)) * ramp(E.y - 0.1 * h, S.y - 0.05 * h, p.y));
  /** Shoulder end of the arm: the deltoid, running in under the shirt's shoulder. */
  const shoulder = (r: number): Ring[] => [
    armRing(S.y - 0.08 * h, r * 0.98),
    armRing(S.y - 0.02 * h, r * 1.05, { x: S.x - 0.006 }),
    ...near(armRing(S.y + 0.026 * h, r * 0.9, { x: S.x - 0.022 })),
  ];
  const short = spec.police || spec.sleeves === 'short';
  const sleeveEnd = short ? S.y - 0.15 * h : spec.wristCuffs ? Wr.y - 0.015 * h : Wr.y + 0.004;
  const loose = short ? 1.16 : 1;
  const bare = loft(
    [
      armRing(Wr.y - 0.004, 0.027 * lw, { rx: 0.023 * lw }),
      armRing(Wr.y + 0.09 * h, 0.036 * lw),
      ...near(armRing(E.y - 0.055 * h, 0.042 * lw)),
      armRing(E.y, 0.039 * lw),
      ...near(armRing(E.y + 0.08 * h, 0.043 * lw)),
      armRing(S.y - 0.1 * h, 0.046 * lw),
    ],
    q.limb,
    { bottom: 'none', top: 'none' },
  );
  const sleeve = loft(
    [
      ...near(armRing(sleeveEnd + 0.012, 0.028 * lw * loose), armRing(sleeveEnd, 0.034 * lw * loose * (short ? 1.4 : 1))),
      armRing(sleeveEnd + 0.004, 0.036 * lw * loose * (short ? 1.4 : 1)),
      ...(short
        ? []
        : [
            ...near(armRing(sleeveEnd + 0.03, 0.036 * lw)),
            armRing(E.y - 0.09 * h, 0.044 * lw),
            ...near(armRing(E.y - 0.035 * h, 0.047 * lw)),
            armRing(E.y, 0.045 * lw),
            ...near(armRing(E.y + 0.035 * h, 0.046 * lw)),
            armRing(E.y + 0.1 * h, 0.05 * lw),
          ]),
      ...shoulder(0.053 * lw * (short ? 1.04 : 1)),
    ],
    q.limb,
    { bottom: far ? 'flat' : 'none', top: dome(0.03 * lw) },
  );
  const cuff = (p: THREE.Vector3) => mix(0.74, 1, ramp(sleeveEnd, sleeveEnd + 0.035, p.y));
  if (short) pair('arm', 'skin', bare, (s) => `upperArm${s}` as HumanoidBone, { skin: armSkin, shade: (p, n) => armShade(p, n) * mix(1, 0.62, ramp(sleeveEnd - 0.03, sleeveEnd + 0.01, p.y)) });
  pair('sleeve', 'shirt', sleeve, (s) => `upperArm${s}` as HumanoidBone, { skin: armSkin, shade: (p, n) => armShade(p, n) * cuff(p) });
  pair('hand', 'skin', hand(Wr, h, far), (s) => `hand${s}` as HumanoidBone, {
    skin: (s) => (p) => [`lowerArm${s}`, 0.5 * ramp(Wr.y - 0.03, Wr.y + 0.005, p.y)],
    shade: (p, n) => mix(1, 0.72, ramp(0.2, -0.9, n.x * Math.sign(p.x))) * mix(1, 0.7, ramp(Wr.y - 0.03, Wr.y, p.y)),
  });

  // ---------------------------------------------------------------- legs
  const legRing = (y: number, r: number, o: Partial<Ring> = {}): Ring => {
    const c = y >= K.y ? along(T, K, y) : along(K, A, y);
    return { y, rx: r, rz: r, x: c.x, z: c.z, ...o };
  };
  const hem = A.y - 0.012;
  const leg = loft(
    [
      ...near(legRing(hem + 0.012, 0.04 * lw)),
      legRing(hem, 0.053 * lw, { rz: 0.054 * lw, back: 0.058 * lw }),
      ...near(legRing(hem + 0.03, 0.051 * lw, { rz: 0.052 * lw, back: 0.055 * lw })),
      legRing(A.y + 0.13 * h, 0.05 * lw),
      ...near(legRing(K.y - 0.12 * h, 0.057 * lw, { back: 0.067 * lw })),
      legRing(K.y - 0.045 * h, 0.055 * lw, { rz: 0.052 * lw }),
      ...near(legRing(K.y, 0.057 * lw, { rz: 0.055 * lw })),
      legRing(K.y + 0.045 * h, 0.06 * lw),
      legRing(K.y + 0.16 * h, 0.07 * lw, { rz: 0.074 * lw }),
      ...near(legRing(T.y - 0.13 * h, 0.077 * lw, { rz: 0.082 * lw })),
      legRing(T.y - 0.05 * h, 0.081 * lw, { rz: 0.086 * lw, back: 0.092 * lw }),
      { y: T.y + 0.05 * h, rx: 0.074 * lw, rz: 0.084 * lw, back: 0.092 * lw, x: T.x - 0.01, z: -0.004 },
    ],
    q.limb,
    { bottom: far ? 'flat' : 'none', top: 'none' },
  );
  const inseam: Shade = (p, n) => mix(1, 0.58, ramp(0.2, -0.9, n.x * Math.sign(p.x)) * ramp(K.y - 0.1 * h, T.y - 0.04, p.y));
  pair('leg', 'pants', leg, (s) => `thigh${s}` as HumanoidBone, {
    skin: (s) => (p) => {
      const shin = 1 - ramp(K.y - 0.06 * h, K.y + 0.055 * h, p.y);
      return shin > 0 ? [`shin${s}`, shin] : ['hips', ramp(T.y - 0.05 * h, T.y + 0.06 * h, p.y)];
    },
    shade: (p, n) => inseam(p, n) * mix(0.72, 1, ramp(hem, hem + 0.04, p.y)) * (far ? 1 : 1 - 0.12 * ramp(0.05, 0.01, Math.abs(p.y - K.y + 0.03)) * ramp(0, 0.8, -n.z)),
  });
  const light = !spec.police && spec.soles !== 'dark';
  pair('shoe', 'shoes', shoe(A, h, far), (s) => `foot${s}` as HumanoidBone, { shade: (p) => mix(0.7, 1, ramp(0.015, 0.045, p.y)) * mix(1, 0.7, ramp(0.085, 0.1, p.y)) });
  if (!far) pair('sole', light ? 'badge' : 'shoes', sole(A, h), (s) => `foot${s}` as HumanoidBone, { shade: (_p, n) => (light ? 0.9 : 0.45) * (n.y < -0.5 ? 0.4 : 1) });

  // ---------------------------------------------------------------- clothing & accessories
  // Torso surface (pelvis, waist, ribcage) at a height: front, back and side extents, for clothing and bags.
  const torso = [...pelvisRings.filter((r) => r.y < shirtRings[0].y), ...shirtRings];
  const surface = (y: number, f: (r: Ring) => number) => {
    let best = -Infinity;
    for (let i = 0; i + 1 < torso.length; i++) {
      const a = torso[i];
      const b = torso[i + 1];
      if (y < a.y || y > b.y || b.y === a.y) continue;
      const t = (y - a.y) / (b.y - a.y);
      best = Math.max(best, f(a) + (f(b) - f(a)) * t);
    }
    return Number.isFinite(best) ? best : f(torso[torso.length - 1]);
  };
  const chestFront = (y: number) => surface(y, (r) => (r.z ?? 0) + r.rz);
  const torsoBack = (y: number) => -surface(y, (r) => (r.back ?? r.rz) - (r.z ?? 0));
  const torsoSide = (y: number) => surface(y, (r) => r.rx);
  const backZ = torsoBack(1.3 * h);
  /** A belt round the clothes at `y`, `out` metres proud of them. */
  const snug = (y: number, height: number, out: number) => {
    const ring = (at: number): Ring => ({ y: at, rx: torsoSide(at) + out, rz: chestFront(at) + out, back: out - torsoBack(at), sq: 2.35 });
    return loft([ring(y - height / 2), ring(y + height / 2)], far ? q.torso : 16, { bottom: 'none', top: 'none' });
  };
  const shoulderTop = 1.49 * h;
  const pack = () => backpack(h, W, backZ, far, chestFront, torsoBack, shoulderTop);
  if (spec.backpack) add('backpack', 'chest', 'pants', pack(), own(variantTag(V.BACK, 0)));
  if (spec.jacket && !far) {
    const ys = [0.915, 1.0, 1.1, 1.2, 1.29, 1.36, 1.41, 1.455, 1.485];
    const zip = tube(ys.map((y) => new THREE.Vector3(0, y * h, chestFront(y * h) - 0.001)), 0.0045, 4);
    add('zip', 'spine', 'badge', zip, { skin: spine, shade: () => 0.8 });
  }
  // Coat skirts swing with the legs; the inside of the hem is dark.
  const skirtShade: Shade = (p) => mix(0.7, 1, ramp(0.35 * h, 0.55 * h, p.y)) * (far ? 1 : 1 - 0.16 * (0.5 + 0.5 * Math.sin(Math.atan2(p.z, p.x) * 7)) * ramp(0.95 * h, 0.6 * h, p.y));
  if (spec.coat) {
    add(
      'coat',
      'hips',
      'shirt',
      loft(
        [
          at(0.485, 0.2 * W, 0.165 * D, { z: -0.004 }),
          at(0.475, 0.22 * W, 0.18 * D, { z: -0.004 }),
          ...near(at(0.58, 0.206 * W, 0.158 * D, { z: -0.002 })),
          at(0.75, 0.187 * Hw, 0.134 * D),
          at(0.9, 0.172 * Hw, 0.116 * D, { back: 0.122 * D, sq: 2.3 }),
          at(1.03, 0.152 * Math.max(W, Hw), 0.104 * D, { sq: 2.2 }),
        ],
        far ? 7 : 16,
        { bottom: 'none', top: 'none' },
      ),
      {
        skin: (p) => (p.y > 0.95 * h ? ['spine', 0.5 * ramp(0.95 * h, 1.04 * h, p.y)] : legSway(0.96, 0.95, 0.82)(p)),
        shade: skirtShade,
      },
    );
    if (!far) add('coatbelt', 'spine', 'shirt', snug(1.02 * h, 0.05, 0.016), { skin: spine, shade: () => 0.62 });
  }
  if (spec.longCoat) {
    add(
      'coat',
      'hips',
      'shirt',
      loft([at(0.76, 0.185 * Hw, 0.138 * D), at(0.88, 0.176 * Hw, 0.122 * D, { sq: 2.3 }), at(1.03, 0.157 * W, 0.107 * D, { sq: 2.3 })], far ? 7 : 14, { bottom: 'none', top: 'none' }),
      { skin: legSway(0.9, 0.95, 0.8), shade: skirtShade },
    );
    const skirtX = T.x * 0.8;
    const skirt = loft(
      [
        ...near(at(0.145, 0.135 * W, 0.17 * D, { x: skirtX + 0.02 })),
        at(0.13, 0.15 * W, 0.19 * D, { x: skirtX + 0.02 }),
        at(0.5, 0.13 * W, 0.155 * D, { x: skirtX + 0.015 }),
        { y: T.y - 0.02, rx: 0.12 * W, rz: 0.13 * D, x: skirtX },
      ],
      far ? 5 : 10,
      { bottom: 'none', top: 'none' },
    );
    pair('skirt', 'shirt', skirt, (s) => `thigh${s}` as HumanoidBone, {
      skin: (s) => (p) => (p.y < K.y ? [`shin${s}`, 0.55 * ramp(K.y, 0.15 * h, p.y)] : ['hips', 0.6 * ramp(T.y - 0.12, T.y, p.y)]),
      shade: (p) => mix(0.66, 1, ramp(0.12 * h, 0.4 * h, p.y)),
    });
    add(
      'collar',
      'chest',
      'badge',
      loft(
        [
          { y: 1.45 * h, rx: 0.112, rz: 0.09, z: -0.014 },
          { y: 1.53 * h, rx: 0.1, rz: 0.084, z: -0.018 },
          ...near({ y: 1.528 * h, rx: 0.092, rz: 0.075, z: -0.018 }, { y: 1.48 * h, rx: 0.074, rz: 0.062, z: -0.014 }),
        ],
        far ? 6 : 12,
        { bottom: 'none', top: 'none' },
      ),
      { shade: (p) => (Math.abs(p.x) < 0.095 && Math.hypot(p.x / 0.098, (p.z + 0.016) / 0.08) < 0.97 ? 0.5 : 0.95) },
    );
  }
  if (spec.overalls) {
    add('bib', 'chest', 'pants', box(new THREE.Vector3(0, 1.27 * h, chestFront(1.29 * h) - 0.018), 0.2 * W, 0.17 * h, 0.05));
    for (const s of [1, -1]) {
      const strap = [
        [0.075, 1.33, chestFront(1.33 * h) + 0.003],
        [0.085, 1.42, chestFront(1.42 * h) + 0.004],
        [0.09, 1.475, -0.012],
        [0.08, 1.42, torsoBack(1.42 * h) - 0.004],
        [0.05, 1.2, torsoBack(1.2 * h) - 0.004],
      ].map(([x, y, z]) => new THREE.Vector3(s * x * W, y * h, z));
      add(s > 0 ? 'strapL' : 'strapR', 'chest', 'pants', tube(strap, 0.013, far ? 3 : 4), { shade: () => 0.9 });
    }
    const over = shirtRings.filter((r) => r.y < 1.22 * h).map((r) => ({ ...r, rx: r.rx + 0.012, rz: r.rz + 0.012, back: (r.back ?? r.rz) + 0.012 }));
    add('bibpants', 'spine', 'pants', loft(over, q.torso, { bottom: 'none', top: 'none' }), { skin: spine, shade: (p) => underarm(p) * mix(0.8, 1, ramp(0.9 * h, 0.98 * h, p.y)) });
  }
  if (spec.toolbelt) {
    add('toolbelt', 'spine', 'shoes', snug(hipY + 0.05 * h, 0.05, 0.02), { skin: spine });
    for (const s of [1, -1]) {
      add(s > 0 ? 'pouchL' : 'pouchR', 'hips', 'shoes', box(new THREE.Vector3(s * (0.163 * Hw + 0.025), hipY - 0.02, 0.01), 0.055, 0.13, 0.11));
    }
  }
  if (spec.hood) {
    add('hood', 'chest', 'shirt', ellipsoid(new THREE.Vector3(0, 1.46 * h, backZ + 0.005), 0.12 * W, 0.068, 0.075, far ? 6 : 12, far ? 2 : 4), { shade: (p) => (p.z > backZ && p.y > 1.46 * h ? 0.5 : 0.95) });
  }
  if (spec.police) {
    add('belt', 'spine', 'shoes', snug(hipY + 0.07 * h, 0.05, 0.008), { skin: spine });
    add('holster', 'hips', 'shoes', box(new THREE.Vector3(-(0.161 * Hw + 0.022), hipY - 0.03, 0.005), 0.045, 0.15, 0.085));
    add('badge', 'chest', 'badge', box(new THREE.Vector3(0.085 * W, 1.355 * h, chestFront(1.355 * h) + 0.002), 0.045, 0.055, 0.012));
  }

  // ---------------------------------------------------------------- crowd variants
  if (spec.variants) {
    const only = (v: number): Finish => ({ variant: v });
    add('crop', 'head', 'hair', hairCap(hd, { thick: 0.007, top: 0.011, line: [0.6, 0.44, 0.04, -0.48], locks: 0.12 }, far ? 6 : 12, far ? 1 : 3), only(variantTag(V.HAIR, 1, 3, 5)));
    add('afro', 'head', 'hair', ellipsoid(new THREE.Vector3(0, hc.y + 0.05, hc.z - 0.045), ax + 0.045, ay * 0.82 + 0.034, az + 0.034, far ? 6 : 12, far ? 2 : 6), {
      ...only(variantTag(V.HAIR, 2)),
      shade: (p) => mix(0.6, 1, ramp(hc.y - 0.06, hc.y + 0.06, p.y)) * (0.86 + 0.14 * Math.sin(p.x * 160) * Math.sin(p.y * 170 + p.z * 150)),
    });
    add('bun', 'head', 'hair', ellipsoid(new THREE.Vector3(0, hc.y + ay * 0.78, hc.z - az * 0.6), 0.04, 0.036, 0.04, far ? 5 : 9, far ? 2 : 4), { ...only(variantTag(V.HAIR, 3)), shade: (p) => mix(0.6, 1, ramp(hc.y + ay * 0.55, hc.y + ay * 0.85, p.y)) });
    add('longback', 'head', 'hair', hairFall(hc, ax, az, far), {
      ...only(variantTag(V.HAIR, 5)),
      skin: (p) => ['chest', 0.45 * ramp(hc.y - 0.06, hc.y - 0.2, p.y)],
      shade: (p) => mix(0.62, 1, ramp(hc.y - 0.2, hc.y, p.y)),
    });
    const crown = (e: number, front: number, back: number) => hairCap(hd, { thick: e, top: e, line: [front, front, (front + back) / 2, back], locks: 0 }, far ? 6 : 12, far ? 1 : 3);
    add('crown', 'head', 'accent', crown(0.024, 0.3, -0.16), only(variantTag(V.HAT, 1, 2)));
    add('cappeak', 'head', 'accent', peak(hc, ax, az, 0.032, far), only(variantTag(V.HAT, 2)));
    add('brim', 'head', 'accent', loft([{ y: hc.y + 0.05, rx: 0.2, rz: 0.21, z: hc.z }, { y: hc.y + 0.062, rx: 0.19, rz: 0.2, z: hc.z }], far ? 7 : 14, { flat: true }), only(variantTag(V.HAT, 3)));
    add('sunhat', 'head', 'accent', loft([{ y: hc.y + 0.05, rx: ax + 0.02, rz: az + 0.02, z: hc.z }, { y: hc.y + 0.15, rx: ax + 0.012, rz: az + 0.012, z: hc.z }], far ? 6 : 10, { bottom: 'none', top: 'flat' }), only(variantTag(V.HAT, 3)));
    add('visorband', 'head', 'accent', loft([{ y: hc.y + 0.03, rx: ax + 0.013, rz: az + 0.013, z: hc.z }, { y: hc.y + 0.06, rx: ax + 0.014, rz: az + 0.014, z: hc.z }], far ? 6 : 12, { bottom: 'none', top: 'none' }), only(variantTag(V.HAT, 4)));
    add('visorpeak', 'head', 'accent', peak(hc, ax, az, 0.035, far), only(variantTag(V.HAT, 4)));
    add('bucketbrim', 'head', 'accent', loft([{ y: hc.y + 0.015, rx: 0.155, rz: 0.165, z: hc.z }, { y: hc.y + 0.06, rx: ax + 0.03, rz: az + 0.03, z: hc.z }], far ? 7 : 12, { bottom: 'flat', top: 'none' }), only(variantTag(V.HAT, 5)));
    add('bucket', 'head', 'accent', loft([{ y: hc.y + 0.05, rx: ax + 0.028, rz: az + 0.028, z: hc.z }, { y: hc.y + 0.135, rx: ax + 0.018, rz: az + 0.018, z: hc.z }], far ? 6 : 10, { bottom: 'none', top: 'flat' }), only(variantTag(V.HAT, 5)));
    add('bandana', 'head', 'accent', crown(0.017, 0.45, -0.3), only(variantTag(V.HAT, 6)));
    add('bandanaknot', 'head', 'accent', ellipsoid(new THREE.Vector3(0, hc.y + 0.01, hc.z - az - 0.02), 0.03, 0.026, 0.024, far ? 4 : 6, far ? 1 : 2), only(variantTag(V.HAT, 6)));
    add('shades', 'head', 'lens', shades(hd, eyeX, eyeY, faceZ(0.012, eyeY), far), only(variantTag(V.FACE, 1)));
    add('pack', 'chest', 'accent', pack(), only(variantTag(V.BACK, 1)));
    const bagX = Math.max(torsoSide(0.95 * h), torsoSide(1.05 * h)) + 0.036;
    add('bag', 'spine', 'accent', bagShape(new THREE.Vector3(bagX, 0.95 * h, 0.01), 0.07, 0.2, 0.25, far), only(variantTag(V.BACK, 2)));
    // Diagonal over the clothes: up the chest, over the far shoulder, down the back.
    const skinAt = (x: number, y: number, side: 1 | -1) => {
      const front = side > 0 ? chestFront(y) : torsoBack(y);
      const rx = torsoSide(y);
      const mid = (chestFront(y) + torsoBack(y)) / 2;
      return mid + (front - mid) * Math.max(0, 1 - Math.min(1, Math.abs(x) / rx) ** 2.4) ** (1 / 2.4) + side * 0.007;
    };
    const steps = far ? [0, 0.5, 1] : [0, 0.2, 0.4, 0.6, 0.8, 1];
    const rise = (t: number, side: 1 | -1) => {
      const x = mix(bagX - 0.03, -0.085 * W, t);
      const y = mix(1.03, 1.45, t) * h;
      return new THREE.Vector3(x, y, skinAt(x, y, side));
    };
    const strapPath = [...steps.map((t) => rise(t, 1)), new THREE.Vector3(-0.09 * W, shoulderTop + 0.002, -0.014), ...[...steps].reverse().map((t) => rise(t, -1))];
    add('strap', 'chest', 'accent', tube(strapPath, 0.011, far ? 3 : 4), { ...only(variantTag(V.BACK, 2)), skin: (p) => ['spine', 1 - ramp(1.1 * h, 1.3 * h, p.y)] });
  }
  return parts;
}

/** Nose of the far model: a small wedge off the face (tip forward and down). */
function nose(base: THREE.Vector3): THREE.BufferGeometry {
  const tip = new THREE.Vector3(base.x, base.y - 0.012, base.z + 0.024);
  const top = new THREE.Vector3(base.x, base.y + 0.022, base.z - 0.002);
  const l = new THREE.Vector3(base.x + 0.016, base.y - 0.016, base.z - 0.002);
  const r = new THREE.Vector3(base.x - 0.016, base.y - 0.016, base.z - 0.002);
  const pos = [tip, top, l, tip, r, top, tip, l, r].flatMap((v) => [v.x, v.y, v.z]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.setIndex(Array.from({ length: 9 }, (_, i) => i));
  return g;
}

/** Sunglasses: two lenses, a bridge and the arms back to the ears. */
function shades(hd: { c: THREE.Vector3; ax: number }, ex: number, ey: number, z: number, far: boolean): THREE.BufferGeometry {
  if (far) return box(new THREE.Vector3(0, ey, z + 0.006), 0.13, 0.034, 0.016);
  const lens = (s: number) => {
    const g = loft([{ y: -0.004, rx: 0.023, rz: 0.018, sq: 3 }, { y: 0.003, rx: 0.021, rz: 0.016, sq: 3 }], 10, { bottom: 'none' });
    g.rotateX(Math.PI / 2);
    g.rotateY(s * 0.22);
    return g.translate(s * ex, ey - 0.001, z + 0.008);
  };
  const arm = (s: number) => tube([new THREE.Vector3(s * (ex + 0.021), ey + 0.006, z + 0.004), new THREE.Vector3(s * hd.ax * 0.99, ey + 0.006, hd.c.z + 0.03), new THREE.Vector3(s * hd.ax, ey + 0.002, hd.c.z)], 0.003, 3);
  return joinShapes(lens(1), lens(-1), box(new THREE.Vector3(0, ey + 0.004, z + 0.012), 0.022, 0.005, 0.005), arm(1), arm(-1));
}

/** Soft bag: a box with rounded edges and a rounded top. */
function bagShape(c: THREE.Vector3, w: number, height: number, depth: number, far: boolean): THREE.BufferGeometry {
  if (far) return box(c, w, height, depth);
  const ring = (y: number, k: number): Ring => ({ y: c.y + y * height, rx: (w / 2) * k, rz: (depth / 2) * k, x: c.x, z: c.z, sq: 4.5 });
  const g = loft([ring(-0.5, 0.86), ring(-0.42, 1), ring(0.3, 1), ring(0.44, 0.9)], 12, { bottom: 'flat', top: { dome: height * 0.07, rings: 0 } });
  const p = g.getAttribute('position');
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) col.fill(mix(0.7, 1, ramp(-0.5, -0.1, (p.getY(i) - c.y) / height)), i * 3, i * 3 + 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Hand (left, at wrist `w`): a palm, four fingers curling in (palm toward -X) and a thumb forward. */
function hand(w: THREE.Vector3, h: number, far: boolean): THREE.BufferGeometry {
  const L = 0.17 * h;
  if (far) {
    return loft(
      [
        { y: w.y - L * 0.88, rx: 0.017, rz: 0.032, x: w.x - 0.012, z: w.z + 0.004 },
        { y: w.y - 0.01, rx: 0.02, rz: 0.03, x: w.x, z: w.z },
      ],
      4,
      { bottom: { dome: 0.02, rings: 0 }, top: 'flat', phase: 0.5 },
    );
  }
  const palm = loft(
    [
      { y: w.y - L * 0.52, rx: 0.014, rz: 0.038, x: w.x - 0.003, z: w.z + 0.003, sq: 2.6 },
      { y: w.y - L * 0.28, rx: 0.018, rz: 0.038, x: w.x, z: w.z + 0.003, sq: 2.4 },
      { y: w.y + 0.006, rx: 0.02, rz: 0.026, x: w.x, z: w.z },
    ],
    8,
    { bottom: { dome: 0.006, rings: 0 }, top: 'none' },
  );
  const fingers = [0.029, 0.0105, -0.008, -0.0255].map((z, i) => {
    const len = L * [0.4, 0.46, 0.43, 0.34][i];
    const r = [0.0088, 0.0092, 0.0088, 0.0078][i];
    const base = new THREE.Vector3(w.x - 0.003, w.y - L * 0.5, w.z + 0.003 + z);
    const at = (dx: number, dy: number) => base.clone().add(new THREE.Vector3(dx, -dy * len, 0));
    return tube([at(0, -0.12), at(-0.004, 0.5), at(-0.017, 1)], [r, r * 0.98, r * 0.72], 5);
  });
  const thumbBase = new THREE.Vector3(w.x - 0.004, w.y - 0.026, w.z + 0.024);
  const thumb = tube(
    [thumbBase, thumbBase.clone().add(new THREE.Vector3(-0.008, -0.03, 0.017)), thumbBase.clone().add(new THREE.Vector3(-0.018, -0.06, 0.018))],
    [0.0135, 0.0115, 0.008],
    5,
  );
  return joinShapes(palm, ...fingers, thumb);
}

/** Shoe (left, at ankle `a`): heel to toe along +Z, sole at y = 0. */
function shoe(a: THREE.Vector3, h: number, far: boolean): THREE.BufferGeometry {
  // (along z, half-width, half-height, centre height above the sole)
  const prof: [number, number, number, number][] = far
    ? [
        [-0.065, 0.038, 0.042, 0.045],
        [0.02, 0.05, 0.048, 0.05],
        [0.16, 0.046, 0.026, 0.028],
      ]
    : [
        [-0.062, 0.034, 0.042, 0.054],
        [-0.035, 0.042, 0.05, 0.058],
        [0.02, 0.045, 0.049, 0.059],
        [0.07, 0.049, 0.036, 0.046],
        [0.12, 0.05, 0.027, 0.038],
        [0.16, 0.043, 0.02, 0.032],
      ];
  const k = 0.7 + 0.3 * h;
  const rings: Ring[] = prof.map(([z, hw, hh, cy]) => ({ y: z * k, rx: hw, rz: hh, z: -cy }));
  const g = loft(rings, far ? 5 : 9, { bottom: { dome: 0.01, rings: 0 }, top: { dome: 0.022, rings: far ? 0 : 1 } });
  // Loft axis +Y → +Z (heel to toe), ring z → -y (height).
  g.applyMatrix4(new THREE.Matrix4().makeRotationX(Math.PI / 2));
  g.translate(a.x, 0, a.z + 0.012);
  return g;
}

/** Shoe sole (left): a slab with a rounded outline, a little proud of the upper. */
function sole(a: THREE.Vector3, h: number): THREE.BufferGeometry {
  const k = 0.7 + 0.3 * h;
  const ring = (y: number, e: number): Ring => ({ y, rx: 0.05 + e, rz: 0.128 * k + e, back: 0.127 * k + e, x: a.x, z: a.z + 0.012 + 0.054 * k, sq: 2.5 });
  const g = loft([ring(0.0005, -0.004), ring(0.007, 0.001), ring(0.022, 0)], 12, { bottom: 'flat', top: 'flat' });
  // Toe and heel spring: the ends curve up off the ground, so a rolling foot does not dig in.
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const z = (p.getZ(i) - a.z) / k;
    p.setY(i, p.getY(i) + 0.022 * Math.max(0, (z - 0.1) / 0.095) ** 2 + 0.01 * Math.max(0, (-z - 0.02) / 0.04) ** 2);
  }
  g.computeVertexNormals();
  return g;
}

/** Backpack on the back (chest bone), with shoulder straps on the near LOD. */
function backpack(
  h: number,
  W: number,
  backZ: number,
  far: boolean,
  front: (y: number) => number,
  back: (y: number) => number,
  top: number,
): THREE.BufferGeometry {
  const c = new THREE.Vector3(0, 1.28 * h, backZ - 0.075);
  if (far) return box(c, 0.3 * W, 0.4 * h, 0.16);
  const straps = [1, -1].map((s) =>
    tube(
      [
        new THREE.Vector3(s * 0.09 * W, 1.12 * h, back(1.12 * h) - 0.004),
        new THREE.Vector3(s * 0.12 * W, 1.24 * h, front(1.24 * h) - 0.006),
        new THREE.Vector3(s * 0.105 * W, 1.42 * h, front(1.42 * h) + 0.002),
        new THREE.Vector3(s * 0.1 * W, top - 0.012, (front(1.42 * h) + back(1.42 * h)) * 0.5),
        new THREE.Vector3(s * 0.09 * W, 1.42 * h, back(1.42 * h) - 0.006),
      ],
      0.014,
      4,
    ),
  );
  return joinShapes(bagShape(c, 0.3 * W, 0.4 * h, 0.17, far), bagShape(new THREE.Vector3(0, 1.19 * h, backZ - 0.16), 0.21 * W, 0.17 * h, 0.05, far), ...straps);
}

/** Ball-cap peak / visor: a flat wedge over the brow. */
function peak(hc: THREE.Vector3, ax: number, az: number, lift: number, far: boolean): THREE.BufferGeometry {
  const y = hc.y + lift;
  const g = loft(
    [
      { y: -0.006, rx: ax * 0.95, rz: 0.07, z: 0 },
      { y: 0.006, rx: ax * 0.92, rz: 0.066, z: 0 },
    ],
    far ? 5 : 9,
    { flat: true },
  );
  // Only the front half sticks out of the crown; tipped down a little.
  g.translate(0, y, hc.z + az * 0.72);
  return rotateAbout(g, new THREE.Vector3(0, y, hc.z + az * 0.72), 0.18, 0, 0);
}

/** Long hair falling down the back of the head to the shoulders. */
function hairFall(hc: THREE.Vector3, ax: number, az: number, far: boolean): THREE.BufferGeometry {
  return loft(
    [
      { y: hc.y - 0.2, rx: ax + 0.006, rz: 0.03, z: hc.z - az * 0.72 },
      { y: hc.y - 0.06, rx: ax + 0.018, rz: 0.045, z: hc.z - az * 0.66 },
      { y: hc.y + 0.03, rx: ax + 0.012, rz: 0.055, z: hc.z - az * 0.55 },
    ],
    far ? 5 : 10,
    { bottom: { dome: 0.02, rings: 0 }, top: 'flat' },
  );
}
