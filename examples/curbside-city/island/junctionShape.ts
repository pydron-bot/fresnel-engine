/**
 * The City's junctions (a road graph with `cityStreets`, a map with city
 * lots): square boxes with round kerb corners, as the grid City drew them,
 * in place of the island's disc. Per node, each arm (an edge meeting it)
 * and its corners with the arms either side: where their kerb lines meet,
 * the kerb's quarter round between them and the pavement's outer corner.
 * The paving draws from it (render/island/islandPaving.ts) and the
 * crossings sit just off the box (crosswalks.ts). Pure.
 */
import type { Pose, RoadGraph } from './roadGraph';

/** The kerb's round at a junction corner, m (the grid City's). */
export const KERB_ROUND = 2.6;
/** Arms within this of straight across each other have no corner between them (a T's flat side), rad. */
const FLAT = 0.17;

/** Where two arms' kerbs meet: on the right of one arm (its outward way) and the left of the next. */
export interface Corner {
  /** The kerb lines' meeting point. */
  cx: number;
  cz: number;
  /** How far out along each arm it is from the node (this arm's, then the other's), m. */
  along: number;
  alongOther: number;
  /** Where the round starts along each kerb, out from `c`, m. */
  tangent: number;
  /** The round's middle and radius. */
  ox: number;
  oz: number;
  r: number;
  /** The two arms' outward ways (this one's, then the other's). */
  dx: number;
  dz: number;
  ex: number;
  ez: number;
  /** The angle between them, and its sin. */
  phi: number;
  sin: number;
}

export interface Arm {
  edge: number;
  /** The edge starts here (a = node). */
  atA: boolean;
  /** Unit way out of the junction along the arm. */
  dx: number;
  dz: number;
  /** Half the road's width, m. */
  hw: number;
  /** Corners with the next arm anticlockwise (its right, out along it) and the one before (its left); null on a flat or open side. */
  right: Corner | null;
  left: Corner | null;
  /** Where the box ends along this arm, m from the node: the farther of its corners. */
  reach: number;
}

const shapes = new WeakMap<RoadGraph, (Arm[] | null)[]>();
const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };

/** The arms of every junction (null for dead ends and for graphs without city streets). */
export function junctionArms(g: RoadGraph): (Arm[] | null)[] {
  let out = shapes.get(g);
  if (!out) {
    out = g.nodes.map((_, n) => (g.cityStreets ? armsAt(g, n) : null));
    shapes.set(g, out);
  }
  return out;
}

/** Arm `e` of junction `n`, or null. */
export function armOf(g: RoadGraph, e: number, n: number): Arm | null {
  const arms = junctionArms(g)[n];
  if (!arms) return null;
  for (const a of arms) if (a.edge === e && (a.atA ? g.edges[e].a === n : g.edges[e].b === n)) return a;
  return null;
}

function armsAt(g: RoadGraph, n: number): Arm[] | null {
  const N = g.nodes[n];
  if (N.edges.length < 2) return null;
  const arms: (Arm & { ang: number; px: number; pz: number })[] = [];
  for (const e of N.edges) {
    const E = g.edges[e];
    for (const atA of [true, false]) {
      if ((atA ? E.a : E.b) !== n) continue;
      const s = Math.min(E.length / 2, E.width / 2 + 4);
      g.centre(e, atA ? s : E.length - s, P);
      const dx = atA ? P.tx : -P.tx;
      const dz = atA ? P.tz : -P.tz;
      // The arm's line: through the sample, along its way (straight roads pass through the node).
      arms.push({ edge: e, atA, dx, dz, hw: E.width / 2, right: null, left: null, reach: 0, ang: Math.atan2(dz, dx), px: P.x - dx * s, pz: P.z - dz * s });
    }
  }
  arms.sort((a, b) => a.ang - b.ang);
  for (let i = 0; i < arms.length; i++) {
    const a = arms[i];
    const b = arms[(i + 1) % arms.length];
    let phi = b.ang - a.ang;
    if (phi <= 0) phi += Math.PI * 2;
    if (phi > Math.PI - FLAT || phi < 0.1) continue;
    // a's right kerb (a.p + R·hw + d·t) meets b's left kerb (b.p + L·hw + e·t').
    const rx = b.px + b.dz * b.hw - (a.px - a.dz * a.hw);
    const rz = b.pz - b.dx * b.hw - (a.pz + a.dx * a.hw);
    const det = -(a.dx * b.dz - a.dz * b.dx);
    const t = (-rx * b.dz + b.dx * rz) / det;
    const cx = a.px - a.dz * a.hw + a.dx * t;
    const cz = a.pz + a.dx * a.hw + a.dz * t;
    const along = (cx - N.x) * a.dx + (cz - N.z) * a.dz;
    const alongOther = (cx - N.x) * b.dx + (cz - N.z) * b.dz;
    if (along < 0 || alongOther < 0) continue;
    // The round, smaller where the arms are short.
    const room = Math.min(g.edges[a.edge].length, g.edges[b.edge].length) * 0.4 - Math.max(along, alongOther);
    const tan = Math.tan(phi / 2);
    const r = Math.max(0, Math.min(KERB_ROUND, room * tan));
    const tangent = r / tan;
    let bx = a.dx + b.dx, bz = a.dz + b.dz;
    const bl = Math.hypot(bx, bz) || 1;
    bx /= bl;
    bz /= bl;
    const k = r / Math.sin(phi / 2);
    const c: Corner = { cx, cz, along, alongOther, tangent, ox: cx + bx * k, oz: cz + bz * k, r, dx: a.dx, dz: a.dz, ex: b.dx, ez: b.dz, phi, sin: Math.sin(phi) };
    a.right = c;
    b.left = c;
  }
  for (const a of arms) {
    const r = a.right ? a.right.along : -1;
    const l = a.left ? a.left.alongOther : -1;
    a.reach = Math.max(r, l, 0);
  }
  return arms.map(({ ang: _a, px: _x, pz: _z, ...arm }) => arm);
}

/** How far along arm `a` its right / left kerb runs into the box (to the corner; the box's end on a flat side), m. */
export const kerbIn = (a: Arm, side: 'right' | 'left'): number => (side === 'right' ? (a.right?.along ?? a.reach) : (a.left?.alongOther ?? a.reach));

/** Where the pavement along arm `a`'s right / left kerb starts, m from the node: past the corner's round, or right through on a flat side. */
export function walkFrom(a: Arm, side: 'right' | 'left'): number {
  const c = side === 'right' ? a.right : a.left;
  if (!c) return 0;
  return (side === 'right' ? c.along : c.alongOther) + c.tangent;
}

/** A point on corner `c`'s round, `t` 0 at this arm's kerb to 1 at the other's. */
export function roundPoint(c: Corner, t: number, out: { x: number; z: number }): { x: number; z: number } {
  // From the middle, the round runs from −(this arm's left normal) to the other's, the short way.
  const ax = c.cx + c.dx * c.tangent - c.ox, az = c.cz + c.dz * c.tangent - c.oz;
  const bx = c.cx + c.ex * c.tangent - c.ox, bz = c.cz + c.ez * c.tangent - c.oz;
  const a0 = Math.atan2(az, ax);
  let d = Math.atan2(bz, bx) - a0;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  const a = a0 + d * t;
  out.x = c.ox + Math.cos(a) * c.r;
  out.z = c.oz + Math.sin(a) * c.r;
  return out;
}

/** The pavements' outer corner, `walk` m out from both kerbs. */
export function outerCorner(c: Corner, walk: number, out: { x: number; z: number }): { x: number; z: number } {
  const k = walk / Math.max(0.2, c.sin);
  out.x = c.cx + (c.dx + c.ex) * k;
  out.z = c.cz + (c.dz + c.ez) * k;
  return out;
}
