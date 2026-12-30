/**
 * Humanoid head shapes (`src/assets/humanoid/head.ts`): a modelled face (jaw, chin, lips, nose, cheekbones, eye
 * sockets, brow) as one smooth surface, and hair as a cap with a real hairline and locks. Model space.
 */
import * as THREE from 'three';

export interface HeadFrame {
  /** Skull centre and half-axes. */
  c: THREE.Vector3;
  ax: number;
  ay: number;
  az: number;
}

/** Columns round the head, as angles from the face's centre line (denser across the face). */
const COLUMNS = [0, 12, 24, 38, 58, 88, 122, 152, 180];

/**
 * One height of the head: `v` (of the half-height), half-width, front, back and centre depth (of the half-depth),
 * then what the face adds to the depth on the centre line and the next three columns out, and how dark the skin is there.
 */
type FaceRow = readonly [v: number, w: number, front: number, back: number, mid: number, add: readonly number[], tone?: readonly number[]];
const FACE: readonly FaceRow[] = [
  [-1.02, 0.3, 0.74, 0.1, 0.42, [], [0.72, 0.72, 0.72, 0.72, 0.72, 0.72, 0.72, 0.72, 0.72]],
  [-0.9, 0.47, 0.88, -0.12, 0.3, [0.07, 0.05, 0.01], [0.95, 0.95, 0.93, 0.88, 0.82, 0.75, 0.7, 0.7, 0.7]],
  [-0.72, 0.65, 0.87, -0.45, 0.12, [0, 0, 0]],
  [-0.6, 0.74, 0.89, -0.65, 0.04, [0.085, 0.055, 0.01], [0.66, 0.7, 1]],
  [-0.52, 0.79, 0.9, -0.76, 0, [0.03, 0.015, -0.01], [0.5, 0.52, 0.72]],
  [-0.45, 0.82, 0.91, -0.82, 0, [0.075, 0.05, 0.005], [0.66, 0.72, 1]],
  [-0.31, 0.88, 0.91, -0.92, 0, [0.1, 0.045, 0.015], [0.72, 0.76, 1]],
  [-0.2, 0.92, 0.91, -0.98, 0, [0.27, 0.11, 0.03, 0.02]],
  [0, 0.95, 0.9, -1.04, 0, [0.17, 0.04, 0.01, 0.03]],
  [0.14, 0.95, 0.88, -1.07, 0, [0.1, -0.02, -0.06, -0.02], [1, 0.84, 0.82, 0.92]],
  [0.31, 0.96, 0.93, -1.07, 0, [0.03, 0.045, 0.05, 0.02]],
  [0.55, 0.88, 0.84, -0.94, 0, []],
  [0.79, 0.63, 0.6, -0.68, -0.02, []],
  [0.94, 0.33, 0.3, -0.36, -0.03, []],
];

/** The skull without the face at a height `v` (of the half-height): half-width, front, back and centre depth, smooth between the rows. */
export function skullAt(v: number): { w: number; front: number; back: number; mid: number } {
  // Over the last row it closes like a ball.
  const last = FACE[FACE.length - 1][0];
  if (v > last) {
    const k = skullAt(last), r = Math.sqrt(Math.max(0, 1 - v * v) / (1 - last * last));
    return { w: k.w * r, front: k.mid + (k.front - k.mid) * r, back: k.mid + (k.back - k.mid) * r, mid: k.mid };
  }
  let i = 0;
  while (i < FACE.length - 2 && v > FACE[i + 1][0]) i++;
  const a = FACE[Math.max(0, i - 1)], b = FACE[i], c = FACE[i + 1], d = FACE[Math.min(FACE.length - 1, i + 2)];
  const h = c[0] - b[0], t = Math.min(1, Math.max(0, (v - b[0]) / h)), t2 = t * t, t3 = t2 * t;
  const at = (k: 1 | 2 | 3 | 4): number => {
    const m0 = b === a ? (c[k] - b[k]) / h : (c[k] - a[k]) / (c[0] - a[0]), m1 = d === c ? (c[k] - b[k]) / h : (d[k] - b[k]) / (d[0] - b[0]);
    return (2 * t3 - 3 * t2 + 1) * b[k] + (t3 - 2 * t2 + t) * h * m0 + (3 * t2 - 2 * t3) * c[k] + (t3 - t2) * h * m1;
  };
  return { w: at(1), front: at(2), back: at(3), mid: at(4) };
}

/** The head's surface with its `color` (vertex shade). */
export function faceSurface({ c, ax, ay, az }: HeadFrame): THREE.BufferGeometry {
  const cols: number[] = [];
  for (let i = 0; i < COLUMNS.length; i++) cols.push(i);
  for (let i = COLUMNS.length - 2; i > 0; i--) cols.push(-i);
  const n = cols.length;
  const pos: number[] = [];
  const col: number[] = [];
  for (const [v, w, front, back, mid, add, tone] of FACE) {
    for (const k of cols) {
      const a = (COLUMNS[Math.abs(k)] * Math.PI) / 180;
      const side = k < 0 ? -1 : 1;
      const cos = Math.cos(a);
      const z = mid + (cos >= 0 ? front - mid : mid - back) * cos + (add[Math.abs(k)] ?? 0);
      pos.push(c.x + side * w * ax * Math.sin(a), c.y + v * ay, c.z + z * az);
      const t = tone?.[Math.abs(k)] ?? 1;
      col.push(t, t, t);
    }
  }
  const idx: number[] = [];
  for (let r = 0; r + 1 < FACE.length; r++) {
    for (let j = 0; j < n; j++) {
      const j1 = (j + 1) % n;
      const a = r * n;
      const b = a + n;
      idx.push(a + j, a + j1, b + j, a + j1, b + j1, b + j);
    }
  }
  const pole = (v: number, z: number, ring: number, up: boolean, t: number) => {
    const p = pos.length / 3;
    pos.push(c.x, c.y + v * ay, c.z + z * az);
    col.push(t, t, t);
    for (let j = 0; j < n; j++) {
      const j1 = (j + 1) % n;
      if (up) idx.push(p, ring * n + j, ring * n + j1);
      else idx.push(p, ring * n + j1, ring * n + j);
    }
  };
  pole(-1.03, 0.4, 0, false, 0.7);
  pole(1, -0.04, FACE.length - 1, true, 1);
  return finish(pos, idx, col);
}

export interface HairShape {
  /** Hair thickness over the skull (m): sides, top and front. */
  thick: number;
  top: number;
  /** Hairline height (of the half-height): forehead, temple, in front of the ear, nape. */
  line: readonly [forehead: number, temple: number, ear: number, nape: number];
  /** Depth of the locks (of the radius); 0 is smooth. */
  locks: number;
  /** Extra volume swept toward the front. */
  quiff?: number;
}

/** Hairline angles (degrees from the face's centre line) that `HairShape.line` gives heights for. */
const LINE_AT = [0, 48, 84, 180];

/** Hair as a cap over the skull, its edge tucked into the head, ridged into locks. `sides` columns, `stacks` rows. */
export function hairCap({ c, ax, ay, az }: HeadFrame, s: HairShape, sides: number, stacks: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const line = (deg: number) => {
    let i = 0;
    while (i < 2 && deg > LINE_AT[i + 1]) i++;
    const t = (deg - LINE_AT[i]) / (LINE_AT[i + 1] - LINE_AT[i]);
    return s.line[i] + (s.line[i + 1] - s.line[i]) * t * t * (3 - 2 * t);
  };
  for (let k = -1; k <= stacks; k++) {
    for (let j = 0; j < sides; j++) {
      // From the back round to the back, so the locks part at the crown's rear.
      const a = (2 * Math.PI * j) / sides;
      const cos = Math.cos(a);
      const deg = Math.abs(THREE.MathUtils.radToDeg(Math.atan2(Math.sin(a), cos)));
      const hem = Math.asin(THREE.MathUtils.clamp(line(deg), -0.95, 0.95));
      const u = Math.max(0, k) / (stacks + 1);
      const lat = hem + (Math.PI / 2 - hem) * u;
      const lock = j % 2 ? 1 : 1 - s.locks * (1 - 0.6 * u);
      const front = Math.max(0, cos) * (s.quiff ?? 0) * Math.sin(Math.PI * Math.min(1, u * 1.4));
      const grow = k < 0 ? -0.008 : k === 0 ? s.thick * 0.55 : s.thick * lock + front;
      const r = Math.cos(lat);
      pos.push(c.x + (ax + grow) * r * Math.sin(a), c.y + (ay + (k < 0 ? 0 : s.top * lock + front)) * Math.sin(lat), c.z + (az * (cos < 0 ? 1.06 : 1) + grow) * r * cos);
      const t = k < 0 ? 0.6 : j % 2 ? 1 : 0.72 + 0.2 * u;
      col.push(t, t, t);
    }
  }
  const rows = stacks + 2;
  for (let k = 0; k + 1 < rows; k++) {
    for (let j = 0; j < sides; j++) {
      const j1 = (j + 1) % sides;
      const a = k * sides;
      const b = a + sides;
      idx.push(a + j, a + j1, b + j, a + j1, b + j1, b + j);
    }
  }
  const pole = pos.length / 3;
  pos.push(c.x, c.y + ay + s.top, c.z - 0.004);
  col.push(0.95, 0.95, 0.95);
  const top = (rows - 1) * sides;
  for (let j = 0; j < sides; j++) idx.push(pole, top + j, top + ((j + 1) % sides));
  return finish(pos, idx, col);
}

function finish(pos: number[], idx: number[], col: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
