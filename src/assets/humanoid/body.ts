/**
 * Humanoid body geometry (`src/assets/humanoid/body.ts`): a stylised low-poly person built from rigid, overlapping
 * segments on the standard rig — a shaped pelvis, waist and ribcage, a neck, a head with a jaw, nose, ears, eyes and
 * brows, tapered upper arms and forearms, hands with a thumb, thighs, shins with a calf and shoes — each segment
 * capped with a dome centred on its joint, so a bent knee or elbow stays closed (no skinning needed: one bone per
 * vertex, the crowd shader's cost is unchanged).
 *
 * Two levels of detail per part: `lod` 0 (near: first person, chase, hood views) and 1 (far: fewer sides, no ears,
 * eyes, brows or thumbs). Parts carry a colour slot (the crowd palette) and, for crowd variety, a variant tag
 * (`group * 256 + option mask`, see {@link HUMANOID_VARIANT}). Geometry is in each bone's frame.
 */
import * as THREE from 'three';
import { HUMANOID_BONES, HUMANOID_PARENT, type HumanoidBone, type HumanoidDims, type HumanoidProportions } from './rig';
import { box, ellipsoid, loft, mirrorX, rotateAbout, shell, tube, type Ring } from './shapes';

export type HumanoidSlot = 'skin' | 'hair' | 'shirt' | 'pants' | 'shoes' | 'badge' | 'accent' | 'lens';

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
  /** In the bone's frame. */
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

const NEAR: Detail = { lod: 0, limb: 8, torso: 10, head: 10, headStacks: 6, dome: 1 };
const FAR: Detail = { lod: 1, limb: 4, torso: 6, head: 6, headStacks: 3, dome: 0 };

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
  const add = (part: string, bone: HumanoidBone, slot: HumanoidSlot, geo: THREE.BufferGeometry, variant?: number) => {
    const o = rest[bone];
    geo.translate(-o.x, -o.y, -o.z);
    parts.push({ name: `${name}_${part}${suffix}`, bone, slot, geometry: geo, variant, lod: q.lod });
  };
  /** A left-side part and its mirror on the right. */
  const pair = (part: string, slot: HumanoidSlot, geo: THREE.BufferGeometry, which: (s: 'L' | 'R') => HumanoidBone, variant?: number) => {
    const right = mirrorX(geo);
    add(`${part}L`, which('L'), slot, geo, variant);
    add(`${part}R`, which('R'), slot, right, variant);
  };
  const dome = (r: number) => ({ dome: r, rings: q.dome });
  const own = (v: number) => (spec.variants ? v : undefined);
  const V = HUMANOID_VARIANT;

  // ---------------------------------------------------------------- torso
  const hipY = rest.hips.y;
  const pelvisRings: Ring[] = [
    { y: 0.8 * h, rx: 0.075 * Hw, rz: 0.068 * D },
    { y: 0.86 * h, rx: 0.14 * Hw, rz: 0.094 * D },
    { y: 0.95 * h, rx: 0.155 * Hw, rz: 0.101 * D, z: -0.004 },
    { y: 1.03 * h, rx: spec.waist ? 0.14 * W : 0.15 * W, rz: 0.098 * D },
  ];
  add('pelvis', 'hips', 'pants', loft(pelvisRings, q.torso, { bottom: dome(0.022), top: 'none' }));

  const waist = spec.waist ? 0.122 * W : spec.belly ? 0.168 * W : 0.142 * W;
  const absRings: Ring[] = spec.belly
    ? [
        { y: 0.98 * h, rx: 0.16 * W, rz: 0.11 * D, z: 0.008 },
        { y: 1.09 * h, rx: waist, rz: 0.138 * D, z: 0.03 },
        { y: 1.19 * h, rx: 0.165 * W, rz: 0.125 * D, z: 0.016 },
        { y: 1.27 * h, rx: 0.162 * W, rz: 0.11 * D, z: 0.004 },
      ]
    : [
        { y: 0.98 * h, rx: spec.waist ? 0.138 * W : 0.148 * W, rz: 0.097 * D },
        { y: 1.09 * h, rx: waist, rz: (spec.waist ? 0.088 : 0.095) * D, z: 0.004 },
        { y: 1.19 * h, rx: 0.152 * W, rz: 0.102 * D, z: 0.006 },
        { y: 1.27 * h, rx: 0.158 * W, rz: 0.105 * D, z: 0.004 },
      ];
  add('abdomen', 'spine', 'shirt', loft(absRings, q.torso, { bottom: 'none', top: 'none' }));

  const chestRings: Ring[] = [
    { y: 1.22 * h, rx: 0.155 * W, rz: 0.104 * D, z: 0.004 },
    { y: 1.31 * h, rx: 0.168 * W, rz: (spec.waist ? 0.124 : 0.113) * D, z: spec.waist ? 0.018 : 0.01 },
    { y: 1.39 * h, rx: 0.172 * W, rz: 0.108 * D, z: 0.002 },
    { y: 1.45 * h, rx: 0.148 * W, rz: 0.088 * D, z: -0.008 },
  ];
  add('torso', 'chest', 'shirt', loft(chestRings, q.torso, { bottom: 'none', top: { dome: 0.045 * h, rings: far ? 0 : 1 } }));

  add(
    'neck',
    'neck',
    'skin',
    loft(
      [
        { y: 1.44 * h, rx: 0.05, rz: 0.048, z: -0.016 },
        { y: rest.head.y + 0.05 * h, rx: 0.044, rz: 0.043, z: 0.0 },
      ],
      far ? 5 : 8,
      { bottom: 'none', top: 'none' },
    ),
  );

  // ---------------------------------------------------------------- head
  const hd = humanoidHead(d);
  const hc = hd.c;
  const { ax, ay, az } = hd;
  add(
    'head',
    'head',
    'skin',
    ellipsoid(hc, ax, ay, az, q.head, q.headStacks, (lat, r) => {
      if (lat < 0) {
        const f = -lat / (Math.PI / 2);
        r.rx *= 1 - 0.2 * f;
        r.z = (r.z ?? 0) + 0.014 * f;
      }
    }),
  );
  const faceZ = (x: number, y: number) => {
    const u = 1 - (x / ax) ** 2 - ((y - hc.y) / ay) ** 2;
    return hc.z + az * Math.sqrt(Math.max(0.05, u));
  };
  const noseY = hc.y - 0.022;
  const noseZ = faceZ(0, noseY) - 0.006;
  add('nose', 'head', 'skin', nose(new THREE.Vector3(0, noseY, noseZ), far));
  if (!far) {
    for (const s of [1, -1]) {
      const ear = ellipsoid(new THREE.Vector3(s * ax * 0.97, hc.y - 0.008, hc.z - 0.012), 0.014, 0.028, 0.019, 5, 2);
      add(s > 0 ? 'earL' : 'earR', 'head', 'skin', ear);
      const ex = s * 0.031;
      const ey = hc.y + 0.008;
      add(s > 0 ? 'eyeL' : 'eyeR', 'head', 'lens', ellipsoid(new THREE.Vector3(ex, ey, faceZ(ex, ey) - 0.003), 0.013, 0.01, 0.006, 6, 1));
      add(s > 0 ? 'browL' : 'browR', 'head', 'hair', rotateAbout(box(new THREE.Vector3(ex, ey + 0.024, faceZ(ex, ey + 0.024) - 0.001), 0.032, 0.008, 0.012), new THREE.Vector3(ex, ey + 0.024, 0), 0, 0, -s * 0.12));
    }
  }

  // Own hair / headwear.
  const hairSides = far ? 5 : 10;
  const hairStacks = far ? 1 : 3;
  if (spec.police) {
    const capY = hc.y + 0.035;
    add('cap', 'head', 'hair', loft(
      [
        { y: capY, rx: ax + 0.016, rz: az + 0.016, z: hc.z },
        { y: capY + 0.06, rx: ax + 0.026, rz: az + 0.03, z: hc.z + 0.006 },
        { y: capY + 0.08, rx: ax + 0.027, rz: az + 0.032, z: hc.z + 0.01 },
      ],
      far ? 6 : 10,
      { bottom: 'none', top: 'flat' },
    ));
    add('brim', 'head', 'shoes', rotateAbout(box(new THREE.Vector3(0, capY + 0.004, hc.z + az + 0.04), 0.15, 0.012, 0.075), new THREE.Vector3(0, capY, hc.z + az), 0.28, 0, 0));
    add('capband', 'head', 'badge', loft(
      [
        { y: capY - 0.002, rx: ax + 0.019, rz: az + 0.019, z: hc.z },
        { y: capY + 0.024, rx: ax + 0.024, rz: az + 0.026, z: hc.z + 0.002 },
      ],
      far ? 6 : 10,
      { bottom: 'none', top: 'none' },
    ));
  } else if (spec.hair === 'cap') {
    add('hair', 'head', 'hair', shell(hc, ax + 0.016, ay + 0.014, az + 0.016, 0.32, -0.18, hairSides, hairStacks), own(variantTag(V.HAIR, 0)));
    add('peak', 'head', 'hair', peak(hc, ax, az, 0.03, far), own(variantTag(V.HAIR, 0)));
  } else if (spec.hair !== 'none') {
    const style = spec.hair ?? 'default';
    const g =
      style === 'short'
        ? shell(hc, ax + 0.008, ay + 0.008, az + 0.008, 0.5, -0.3, hairSides, hairStacks)
        : style === 'slick'
          ? shell(new THREE.Vector3(hc.x, hc.y, hc.z - 0.006), ax + 0.01, ay + 0.004, az + 0.014, 0.55, -0.38, hairSides, hairStacks)
          : shell(new THREE.Vector3(hc.x, hc.y + 0.004, hc.z - 0.004), ax + 0.013, ay + 0.012, az + 0.015, 0.42, -0.5, hairSides, hairStacks);
    add('hair', 'head', 'hair', g, own(variantTag(V.HAIR, 0)));
  }
  if (spec.ponytail) {
    const top = new THREE.Vector3(0, hc.y + 0.03, hc.z - az - 0.005);
    const path = [top, top.clone().add(new THREE.Vector3(0, -0.06, -0.035)), top.clone().add(new THREE.Vector3(0, -0.16, -0.05)), top.clone().add(new THREE.Vector3(0, -0.25, -0.04))];
    add('ponytail', 'head', 'hair', tube(path, [0.03, 0.034, 0.028, 0.012], far ? 4 : 6), own(variantTag(V.HAIR, 0)));
  }
  if (spec.longHair) add('hairback', 'head', 'hair', hairFall(hc, ax, az, far), own(variantTag(V.HAIR, 0)));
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
  const armRing = (y: number, r: number, a: THREE.Vector3, b: THREE.Vector3): Ring => ({ y, rx: r, rz: r, ...along(a, b, y) });
  const upperR = [0.043 * lw, 0.049 * lw, 0.055 * lw];
  const upper = loft(
    [armRing(E.y, upperR[0], S, E), armRing(S.y - 0.15 * h, upperR[1], S, E), armRing(S.y, upperR[2], S, E)],
    q.limb,
    { bottom: dome(upperR[0]), top: dome(upperR[2]) },
  );
  const lowerR = [0.031 * lw, 0.04 * lw, 0.042 * lw];
  const cuffY = spec.wristCuffs && !spec.police ? Wr.y - 0.015 * h : Wr.y + 0.012;
  const lower = loft(
    [armRing(cuffY, lowerR[0], E, Wr), armRing(E.y - 0.08 * h, lowerR[1], E, Wr), armRing(E.y, lowerR[2], E, Wr)],
    q.limb,
    { bottom: 'flat', top: dome(lowerR[2]) },
  );
  if (spec.police) {
    pair('arm', 'skin', upper, (s) => `upperArm${s}` as HumanoidBone);
    pair('forearm', 'skin', lower, (s) => `lowerArm${s}` as HumanoidBone);
    const sleeve = loft(
      [armRing(S.y - 0.13 * h, 0.058 * lw, S, E), armRing(S.y, 0.06 * lw, S, E)],
      q.limb,
      { bottom: 'flat', top: dome(0.06 * lw) },
    );
    pair('sleeve', 'shirt', sleeve, (s) => `upperArm${s}` as HumanoidBone);
  } else {
    pair('arm', 'shirt', upper, (s) => `upperArm${s}` as HumanoidBone);
    pair('forearm', 'shirt', lower, (s) => `lowerArm${s}` as HumanoidBone);
  }
  pair('hand', 'skin', hand(Wr, h, far), (s) => `hand${s}` as HumanoidBone);

  // ---------------------------------------------------------------- legs
  const T = rest.thighL;
  const K = rest.shinL;
  const A = rest.footL;
  const legRing = (y: number, r: number, a: THREE.Vector3, b: THREE.Vector3, dz = 0, ry = r): Ring => {
    const c = along(a, b, y);
    return { y, rx: r, rz: ry, x: c.x, z: c.z + dz };
  };
  const thigh = loft(
    [
      legRing(K.y, 0.055 * lw, T, K),
      legRing(K.y + 0.15 * h, 0.066 * lw, T, K, 0.004),
      legRing(T.y - 0.05, 0.078 * lw, T, K, 0.006),
      { y: T.y + 0.07 * h, rx: 0.08 * lw, rz: 0.088 * lw, x: T.x - 0.008, z: -0.004 },
    ],
    q.limb,
    { bottom: dome(0.055 * lw), top: 'none' },
  );
  pair('thigh', 'pants', thigh, (s) => `thigh${s}` as HumanoidBone);
  const shin = loft(
    [
      legRing(A.y + 0.005, 0.037 * lw, K, A),
      legRing(A.y + 0.13 * h, 0.044 * lw, K, A),
      legRing(K.y - 0.12 * h, 0.056 * lw, K, A, -0.012, 0.058 * lw),
      legRing(K.y, 0.054 * lw, K, A),
    ],
    q.limb,
    { bottom: 'flat', top: dome(0.054 * lw) },
  );
  pair('shin', 'pants', shin, (s) => `shin${s}` as HumanoidBone);
  pair('shoe', 'shoes', shoe(A, h, far), (s) => `foot${s}` as HumanoidBone);

  // ---------------------------------------------------------------- clothing & accessories
  // Torso surface (pelvis, waist, ribcage) at a height: front, back and side extents, for clothing and bags.
  const torso = [...pelvisRings, ...absRings, ...chestRings].sort((a, b) => a.y - b.y);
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
  const torsoBack = (y: number) => -surface(y, (r) => r.rz - (r.z ?? 0));
  const torsoSide = (y: number) => surface(y, (r) => r.rx);
  const backZ = torsoBack(1.3 * h);
  const shoulderTop = 1.49 * h;
  const pack = () => backpack(h, W, backZ, far, chestFront, torsoBack, shoulderTop);
  if (spec.backpack) add('backpack', 'chest', 'pants', pack(), own(variantTag(V.BACK, 0)));
  if (spec.coat) {
    add('coat', 'hips', 'shirt', loft(
      [
        { y: 0.4 * h, rx: 0.215 * W, rz: 0.16 * D, z: -0.006 },
        { y: 0.75 * h, rx: 0.18 * Hw, rz: 0.125 * D },
        { y: 0.9 * h, rx: 0.17 * Hw, rz: 0.114 * D },
        { y: hipY + 0.09 * h, rx: 0.163 * Math.max(W, Hw), rz: 0.11 * D },
      ],
      far ? 6 : 12,
      { bottom: 'none', top: 'none' },
    ));
  }
  if (spec.longCoat) {
    add('coat', 'hips', 'shirt', loft(
      [
        { y: hipY - 0.14 * h, rx: 0.18 * Hw, rz: 0.13 * D },
        { y: hipY + 0.1 * h, rx: 0.165 * W, rz: 0.108 * D },
      ],
      far ? 6 : 12,
      { bottom: 'none', top: 'none' },
    ));
    const skirt = loft(
      [
        { y: 0.13 * h, rx: 0.15 * W, rz: 0.19 * D, x: T.x * 0.8 + 0.02 },
        { y: 0.5 * h, rx: 0.13 * W, rz: 0.155 * D, x: T.x * 0.8 + 0.015 },
        { y: T.y - 0.02, rx: 0.12 * W, rz: 0.13 * D, x: T.x * 0.8 },
      ],
      far ? 5 : 8,
      { bottom: 'none', top: 'none' },
    );
    pair('skirt', 'shirt', skirt, (s) => `thigh${s}` as HumanoidBone);
    add('collar', 'chest', 'badge', loft(
      [
        { y: 1.43 * h, rx: 0.105, rz: 0.088, z: -0.014 },
        { y: 1.53 * h, rx: 0.098, rz: 0.08, z: -0.02 },
      ],
      far ? 6 : 10,
      { bottom: 'none', top: 'none' },
    ));
  }
  if (spec.overalls) {
    add('bib', 'chest', 'pants', box(new THREE.Vector3(0, 1.27 * h, chestFront(1.27 * h) + 0.004), 0.25 * W, 0.17 * h, 0.014));
    for (const s of [1, -1]) {
      add(s > 0 ? 'strapL' : 'strapR', 'chest', 'pants', box(new THREE.Vector3(s * 0.085 * W, 1.4 * h, chestFront(1.4 * h) - 0.004), 0.035, 0.14 * h, 0.012));
    }
    add('bibpants', 'spine', 'pants', loft(absRings.map((r) => ({ ...r, rx: r.rx + 0.003, rz: r.rz + 0.003, y: Math.min(r.y, 1.2 * h) })).filter((r, i, a) => i === 0 || r.y > a[i - 1].y), q.torso, { bottom: 'none', top: 'none' }));
  }
  if (spec.toolbelt) {
    add('toolbelt', 'hips', 'shoes', belt(hipY + 0.05 * h, 0.163 * Hw, 0.106 * D, 0.05, far));
    for (const s of [1, -1]) {
      add(s > 0 ? 'pouchL' : 'pouchR', 'hips', 'shoes', box(new THREE.Vector3(s * (0.163 * Hw + 0.025), hipY - 0.02, 0.01), 0.055, 0.13, 0.11));
    }
  }
  if (spec.hood) {
    add('hood', 'chest', 'shirt', ellipsoid(new THREE.Vector3(0, 1.46 * h, backZ - 0.015), 0.12 * W, 0.065, 0.07, far ? 6 : 10, far ? 2 : 3));
  }
  if (spec.police) {
    add('belt', 'hips', 'shoes', belt(hipY + 0.07 * h, 0.161 * Hw, 0.105 * D, 0.05, far));
    add('holster', 'hips', 'shoes', box(new THREE.Vector3(-(0.161 * Hw + 0.022), hipY - 0.03, 0.005), 0.045, 0.15, 0.085));
    add('badge', 'chest', 'badge', box(new THREE.Vector3(0.085 * W, 1.355 * h, chestFront(1.355 * h) + 0.002), 0.045, 0.055, 0.012));
  }

  // ---------------------------------------------------------------- crowd variants
  if (spec.variants) {
    const vs = far ? 5 : 10;
    const vk = far ? 1 : 3;
    add('crop', 'head', 'hair', shell(hc, ax + 0.009, ay + 0.009, az + 0.01, 0.5, -0.26, vs, vk), variantTag(V.HAIR, 1, 3, 5));
    add('afro', 'head', 'hair', ellipsoid(new THREE.Vector3(0, hc.y + 0.04, hc.z - 0.014), ax + 0.05, ay * 0.82 + 0.042, az + 0.048, far ? 5 : 8, far ? 2 : 4, undefined, true), variantTag(V.HAIR, 2));
    add('bun', 'head', 'hair', ellipsoid(new THREE.Vector3(0, hc.y + ay * 0.78, hc.z - az * 0.55), 0.042, 0.036, 0.042, far ? 5 : 8, far ? 2 : 3), variantTag(V.HAIR, 3));
    add('longback', 'head', 'hair', hairFall(hc, ax, az, far), variantTag(V.HAIR, 5));
    const crown = (e: number, front: number, back: number) => shell(hc, ax + e, ay + e, az + e, front, back, vs, vk);
    add('crown', 'head', 'accent', crown(0.024, 0.28, -0.12), variantTag(V.HAT, 1, 2));
    add('cappeak', 'head', 'accent', peak(hc, ax, az, 0.032, far), variantTag(V.HAT, 2));
    add('brim', 'head', 'accent', loft([{ y: hc.y + 0.05, rx: 0.2, rz: 0.21, z: hc.z }, { y: hc.y + 0.062, rx: 0.19, rz: 0.2, z: hc.z }], far ? 7 : 14, { flat: true }), variantTag(V.HAT, 3));
    add('sunhat', 'head', 'accent', loft([{ y: hc.y + 0.05, rx: ax + 0.02, rz: az + 0.02, z: hc.z }, { y: hc.y + 0.15, rx: ax + 0.012, rz: az + 0.012, z: hc.z }], far ? 6 : 10, { bottom: 'none', top: 'flat' }), variantTag(V.HAT, 3));
    add('visorband', 'head', 'accent', loft([{ y: hc.y + 0.03, rx: ax + 0.013, rz: az + 0.013, z: hc.z }, { y: hc.y + 0.06, rx: ax + 0.014, rz: az + 0.014, z: hc.z }], far ? 6 : 12, { bottom: 'none', top: 'none' }), variantTag(V.HAT, 4));
    add('visorpeak', 'head', 'accent', peak(hc, ax, az, 0.035, far), variantTag(V.HAT, 4));
    add('bucketbrim', 'head', 'accent', loft([{ y: hc.y + 0.015, rx: 0.155, rz: 0.165, z: hc.z }, { y: hc.y + 0.06, rx: ax + 0.03, rz: az + 0.03, z: hc.z }], far ? 7 : 12, { bottom: 'flat', top: 'none' }), variantTag(V.HAT, 5));
    add('bucket', 'head', 'accent', loft([{ y: hc.y + 0.05, rx: ax + 0.028, rz: az + 0.028, z: hc.z }, { y: hc.y + 0.135, rx: ax + 0.018, rz: az + 0.018, z: hc.z }], far ? 6 : 10, { bottom: 'none', top: 'flat' }), variantTag(V.HAT, 5));
    add('bandana', 'head', 'accent', crown(0.017, 0.42, -0.22), variantTag(V.HAT, 6));
    add('bandanaknot', 'head', 'accent', ellipsoid(new THREE.Vector3(0, hc.y + 0.01, hc.z - az - 0.02), 0.03, 0.026, 0.024, far ? 4 : 6, far ? 1 : 2), variantTag(V.HAT, 6));
    const ey = hc.y + 0.008;
    add('shades', 'head', 'lens', box(new THREE.Vector3(0, ey, faceZ(0.02, ey) + 0.006), 0.13, 0.032, 0.016), variantTag(V.FACE, 1));
    add('pack', 'chest', 'accent', pack(), variantTag(V.BACK, 1));
    const bagX = Math.max(torsoSide(0.95 * h), torsoSide(1.05 * h)) + 0.036;
    add('bag', 'spine', 'accent', box(new THREE.Vector3(bagX, 0.95 * h, 0.01), 0.065, 0.2, 0.25), variantTag(V.BACK, 2));
    const strapPath = [
      new THREE.Vector3(bagX - 0.01, 1.04 * h, 0.03),
      new THREE.Vector3(0.05, 1.24 * h, chestFront(1.24 * h) + 0.01),
      new THREE.Vector3(-0.11 * W, shoulderTop - 0.02, chestFront(1.4 * h) * 0.5),
      new THREE.Vector3(-0.11 * W, shoulderTop - 0.02, torsoBack(1.4 * h) * 0.5),
      new THREE.Vector3(0.05, 1.24 * h, torsoBack(1.24 * h) - 0.01),
      new THREE.Vector3(bagX - 0.01, 1.04 * h, -0.03),
    ].filter((_, i) => !far || i % 2 === 0 || i === 5);
    add('strap', 'chest', 'accent', tube(strapPath, 0.011, far ? 3 : 4), variantTag(V.BACK, 2));
  }
  return parts;
}

/** Nose: a small wedge off the face (tip forward and down). */
function nose(base: THREE.Vector3, far: boolean): THREE.BufferGeometry {
  const tip = new THREE.Vector3(base.x, base.y - 0.012, base.z + (far ? 0.024 : 0.028));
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

/** Hand (left, at wrist `w`): a palm curling into the fingers (palm toward -X), a thumb forward. */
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
      { y: w.y - L * 0.86, rx: 0.016, rz: 0.035, x: w.x - 0.02, z: w.z + 0.004 },
      { y: w.y - L * 0.6, rx: 0.02, rz: 0.042, x: w.x - 0.006, z: w.z + 0.003 },
      { y: w.y - L * 0.35, rx: 0.021, rz: 0.04, x: w.x, z: w.z + 0.002 },
      { y: w.y - 0.005, rx: 0.019, rz: 0.029, x: w.x, z: w.z },
    ],
    6,
    { bottom: { dome: 0.018, rings: 1 }, top: 'flat' },
  );
  const thumbBase = new THREE.Vector3(w.x - 0.008, w.y - 0.035, w.z + 0.027);
  const thumb = tube(
    [thumbBase, thumbBase.clone().add(new THREE.Vector3(-0.008, -0.03, 0.014)), thumbBase.clone().add(new THREE.Vector3(-0.018, -0.058, 0.012))],
    [0.013, 0.012, 0.009],
    4,
  );
  return mergeTwo(palm, thumb);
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
        [-0.055, 0.043, 0.046, 0.05],
        [0.02, 0.049, 0.05, 0.052],
        [0.09, 0.052, 0.036, 0.037],
        [0.155, 0.047, 0.027, 0.029],
      ];
  const k = 0.7 + 0.3 * h;
  const rings: Ring[] = prof.map(([z, hw, hh, cy]) => ({ y: z * k, rx: hw, rz: hh, z: -cy }));
  const g = loft(rings, far ? 5 : 8, { bottom: { dome: 0.012, rings: 0 }, top: { dome: 0.028, rings: far ? 0 : 1 } });
  // Loft axis +Y → +Z (heel to toe), ring z → -y (height).
  g.applyMatrix4(new THREE.Matrix4().makeRotationX(Math.PI / 2));
  g.translate(a.x, 0, a.z + 0.012);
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
  const pack = box(new THREE.Vector3(0, 1.28 * h, backZ - 0.085), 0.3 * W, 0.4 * h, 0.16);
  if (far) return pack;
  const pocket = box(new THREE.Vector3(0, 1.2 * h, backZ - 0.17), 0.2 * W, 0.15 * h, 0.03);
  const straps = [1, -1].map((s) =>
    tube(
      [
        new THREE.Vector3(s * 0.09 * W, 1.12 * h, back(1.12 * h) - 0.004),
        new THREE.Vector3(s * 0.1 * W, 1.24 * h, front(1.24 * h) + 0.01),
        new THREE.Vector3(s * 0.1 * W, 1.42 * h, front(1.42 * h) + 0.006),
        new THREE.Vector3(s * 0.1 * W, top - 0.01, (front(1.42 * h) + back(1.42 * h)) * 0.5),
        new THREE.Vector3(s * 0.09 * W, 1.42 * h, back(1.42 * h) - 0.006),
      ],
      0.012,
      3,
    ),
  );
  return [pocket, ...straps].reduce((a, b) => mergeTwo(a, b), pack);
}

/** Ring belt round the waist. */
function belt(y: number, rx: number, rz: number, height: number, far: boolean): THREE.BufferGeometry {
  return loft(
    [
      { y: y - height / 2, rx: rx + 0.006, rz: rz + 0.006 },
      { y: y + height / 2, rx: rx + 0.006, rz: rz + 0.006 },
    ],
    far ? 6 : 12,
    { bottom: 'none', top: 'none' },
  );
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
    far ? 5 : 8,
    { bottom: { dome: 0.02, rings: 0 }, top: 'flat' },
  );
}

function mergeTwo(a: THREE.BufferGeometry, b: THREE.BufferGeometry): THREE.BufferGeometry {
  const pa = a.getAttribute('position');
  const na = a.getAttribute('normal');
  const pb = b.getAttribute('position');
  const nb = b.getAttribute('normal');
  const pos = new Float32Array((pa.count + pb.count) * 3);
  const nor = new Float32Array((pa.count + pb.count) * 3);
  pos.set(pa.array as Float32Array, 0);
  pos.set(pb.array as Float32Array, pa.count * 3);
  nor.set(na.array as Float32Array, 0);
  nor.set(nb.array as Float32Array, pa.count * 3);
  const ia = a.index ? Array.from(a.index.array) : Array.from({ length: pa.count }, (_, i) => i);
  const ib = b.index ? Array.from(b.index.array) : Array.from({ length: pb.count }, (_, i) => i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex([...ia, ...ib.map((i) => i + pa.count)]);
  return g;
}
