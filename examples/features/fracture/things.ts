/** What there is to break: a crate, a vase, a pane of glass and a stone cat, all closed meshes made here, and what they are made of. */
import * as THREE from 'three/webgpu';
import { abs, float, floor, fract, min, mix, mx_noise_float, positionLocal, smoothstep, uv, vec2, vec3 } from 'three/tsl';
import type { BreakModelOptions } from 'fresnel-engine/experimental';

type Num = THREE.Node<'float'>;
type Colour = THREE.Node<'vec3'>;

export interface Thing {
  id: string;
  geometry: THREE.BufferGeometry;
  /** Two of the same look: the whole keeps one, the pieces' own positions need another. */
  material: () => THREE.MeshStandardNodeMaterial;
  inside: Colour;
  at: [number, number, number];
  turn: number;
  /** Kilograms a cubic metre. */
  density: number;
  /** How far round a hit it splinters, metres, and how fast the splinters fly. */
  radius: number;
  push: number;
  options: Partial<BreakModelOptions>;
}

const noise = (p: Colour | THREE.Node<'vec2'>): Num => mx_noise_float(p as Colour) as unknown as Num;

function wood(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8 }), u = uv(), edge = min(min(u.x, float(1).sub(u.x)), min(u.y, float(1).sub(u.y)));
  const boards = fract(u.y.mul(5)), gap = min(boards, float(1).sub(boards)), frame = smoothstep(0.115, 0.125, edge);
  const grain = noise(vec2(u.x.mul(4), u.y.mul(60))).mul(0.16).add(noise(vec2(u.x.mul(17), u.y.mul(170))).mul(0.08)), board = fract(floor(u.y.mul(5)).mul(0.37)).mul(0.22).add(0.86);
  m.colorNode = mix(vec3(0.5, 0.29, 0.13), vec3(0.42, 0.23, 0.1).mul(board).mul(mix(0.35, 1, smoothstep(0.01, 0.05, gap))), frame).mul(mix(0.55, 1, smoothstep(0, 0.015, abs(edge.sub(0.12))))).mul(grain.add(1));
  return m;
}
/** Freshly split: pale, with the fibres along it. */
const splinters = (): Colour => vec3(0.78, 0.55, 0.3).mul(noise(vec2(uv().x.mul(7), uv().y.mul(90))).mul(0.25).add(1)) as unknown as Colour;

function china(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.15 }), u = uv();
  const band = (at: number, wide: number): Num => smoothstep(wide, wide * 0.8, abs(u.y.sub(at))) as unknown as Num;
  // Waves and rings, as if painted with a brush.
  const wave = smoothstep(0.012, 0.008, abs(u.y.sub(0.27).sub(abs(fract(u.x.mul(9)).sub(0.5)).mul(0.1))));
  const paint = band(0.12, 0.012).add(band(0.38, 0.006)).add(band(0.4, 0.003)).add(band(0.5, 0.01)).add(wave).clamp(0, 1);
  m.colorNode = mix(vec3(0.86, 0.87, 0.84), vec3(0.03, 0.12, 0.42), paint);
  return m;
}

function stone(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92 }), u = uv();
  m.colorNode = vec3(0.25, 0.26, 0.26).mul(noise(vec3(u.x.mul(9), u.y.mul(9), 1)).mul(0.18).add(1)).mul(noise(vec3(u.x.mul(60), u.y.mul(60), 4)).mul(0.2).add(1));
  return m;
}
const chalk = (): Colour => vec3(0.72, 0.68, 0.6).mul(noise(vec2(uv().x.mul(22), uv().y.mul(22))).mul(0.16).add(1)).mul(noise(vec2(uv().x.mul(90), uv().y.mul(90))).mul(0.14).add(1)) as unknown as Colour;

const glass = (): THREE.MeshStandardNodeMaterial => new THREE.MeshPhysicalNodeMaterial({ color: 0x9fd4cf, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.38, envMapIntensity: 2.2, side: THREE.DoubleSide });

/** A turned vase: open at the top, with a wall as thick as a finger. */
function vase(): THREE.BufferGeometry {
  const outer: [number, number][] = [[0, 0], [0.17, 0], [0.18, 0.03], [0.26, 0.16], [0.31, 0.32], [0.3, 0.48], [0.22, 0.66], [0.13, 0.8], [0.12, 0.9], [0.17, 0.98]];
  const inner: [number, number][] = [[0.14, 0.98], [0.09, 0.9], [0.1, 0.8], [0.19, 0.66], [0.27, 0.48], [0.28, 0.32], [0.23, 0.17], [0.14, 0.05], [0, 0.05]];
  return new THREE.LatheGeometry([...outer, ...inner].map(([x, y]) => new THREE.Vector2(x, y)), 36);
}

const smin = (a: number, b: number, k: number): number => {
  const h = Math.max(0, k - Math.abs(a - b)) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
/** A sitting cat as a distance: rounded shapes run together. */
function cat(x: number, y: number, z: number): number {
  const ball = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): number => {
    const a = (x - cx) / rx, b = (y - cy) / ry, c = (z - cz) / rz;
    return (Math.sqrt(a * a + b * b + c * c) - 1) * Math.min(rx, ry, rz);
  };
  const stick = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, r0: number, r1: number): number => {
    const dx = bx - ax, dy = by - ay, dz = bz - az, t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz)));
    return Math.hypot(x - ax - dx * t, y - ay - dy * t, z - az - dz * t) - (r0 + (r1 - r0) * t);
  };
  const m = Math.abs(x);
  let d = smin(ball(0, 0.3, -0.05, 0.25, 0.29, 0.27), ball(0, 0.56, 0.05, 0.17, 0.26, 0.17), 0.16);
  d = smin(d, ball(0, 0.92, 0.11, 0.19, 0.165, 0.17), 0.07);
  d = smin(d, ball(0, 0.87, 0.25, 0.08, 0.06, 0.07), 0.05);
  // The tail lies round to the front, on one side.
  d = smin(d, stick(0.12, 0.07, -0.26, 0.29, 0.06, -0.08, 0.05, 0.05), 0.04);
  d = smin(d, stick(0.29, 0.06, -0.08, 0.27, 0.05, 0.2, 0.05, 0.035), 0.04);
  // Two of each: legs, haunches, ears.
  x = m;
  d = smin(d, stick(0.09, 0.5, 0.13, 0.09, 0.09, 0.22, 0.07, 0.055), 0.05);
  d = smin(d, ball(0.09, 0.06, 0.27, 0.065, 0.05, 0.09), 0.03);
  d = smin(d, ball(0.2, 0.2, 0.02, 0.12, 0.18, 0.2), 0.05);
  d = smin(d, stick(0.115, 1.0, 0.09, 0.145, 1.17, 0.08, 0.065, 0.012), 0.03);
  return d;
}
/** The surface where a distance is 0, as a closed mesh: one point in each cell it goes through, joined over the cells' edges. */
function skin(f: (x: number, y: number, z: number) => number, lo: number[], cells: number[], h: number): THREE.BufferGeometry {
  const [nx, ny, nz] = cells, at = (i: number, j: number, k: number): number => (i * (ny + 1) + j) * (nz + 1) + k, v = new Float32Array((nx + 1) * (ny + 1) * (nz + 1));
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ny; j++) for (let k = 0; k <= nz; k++) v[at(i, j, k)] = f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
  const points: number[] = [], of = new Map<number, number>(), index: number[] = [];
  const point = (i: number, j: number, k: number): number => {
    const key = at(i, j, k), had = of.get(key);
    if (had !== undefined) return had;
    const sum = [0, 0, 0];
    let n = 0;
    for (const [dx, dy, dz] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
      for (let c = 0; c < 4; c++) {
        const a = [dx ? 0 : c & 1, dy ? 0 : dx ? c & 1 : c >> 1, dz ? 0 : c >> 1], s = v[at(i + a[0], j + a[1], k + a[2])], e = v[at(i + a[0] + dx, j + a[1] + dy, k + a[2] + dz)];
        if (s < 0 === e < 0) continue;
        const t = s / (s - e);
        n++;
        sum[0] += a[0] + dx * t, sum[1] += a[1] + dy * t, sum[2] += a[2] + dz * t;
      }
    }
    points.push(lo[0] + (i + sum[0] / n) * h, lo[1] + (j + sum[1] / n) * h, lo[2] + (k + sum[2] / n) * h);
    of.set(key, points.length / 3 - 1);
    return points.length / 3 - 1;
  };
  for (let i = 1; i < nx; i++) for (let j = 1; j < ny; j++) for (let k = 1; k < nz; k++) {
    const s = v[at(i, j, k)] < 0;
    const quad = (e: number, a: number, b: number, c: number, d: number): void => {
      if (s === e < 0) return;
      index.push(...(s ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
    };
    quad(v[at(i + 1, j, k)], point0(0, 0), point0(-1, 0), point0(-1, -1), point0(0, -1));
    quad(v[at(i, j + 1, k)], point1(0, 0), point1(0, -1), point1(-1, -1), point1(-1, 0));
    quad(v[at(i, j, k + 1)], point2(0, 0), point2(-1, 0), point2(-1, -1), point2(0, -1));
    function point0(b: number, c: number): number { return s === v[at(i + 1, j, k)] < 0 ? -1 : point(i, j + b, k + c); }
    function point1(a: number, c: number): number { return s === v[at(i, j + 1, k)] < 0 ? -1 : point(i + a, j, k + c); }
    function point2(a: number, b: number): number { return s === v[at(i, j, k + 1)] < 0 ? -1 : point(i + a, j + b, k); }
  }
  const g = new THREE.BufferGeometry().setIndex(index);
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.computeVertexNormals();
  return g;
}
function statue(): THREE.BufferGeometry {
  const h = 0.047, g = skin((x, y, z) => cat(x, y, z), [-0.45, -0.1, -0.45], [19, 29, 19], h), p = g.attributes.position;
  g.computeBoundingBox();
  g.translate(0, -g.boundingBox!.min.y, 0);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => [p.getX(i) + p.getZ(i), p.getY(i) + p.getZ(i) * 0.3]).flat(), 2));
  return g;
}

export const PANE_FRAME = { wide: 1.1, high: 1.35 };
export const things = (): Thing[] => [
  { id: 'crate', geometry: new THREE.BoxGeometry(0.9, 0.9, 0.9).translate(0, 0.45, 0), material: wood, inside: splinters(), at: [-0.95, 0, 0.55], turn: 0.35, density: 500, radius: 0.35, push: 4, options: {} },
  { id: 'vase', geometry: vase(), material: china, inside: vec3(0.8, 0.76, 0.68) as unknown as Colour, at: [0.6, 0, 1.0], turn: 0, density: 1900, radius: 0.2, push: 3, options: {} },
  { id: 'pane', geometry: new THREE.BoxGeometry(PANE_FRAME.wide, PANE_FRAME.high, 0.014).translate(0, PANE_FRAME.high / 2 + 0.07, 0), material: glass, inside: vec3(0.35, 0.8, 0.72) as unknown as Colour, at: [-0.85, 0, -1.05], turn: 0.25, density: 2500, radius: 0.28, push: 2.4, options: { through: 'thin' } },
  { id: 'cat', geometry: statue(), material: stone, inside: chalk(), at: [0.85, 0, -0.75], turn: -0.35, density: 2400, radius: 0.22, push: 2.6, options: {} },
];

/** The floor and the low stands: rings painted round them. */
export function floorMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.88 }), p = positionLocal.xz, r = p.length(), tile = fract(p.mul(0.8)), seam = min(min(tile.x, float(1).sub(tile.x)), min(tile.y, float(1).sub(tile.y)));
  m.colorNode = mix(vec3(0.2, 0.19, 0.18), vec3(0.4, 0.36, 0.31), smoothstep(0.004, 0.012, seam)).mul(noise(p.mul(2.1)).mul(0.07).add(1)).mul(noise(p.mul(24)).mul(0.05).add(1)).mul(mix(1, 0.72, smoothstep(3.5, 12, r)));
  return m;
}
