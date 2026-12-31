/** What Curbside's five boats look like: one geometry each, painted corner by corner, all with one material. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BOAT_SPECS, type BoatKind } from './boats';

export interface BoatModel {
  geometry: THREE.BufferGeometry;
  /** Where whoever steers sits, and the lamp that shows at night, in the boat's axes. */
  helm: THREE.Vector3;
  lamp: THREE.Vector3;
  /** Where one comes over the side (m ahead of the middle; clear deck on both sides), and the way in from there. */
  gate: number;
  /** What one climbs over there: out from the keel to the middle of the rail and to the outermost, the floor inside, the rail's top over it. */
  side: { rail: number; outer: number; floor: number; top: number; radius: number };
  /** First person, in the boat's axes. */
  eye: THREE.Vector3;
  inside: readonly { x: number; z: number }[];
}

const paint = (g: THREE.BufferGeometry, color: number): THREE.BufferGeometry => {
  const flat = g.index ? g.toNonIndexed() : g, n = flat.getAttribute('position').count, c = new THREE.Color(color), rgb = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(rgb, i * 3);
  for (const k of Object.keys(flat.attributes)) if (k !== 'position' && k !== 'normal') flat.deleteAttribute(k);
  flat.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  return flat;
};
const box = (color: number, w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0): THREE.BufferGeometry => paint(new THREE.BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z), color);
const rod = (color: number, r: number, h: number, x: number, y: number, z: number, sides = 6): THREE.BufferGeometry => paint(new THREE.CylinderGeometry(r, r, h, sides).translate(x, y, z), color);

/** Freeboard at the stern, how much more at the stem, and where the bow begins (0 stern … 1). */
interface Lines { free: number; sheer: number; fine: number }
const LINES: Readonly<Record<BoatKind, Lines>> = {
  rescue: { free: 0.85, sheer: 0.4, fine: 0.45 }, speedboat: { free: 0.62, sheer: 0.32, fine: 0.35 }, jetski: { free: 0.36, sheer: 0.2, fine: 0.4 },
  fishing: { free: 1.05, sheer: 0.9, fine: 0.55 }, police: { free: 0.78, sheer: 0.34, fine: 0.45 }, sail: { free: 0.8, sheer: 0.3, fine: 0.3 },
};
function section(kind: BoatKind, t: number): { z: number; w: number; keel: number; rail: number } {
  const { length, beam, draft } = BOAT_SPECS[kind].hull, l = LINES[kind], bow = Math.max(0, (t - l.fine) / (1 - l.fine));
  return { z: (t - 0.5) * length, w: (beam / 2) * (1 - bow ** 2.4) * (0.92 + 0.08 * Math.min(1, t * 4)), keel: -draft + (draft + l.free * 0.55) * bow ** 3, rail: l.free + l.sheer * t ** 2 };
}
/** The deck `z` m ahead of the middle: its height, and how far it goes to either side. */
export function deckAt(kind: BoatKind, z: number): { y: number; half: number } {
  const s = section(kind, Math.min(1, Math.max(0, z / BOAT_SPECS[kind].hull.length + 0.5)));
  return { y: s.rail - 0.04, half: s.w };
}

interface Colors { bottom: number; side: number; stripe: number; deck: number }
/** A planing hull: keel, chine and rail from stern to stem, a stripe under the rail and a deck on top. */
function hull(kind: BoatKind, l: Colors): THREE.BufferGeometry[] {
  const { free } = LINES[kind], n = 9, out: THREE.BufferGeometry[] = [], at = (t: number): ReturnType<typeof section> => section(kind, t);
  const rings = Array.from({ length: n + 1 }, (_, i) => at(i / n));
  const strip = (a: (r: ReturnType<typeof at>) => [number, number], b: (r: ReturnType<typeof at>) => [number, number], color: number, both = true): void => {
    const pos: number[] = [];
    for (let i = 0; i < n; i++) for (const s of both ? [1, -1] : [1]) {
      const [p, q] = [rings[i], rings[i + 1]], v = [a(p), a(q), b(q), b(p)].map(([x, y], k) => [x * s, y, k === 0 || k === 3 ? p.z : q.z]);
      for (const k of s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) pos.push(...v[k]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    out.push(paint(g, color));
  };
  type R = ReturnType<typeof at>;
  const chine = (r: R): [number, number] => [r.w * 0.86, r.keel + (r.rail - r.keel) * 0.32], band = (r: R): [number, number] => [r.w * 0.97, r.rail - free * 0.3];
  strip(chine, (r) => [0, r.keel], l.bottom);
  strip(band, chine, l.side);
  strip((r) => [r.w, r.rail], band, l.stripe);
  strip((r) => [0, r.rail - 0.04], (r) => [r.w, r.rail - 0.04], l.deck);
  const s = rings[0], h = s.rail - s.keel;
  out.push(box(l.side, s.w * 1.9, h * 0.72, 0.06, 0, s.rail - h * 0.36, s.z));
  return out;
}

/** Two rungs on either side, for whoever comes out of the water or off a pier. */
const steps = (kind: BoatKind, z: number): THREE.BufferGeometry[] => [1, -1].flatMap((s) => [0.33, 0.66].map((k) => box(STEEL, 0.12, 0.05, 0.42, s * (deckAt(kind, z).half * (0.9 + 0.08 * k) + 0.05), deckAt(kind, z).y * k, z)));

/** A wheelhouse open aft: walls to the elbow, posts, a pane in front, a roof, and a seat at the helm. */
function cabin(kind: BoatKind, c: { wall: number; roof: number; w: number; from: number; to: number; sill: number; top: number; helm: THREE.Vector3 }): THREE.BufferGeometry[] {
  const { w, from, to, sill, top, helm } = c, d = to - from, mid = (from + to) / 2, floor = deckAt(kind, from).y - 0.02, tall = sill - floor, x = w / 2 - 0.04, seat = deckAt(kind, helm.z).y;
  return [
    ...[1, -1].flatMap((s) => [
      box(c.wall, 0.08, tall, d, s * x, floor + tall / 2, mid), box(c.wall, 0.08, top - sill, 0.1, s * x, (top + sill) / 2, from + 0.05), box(c.wall, 0.08, top - sill, 0.1, s * x, (top + sill) / 2, to - 0.05),
    ]),
    box(c.wall, w, tall, 0.08, 0, floor + tall / 2, to - 0.04), box(GLASS, w - 0.16, (top - sill) * 0.45, 0.04, 0, sill + (top - sill) * 0.22, to - 0.05), box(c.roof, w + 0.16, 0.1, d + 0.3, 0, top + 0.05, mid),
    box(DARK, w - 0.16, 0.3, 0.35, 0, sill - 0.05, to - 0.26), box(DARK, 0.5, helm.y - 0.1 - seat, 0.45, helm.x, (helm.y - 0.1 + seat) / 2, helm.z - 0.04), box(DARK, 0.5, 0.5, 0.08, helm.x, helm.y + 0.18, helm.z - 0.28),
  ];
}

const WHITE = 0xe9edf0, DARK = 0x20262d, GLASS = 0x182a36, STEEL = 0x9aa5ad, ORANGE = 0xe0561c, WOOD = 0x8a6238, CANVAS = 0xf3ead6;

/** A sail between tack, clew and head, bellied out to one side. */
function cloth(color: number, tack: Corner, clew: Corner, head: Corner, belly: number): THREE.BufferGeometry {
  const n = 6, at = (u: number, v: number): Corner => {
    // u along the foot, v up the luff.
    const w = u * (1 - v), out = belly * Math.sin(Math.PI * Math.min(1, u)) * Math.sin(Math.PI * Math.min(1, 0.15 + v * 0.85));
    return [0, 1, 2].map((k) => tack[k] + (clew[k] - tack[k]) * w + (head[k] - tack[k]) * v + (k ? 0 : out)) as unknown as Corner;
  }, pos: number[] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const [a, b, c, d] = [at(i / n, j / n), at((i + 1) / n, j / n), at((i + 1) / n, (j + 1) / n), at(i / n, (j + 1) / n)];
    pos.push(...a, ...b, ...c);
    if (j < n - 1) pos.push(...a, ...c, ...d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return paint(g, color);
}
type Corner = readonly [number, number, number];

const BUILD: Readonly<Record<BoatKind, () => Omit<BoatModel, 'geometry' | 'side' | 'eye'> & Partial<Pick<BoatModel, 'side' | 'eye'>> & { parts: THREE.BufferGeometry[] }>> = {
  rescue: () => ({
    helm: new THREE.Vector3(0, 1.35, 0.35), lamp: new THREE.Vector3(0, 4.08, -2.5), gate: -0.84, inside: [{ x: 0, z: -0.8 }],
    // Rescue Seven's (`external/storm-rescue/src/deck.ts`), who stands in for this one near by: over the tube, into the wheelhouse.
    side: { rail: 1.42, outer: 1.7, floor: 0.45, top: 0.37, radius: 0.28 }, eye: new THREE.Vector3(0, 2.05, 2.3),
    parts: [
      ...hull('rescue', { bottom: 0x16243f, side: ORANGE, stripe: 0x24364f, deck: 0x4a545c }),
      ...cabin('rescue', { wall: ORANGE, roof: WHITE, w: 2.1, from: -0.95, to: 1.75, sill: 1.58, top: 2.4, helm: new THREE.Vector3(0, 1.35, 0.35) }),
      box(STEEL, 0.08, 1, 0.08, 0.85, 2.6, -0.8), box(STEEL, 0.08, 1, 0.08, -0.85, 2.6, -0.8), box(STEEL, 1.8, 0.08, 0.1, 0, 3.08, -0.8), box(WHITE, 1.1, 0.12, 0.16, 0, 3.2, -0.8), box(0x2a6fe0, 0.2, 0.18, 0.2, 0, 2.58, 0.9),
      box(DARK, 0.5, 0.95, 0.6, 0.6, 0.75, -4.75), box(DARK, 0.5, 0.95, 0.6, -0.6, 0.75, -4.75), ...[1, -1].map((s) => box(WHITE, 0.4, 0.35, 1.7, s * 1.1, 1.02, -2.95)),
    ],
  }),
  speedboat: () => ({
    helm: new THREE.Vector3(0.45, 0.98, -0.42), lamp: new THREE.Vector3(0, 1.4, 0.5), gate: -1.25, inside: [{ x: 0, z: -1.2 }, { x: 0, z: -0.85 }],
    parts: [
      ...hull('speedboat', { bottom: WHITE, side: 0xb3182c, stripe: WHITE, deck: 0xd9c9a8 }),
      box(DARK, 1.7, 0.1, 2.5, 0, 0.62, -1), box(GLASS, 1.75, 0.42, 0.06, 0, 1, 0.42, -0.65), ...[0.45, -0.45].flatMap((x) => [box(WHITE, 0.6, 0.22, 0.55, x, 0.74, -0.5), box(WHITE, 0.6, 0.5, 0.14, x, 0.98, -0.82)]),
      box(WHITE, 1.7, 0.4, 0.6, 0, 0.8, -1.9), box(DARK, 0.4, 0.85, 0.5, 0, 0.55, -3.75), box(0xb3182c, 0.44, 0.3, 0.54, 0, 1.05, -3.75),
    ],
  }),
  jetski: () => ({
    helm: new THREE.Vector3(0, 0.8, -0.45), lamp: new THREE.Vector3(0, 0.9, 1), gate: -0.45, inside: [],
    parts: [
      ...hull('jetski', { bottom: DARK, side: 0xf2c21a, stripe: DARK, deck: 0xf2c21a }),
      box(DARK, 0.42, 0.3, 1.4, 0, 0.55, -0.55), box(0xf2c21a, 0.6, 0.38, 0.9, 0, 0.6, 0.5, 0.35), box(GLASS, 0.5, 0.2, 0.05, 0, 0.9, 0.35, -0.5), box(DARK, 0.85, 0.05, 0.05, 0, 0.88, 0.12), box(STEEL, 0.05, 0.3, 0.05, 0, 0.74, 0.16),
    ],
  }),
  fishing: () => ({
    helm: new THREE.Vector3(0, 1.75, 1.45), lamp: new THREE.Vector3(0, 5, 0.4), gate: 0.05, inside: [{ x: -0.35, z: 0.2 }],
    parts: [
      ...hull('fishing', { bottom: 0x7b2418, side: 0x2c5b73, stripe: WHITE, deck: WOOD }),
      ...cabin('fishing', { wall: WHITE, roof: 0x2c5b73, w: 2.3, from: 0.5, to: 2.7, sill: 2.05, top: 2.85, helm: new THREE.Vector3(0, 1.75, 1.45) }), rod(WOOD, 0.09, 4, 0.8, 3.1, 0.3), box(WOOD, 0.09, 0.09, 3.2, 0.8, 3.4, -1.3, 0.32),
      box(DARK, 1.5, 0.35, 1.6, 0, 1.2, -1.2), box(STEEL, 0.9, 0.6, 0.6, 0, 1.35, -3.6), ...[1, -1].flatMap((s) => [rod(ORANGE, 0.22, 0.4, s * 1.5, 1.3, -4.4, 8), paint(new THREE.CylinderGeometry(0.015, 0.035, 3.4, 5).translate(0, 1.7, 0).rotateX(-0.95).rotateY(s * 0.35).translate(s * 1.2, 1.2, -5.5), DARK)]),
    ],
  }),
  police: () => ({
    helm: new THREE.Vector3(0, 1.25, 0.2), lamp: new THREE.Vector3(0, 3.1, -0.6), gate: -1.5, inside: [{ x: 0, z: -1.3 }],
    parts: [
      ...hull('police', { bottom: DARK, side: WHITE, stripe: 0x1d3f8c, deck: 0x515a63 }),
      ...cabin('police', { wall: WHITE, roof: 0x1d3f8c, w: 1.8, from: -0.9, to: 1.3, sill: 1.48, top: 2.28, helm: new THREE.Vector3(0, 1.25, 0.2) }), box(0xd02020, 0.45, 0.16, 0.22, 0.3, 2.46, 0.3), box(0x2a6fe0, 0.45, 0.16, 0.22, -0.3, 2.46, 0.3), rod(STEEL, 0.04, 0.8, 0, 2.7, -0.6),
      ...[0.5, -0.5].map((x) => box(DARK, 0.45, 0.9, 0.55, x, 0.7, -4.3)),
    ],
  }),
  sail: () => ({
    helm: new THREE.Vector3(0, 1.3, -2.9), lamp: new THREE.Vector3(0, 10.4, 0.7), gate: -1.7, inside: [{ x: 0, z: -2.1 }],
    parts: [
      ...hull('sail', { bottom: 0x7b2418, side: WHITE, stripe: 0x1f4f7a, deck: WOOD }),
      box(WHITE, 1.5, 0.45, 2.6, 0, 1.02, 0.9), box(GLASS, 1.54, 0.16, 1.9, 0, 1.08, 0.9), box(DARK, 1.5, 0.35, 0.5, 0, 0.98, -2.95), box(WOOD, 0.05, 0.6, 0.05, 0, 1.2, -2.35), box(WOOD, 0.6, 0.05, 0.05, 0, 1.5, -2.35),
      rod(STEEL, 0.07, 9.6, 0, 5.5, 0.7), paint(new THREE.CylinderGeometry(0.05, 0.05, 4.2, 6).rotateX(Math.PI / 2 - 0.02).rotateY(0.2).translate(-0.42, 2.75, -1.35), STEEL),
      cloth(CANVAS, [-0.02, 2.85, 0.62], [-0.82, 2.85, -3.35], [0, 10, 0.68], -0.4), cloth(CANVAS, [0, 1.25, 4], [-0.7, 1.75, 0.5], [0, 9.2, 0.75], -0.35),
    ],
  }),
};

/** How rough each corner is and how much it glows at night; what the shared material reads. */
function withFinish(g: THREE.BufferGeometry, rough = 0.46): THREE.BufferGeometry {
  if (!g.getAttribute('finish')) g.setAttribute('finish', new THREE.BufferAttribute(Float32Array.from({ length: g.getAttribute('position').count * 2 }, (_, i) => (i % 2 ? 0 : rough)), 2));
  return g;
}

/** Rescue Seven herself, from Storm Rescue's `boat.glb` (hull, radar and searchlight): one geometry in the shared material's terms. */
export function rescueSeven(root: THREE.Object3D): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const [name, at] of [['boat', [0, 0, 0]], ['boat_radar', [0, 3.06, -2.31]], ['boat_light', [0, 2.72, 0.95]]] as const) {
    root.getObjectByName(name)?.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry, glow = (mesh.material as THREE.Material).name === 'glow' ? 1 : 0, n = src.getAttribute('position').count, g = new THREE.BufferGeometry();
      for (const key of ['position', 'normal', 'color']) {
        const from = src.getAttribute(key), to = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) to[i * 3 + c] = from.getComponent(i, c);
        g.setAttribute(key, new THREE.BufferAttribute(to, 3));
      }
      const paint = src.getAttribute('color');
      g.setAttribute('finish', new THREE.BufferAttribute(Float32Array.from({ length: n * 2 }, (_, i) => (i % 2 ? glow : glow ? 0.5 : paint.getComponent(i >> 1, 3))), 2));
      parts.push(g.translate(at[0], at[1], at[2]));
    });
  }
  const g = mergeGeometries(parts)!;
  g.name = 'rescue-seven';
  g.computeBoundingSphere();
  return g;
}

const made = new Map<BoatKind, BoatModel>();
/** Every kind's ({@link boatModel}), one a step; made once for all the maps. */
export function* boatModelSteps(): Generator<string, void> {
  for (const kind of Object.keys(BUILD) as BoatKind[]) if (!made.has(kind)) { boatModel(kind); yield kind; }
}
export function boatModel(kind: BoatKind): BoatModel {
  let m = made.get(kind);
  if (!m) {
    const { parts, ...rest } = BUILD[kind]();
    if (kind !== 'jetski') parts.push(...steps(kind, rest.gate));
    const geometry = withFinish(mergeGeometries(parts)!), deck = deckAt(kind, rest.gate);
    const side = { rail: deck.half, outer: deck.half, floor: deck.y, top: 0, radius: 0.05 }, eye = rest.helm.clone().add(new THREE.Vector3(0, 0.72, 0.16));
    geometry.name = `boat-${kind}`;
    geometry.userData.keepCpuData = true;
    geometry.computeBoundingSphere();
    made.set(kind, (m = { geometry, side, eye, ...rest }));
  }
  return m;
}
