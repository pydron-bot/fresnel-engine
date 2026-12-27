/**
 * Shapes for what stands about on the planet, made from numbers: a spruce at three finenesses and the picture its
 * boughs wear, a boulder, and a tuft of grass with a few flowers. Metres; the foot at nought, `y` up.
 */
import * as THREE from 'three/webgpu';
import type { Steps } from '../../core/steps';
import { cutout } from '../trees/cluster';

const random = (seed: number): (() => number) => {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s >>> 8) / 2 ** 24;
  };
};

/** Corners as the trees' material reads them: `aFoliage` is leaf or not, share of the height, how loose, open to the sky. */
class Mesher {
  private readonly at: number[] = [];
  private readonly out: number[] = [];
  private readonly st: number[] = [];
  private readonly tint: number[] = [];
  private readonly leaf: number[] = [];
  private readonly index: number[] = [];
  get count(): number {
    return this.at.length / 3;
  }
  corner(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, tint: readonly [number, number, number], leaf: readonly [number, number, number, number]): number {
    const l = 1 / (Math.hypot(nx, ny, nz) || 1);
    this.at.push(x, y, z);
    this.out.push(nx * l, ny * l, nz * l);
    this.st.push(u, v);
    this.tint.push(...tint);
    this.leaf.push(...leaf);
    return this.count - 1;
  }
  face(...i: number[]): void {
    this.index.push(...i);
  }
  done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.at, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.out, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.st, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.tint, 3));
    g.setAttribute('aFoliage', new THREE.Float32BufferAttribute(this.leaf, 4));
    g.setIndex(this.index);
    return g;
  }
}

/** Metres: how tall a spruce of size 1 is. */
export const SPRUCE = 14;

/** A spruce: whorls of boughs that hang lower the further down they grow. `fine` 0 near, 1 further off, 2 far away. */
export function spruce(fine: 0 | 1 | 2, seed = 5): THREE.BufferGeometry {
  const m = new Mesher(), rand = random(seed * 977 + 3), H = SPRUCE;
  const reach = (y: number): number => 0.24 + 2.85 * Math.pow(Math.max(0, 1 - y / H), 0.78);
  const open = (y: number, far: number): number => Math.min(1, 0.32 + 0.34 * (y / H) + 0.42 * far);
  if (fine < 2) {
    const sides = fine ? 4 : 6;
    for (let k = 0; k < 2; k++) {
      const y = k * H * 0.99, r = k ? 0.03 : 0.23;
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        m.corner(c * r, k ? y : -0.5, s * r, c, 0.1, s, i / sides, k * 4, [0.36, 0.31, 0.27], [0, y / H, 0, 0.45]);
      }
    }
    for (let i = 0; i < sides; i++) m.face(i, i + sides + 1, i + 1, i + 1, i + sides + 1, i + sides + 2);
  }
  if (fine === 2) {
    // Skirts of boughs one over the other, ragged by the picture they wear.
    const tiers = 6, sides = 6;
    for (let t = 0; t < tiers; t++) {
      const top = H * (0.3 + 0.7 * ((t + 1) / tiers)), foot = H * (0.05 + 0.86 * (t / tiers)), r = reach(foot + (top - foot) * 0.18) * 1.12, turn = t * 0.52;
      for (let i = 0; i < sides; i++) {
        const o = m.count, a0 = turn + (i / sides) * Math.PI * 2, a1 = turn + ((i + 1) / sides) * Math.PI * 2, mid = (a0 + a1) / 2;
        const tint: [number, number, number] = [0.9 + 0.2 * rand(), 0.9 + 0.2 * rand(), 0.9];
        for (const [a, u] of [[a0, 0.08], [a1, 0.92]]) m.corner(Math.cos(a) * r, foot, Math.sin(a) * r, Math.cos(a), 0.55, Math.sin(a), u, 0.94, tint, [1, foot / H, 0.4, open(foot, 0.8)]);
        m.corner(0, top, 0, Math.cos(mid), 0.7, Math.sin(mid), 0.5, 0.04, tint, [1, top / H, 0.1, open(top, 0) * 0.8]);
        m.face(o, o + 2, o + 1);
      }
    }
    return m.done();
  }
  const whorls = fine ? 9 : 22, each = fine ? 5 : 6;
  let turn = 0;
  for (let w = 0; w < whorls; w++) {
    const part = w / (whorls - 1), y = H * (0.045 + 0.915 * Math.pow(part, 0.88)), n = w > whorls - 3 ? 4 : each;
    turn += 2.39996 + (rand() - 0.5) * 0.35;
    for (let i = 0; i < n; i++) {
      // Stagger each bough's height and droop organically so no horizontal ladder rungs read from eye level.
      const a = turn + ((i + 0.65 * (rand() - 0.5)) / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), r = reach(y) * (0.72 + 0.52 * rand());
      const wide = Math.min(r * 0.92, 0.56 + r * 0.58) * (fine ? 1.55 : 1.15), hang = (w === whorls - 1 ? -0.9 : 0.24 + 0.5 * (1 - part)) * r * (0.78 + 0.44 * rand()), up = y + (rand() - 0.5) * (fine ? 0.55 : 0.68), tone = 0.82 + 0.34 * rand();
      const steps = fine ? 1 : 2, o = m.count;
      for (let k = 0; k <= steps; k++) {
        // Sweeping downward curve with slight upturned tip and fuller skirt fold.
        const t = k / steps, far = r * t, h = up - hang * (1.35 * t - 0.35 * t * t) + (steps > 1 && k === steps ? hang * 0.14 : 0), fold = wide * 0.5 * (0.95 - 0.32 * t);
        for (let j = -1; j <= 1; j++) {
          const x = c * far - s * j * wide * 0.5, z = s * far + c * j * wide * 0.5, tint: [number, number, number] = [tone * (0.76 + 0.32 * t), tone * (0.78 + 0.34 * t), tone * (0.78 + 0.22 * t)];
          m.corner(x, h - Math.abs(j) * fold, z, c * (0.45 + 0.4 * t) - s * j * 0.48, 0.68, s * (0.45 + 0.4 * t) + c * j * 0.48, 0.5 + j * 0.49, 0.02 + 0.96 * t, tint, [1, h / H, 0.25 + 0.75 * t, open(y, t * (r / 3))]);
        }
      }
      for (let k = 0; k < steps; k++) for (let j = 0; j < 2; j++) {
        const q = o + k * 3 + j;
        m.face(q, q + 1, q + 3, q + 1, q + 4, q + 3);
      }
    }
  }
  return m.done();
}

/** A bough seen from above, foot at `v` 0: a stem, twigs to both sides, and dense needles on all of it. */
export function* boughPicture(size = 256): Steps<THREE.DataTexture> {
  const data = new Uint8Array(size * size * 4), rand = random(4711);
  for (let i = 0; i < data.length; i += 4) data.set([58, 82, 52, 0], i);
  const stroke = (x0: number, y0: number, x1: number, y1: number, wide: number, r: number, g: number, b: number): void => {
    const w = wide * size, ax = x0 * size, ay = y0 * size, bx = x1 * size - ax, by = y1 * size - ay, l = bx * bx + by * by || 1e-6;
    const left = Math.max(0, Math.floor(Math.min(ax, ax + bx) - w - 1)), right = Math.min(size - 1, Math.ceil(Math.max(ax, ax + bx) + w + 1)), low = Math.max(0, Math.floor(Math.min(ay, ay + by) - w - 1)), high = Math.min(size - 1, Math.ceil(Math.max(ay, ay + by) + w + 1));
    for (let y = low; y <= high; y++) {
      for (let x = left; x <= right; x++) {
        const px = x + 0.5 - ax, py = y + 0.5 - ay, t = Math.min(1, Math.max(0, (px * bx + py * by) / l)), d = Math.hypot(px - bx * t, py - by * t), cover = Math.min(1, Math.max(0, w * (1.1 - 0.5 * t) + 0.5 - d));
        if (cover <= 0) continue;
        const o = (y * size + x) * 4, k = cover;
        data[o] += (r - data[o]) * k;
        data[o + 1] += (g - data[o + 1]) * k;
        data[o + 2] += (b - data[o + 2]) * k;
        data[o + 3] = Math.max(data[o + 3], 255 * cover);
      }
    }
  };
  const needles = (x0: number, y0: number, x1: number, y1: number, long: number): void => {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.0085), a = Math.atan2(y1 - y0, x1 - x0);
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, tip = 0.55 + 0.45 * t;
      for (const side of [-1, 1]) {
        const b = a + side * (0.7 + 0.4 * rand()), l = long * (0.72 + 0.58 * rand()), light = 0.72 + 0.5 * rand() * tip;
        stroke(x, y, x + Math.cos(b) * l, y + Math.sin(b) * l, 0.0056, 56 * light + 26 * t, 100 * light + 26 * t, 66 * light + 6 * t);
      }
    }
  };
  for (let i = 0; i < 21; i++) {
    const v = 0.02 + 0.90 * (i / 20), long = Math.min(0.45, 0.14 + v * 1.15) * Math.pow(1 - v, 0.72) * (0.75 + 0.4 * rand()) + 0.035;
    for (const side of [-1, 1]) {
      const a = Math.PI / 2 - side * (0.98 - 0.30 * v + 0.14 * rand()), y = v + 0.012 * side, x1 = 0.5 + Math.cos(a) * long, y1 = Math.min(0.985, y + Math.sin(a) * long);
      stroke(0.5, y, x1, y1, 0.0055, 74, 58, 40);
      needles(0.5, y, x1, y1, 0.044);
      // Fuller secondary twigs to break up straight ladder combs.
      const mx = 0.5 + (x1 - 0.5) * 0.42, my = y + (y1 - y) * 0.42, b = a + side * 0.72;
      if (long > 0.11) needles(mx, my, mx + Math.cos(b) * long * 0.38, Math.min(0.985, my + Math.sin(b) * long * 0.38), 0.038);
    }
    if (i % 2) yield 'a bough';
  }
  stroke(0.5, 0, 0.5, 0.95, 0.0085, 70, 54, 38);
  needles(0.5, 0.45, 0.5, 0.97, 0.044);
  const t = cutout(data, size);
  t.name = 'planet: bough';
  return t;
}

/** Bark and stone in one small grey picture that repeats: long cracks along `v`. */
export function barkPicture(size = 64): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4), rand = random(99), rows = new Float32Array(size * size);
  for (const [cx, cy, part] of [[8, 3, 0.4], [16, 5, 0.3], [32, 16, 0.3]]) {
    const grid = Float32Array.from({ length: cx * cy }, rand);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * cx, gy = (y / size) * cy, ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy, at = (a: number, b: number): number => grid[(b % cy) * cx + (a % cx)];
        rows[y * size + x] += part * ((at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy);
      }
    }
  }
  for (let i = 0; i < size * size; i++) data.set([90 + 130 * rows[i], 84 + 128 * rows[i], 78 + 124 * rows[i], 255], i * 4);
  const t = new THREE.DataTexture(data, size, size);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  t.name = 'planet: bark and stone';
  return t;
}

/** A block of stone or ice, flat-sided, about 2 m across; `tall` against its width. */
export function boulder(tall: number, seed: number): THREE.BufferGeometry {
  const m = new Mesher(), rand = random(seed * 31 + 7), ball = new THREE.IcosahedronGeometry(1, 1), at = ball.attributes.position, cuts = Array.from({ length: 9 }, () => {
    const y = rand() * 2 - 1, a = rand() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    return [Math.cos(a) * r, y, Math.sin(a) * r, 0.58 + 0.3 * rand()];
  });
  const p = new THREE.Vector3(), q = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], n = new THREE.Vector3(), e = new THREE.Vector3();
  for (let i = 0; i < at.count; i += 3) {
    for (let k = 0; k < 3; k++) {
      p.fromBufferAttribute(at, i + k);
      // Cut flat where a plane passes through it.
      for (const [x, y, z, d] of cuts) {
        const over = p.x * x + p.y * y + p.z * z - d;
        if (over > 0) p.addScaledVector(n.set(x, y, z), -over);
      }
      q[k].set(p.x, p.y * tall, p.z);
    }
    n.subVectors(q[1], q[0]).cross(e.subVectors(q[2], q[0])).normalize();
    const o = m.count, tone = 0.86 + 0.22 * rand();
    for (const c of q) m.corner(c.x, c.y, c.z, n.x + c.x * 0.25, n.y + c.y * 0.12, n.z + c.z * 0.25, c.x * 0.45 + c.z * 0.31, c.y * 0.45 + c.z * 0.2, [tone, tone, tone], [0, 0, 0, Math.min(1, 0.55 + 0.35 * (c.y / tall))]);
    m.face(o, o + 1, o + 2);
  }
  ball.dispose();
  return m.done();
}

/** An iceberg about 2 m across: three broken blocks with sheer sides and sloping tops, the tallest in the middle. */
export function berg(seed: number): THREE.BufferGeometry {
  const m = new Mesher(), rand = random(seed * 57 + 11), a = new THREE.Vector3(), b = new THREE.Vector3();
  const flat = (p: number[][], tone: number, blue: number): void => {
    const [p0, p1, p2] = p, n = a.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]).cross(b.set(p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2])).normalize(), o = m.count;
    for (const [x, y, z] of p) m.corner(x, y, z, n.x, n.y, n.z, x * 0.4 + z * 0.3, y * 0.5 + z * 0.2, [tone * (1 - 0.3 * blue), tone * (1 - 0.06 * blue), tone], [0, 0, 0, Math.min(1, 0.6 + 0.4 * y)]);
    m.face(o, o + 1, o + 2);
    if (p.length > 3) m.face(o, o + 2, o + 3);
  };
  for (const [cx, cz, r, tall] of [[0, 0, 0.6, 1.25], [0.55, 0.3, 0.5, 0.5], [-0.5, 0.42, 0.42, 0.72]]) {
    const sides = 8, way = rand() * 7, tilt = 0.3 + 0.5 * rand(), foot: number[][] = [], waist: number[][] = [], top: number[][] = [];
    let high = 0;
    for (let i = 0; i < sides; i++) {
      const t = ((i + 0.5 * rand()) / sides) * Math.PI * 2, s = r * (0.8 + 0.4 * rand()), x = Math.cos(t), z = Math.sin(t), y = tall * (1 + tilt * Math.cos(t - way) * 0.6 + 0.16 * (rand() - 0.5)), in0 = 0.72 + 0.2 * rand();
      foot.push([cx + x * s * 1.1, -0.5, cz + z * s * 1.1]);
      waist.push([cx + x * s * (0.86 + 0.16 * rand()), y * (0.35 + 0.2 * rand()), cz + z * s * (0.86 + 0.16 * rand())]);
      top.push([cx + x * s * in0, y, cz + z * s * in0]);
      high += y / sides;
    }
    const middle = [cx, high * (1.02 + 0.1 * rand()), cz];
    for (let i = 0; i < sides; i++) {
      const k = (i + 1) % sides, tone = 0.88 + 0.16 * rand();
      flat([foot[i], waist[i], waist[k], foot[k]], tone * 0.86, 1);
      flat([waist[i], top[i], top[k], waist[k]], tone, 0.55);
      flat([top[i], middle, top[k]], 1.12, 0);
    }
  }
  return m.done();
}

/**
 * A tuft of grass a good metre across, blades bent outwards. `leaf` holds 1 for a blade and 2 for a flower's petal, the
 * share of its height, a number of its own, and how open it lies.
 */
export function tuft(blades: number, flowers: number, seed = 3): THREE.BufferGeometry {
  const m = new Mesher(), rand = random(seed * 131 + 17);
  for (let i = 0; i < blades + flowers; i++) {
    const flower = i >= blades, a = i * 2.39996 + rand(), r = 0.74 * Math.sqrt((i % blades + 0.5) / blades), x = Math.cos(a) * r, z = Math.sin(a) * r;
    const way = a + (rand() - 0.5) * 2.4, c = Math.cos(way), s = Math.sin(way), tall = (0.26 + 0.34 * rand()) * (flower ? 1.05 : 1), lean = tall * (0.25 + 0.5 * rand()) * (flower ? 0.35 : 1), wide = flower ? 0.006 : 0.011 + 0.009 * rand(), own = rand(), tint: [number, number, number] = [0.85 + 0.3 * rand(), 0.85 + 0.3 * rand(), 0.9];
    const o = m.count, kind = flower ? 2 : 1;
    for (const [t, w] of [[0, 1], [0.55, 0.8]]) for (const j of [-1, 1]) m.corner(x + c * lean * t * t - s * wide * w * j, tall * t - 0.06 * (1 - t), z + s * lean * t * t + c * wide * w * j, c * 0.35, 1, s * 0.35, (j + 1) / 2, t, tint, [kind, t, own, 0.35 + 0.65 * t]);
    const tip = m.corner(x + c * lean, tall, z + s * lean, c * 0.35, 1, s * 0.35, 0.5, 1, tint, [kind, 1, own, 1]);
    m.face(o, o + 2, o + 1, o + 1, o + 2, o + 3, o + 2, tip, o + 3);
    if (!flower) continue;
    const px = x + c * lean, pz = z + s * lean, b = m.count;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) m.corner(px + u * 0.026, tall + 0.012 + 0.012 * (u + v), pz + v * 0.026, 0, 1, 0, u * 0.5 + 0.5, v * 0.5 + 0.5, tint, [3, 1, own, 1]);
    m.face(b, b + 2, b + 1, b, b + 3, b + 2);
  }
  return m.done();
}
