/** The harbour road: everything that stands still, as one mesh, with the road and the sea on their own. */
import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, cameraViewMatrix, float, Fn, max, mix, normalize, positionWorld, sin, smoothstep, texture, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { rainbowTerms } from '../../../src/webgpu/sky/rainbow';

/** 1 below `low`, 0 above `high`: a smoothstep whose edges stand the other way round has no defined result. */
const fall = (high: number, low: number, x: any) => float(1).sub(smoothstep(low, high, x)); // eslint-disable-line @typescript-eslint/no-explicit-any

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const LIGHTHOUSE = { x: -34, z: -92, lamp: 24.6 };
export const SEA_Y = -1.6;
/** Lamp heads: x, z, x, z … */
export const lamps: number[] = [];
for (let i = 0; i < 13; i++) {
  lamps.push(-4.9, 40 - i * 15);
  lamps.push(5.1, 32.5 - i * 15);
}
export const LAMP_H = 5.4;

const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Faces with a colour each, and how much they shine by themselves once it is dark. */
export class Faces {
  readonly p: number[] = [];
  readonly c: number[] = [];
  readonly g: number[] = [];
  private readonly ink = new THREE.Color();
  tri(a: number[], b: number[], d: number[], hex: number, gain = 1, glow = 0): void {
    this.p.push(...a, ...b, ...d);
    this.ink.setHex(hex).multiplyScalar(gain);
    for (let i = 0; i < 3; i++) {
      this.c.push(this.ink.r, this.ink.g, this.ink.b);
      this.g.push(glow);
    }
  }
  quad(a: number[], b: number[], c: number[], d: number[], hex: number, gain = 1, glow = 0): void {
    this.tri(a, b, c, hex, gain, glow);
    this.tri(a, c, d, hex, gain, glow);
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, hex: number, gain = 1, glow = 0): void {
    const [a, b, c, e] = [x - w / 2, x + w / 2, z - d / 2, z + d / 2], t = y + h;
    this.quad([a, y, e], [b, y, e], [b, t, e], [a, t, e], hex, gain, glow);
    this.quad([b, y, c], [a, y, c], [a, t, c], [b, t, c], hex, gain, glow);
    this.quad([b, y, e], [b, y, c], [b, t, c], [b, t, e], hex, gain, glow);
    this.quad([a, y, c], [a, y, e], [a, t, e], [a, t, c], hex, gain, glow);
    this.quad([a, t, e], [b, t, e], [b, t, c], [a, t, c], hex, gain, glow);
  }
  post(x: number, y: number, z: number, r0: number, r1: number, h: number, hex: number, gain = 1, glow = 0, sides = 10): void {
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2, b = ((i + 1) / sides) * Math.PI * 2;
      const q = (t: number, r: number, v: number) => [x + Math.cos(t) * r, y + v, z + Math.sin(t) * r];
      this.quad(q(b, r0, 0), q(a, r0, 0), q(a, r1, h), q(b, r1, h), hex, gain, glow);
      this.tri(q(b, r1, h), q(a, r1, h), [x, y + h, z], hex, gain, glow);
    }
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('glow', new THREE.Float32BufferAttribute(this.g, 1));
    g.computeVertexNormals();
    return g;
  }
}

function standing(small: boolean): THREE.BufferGeometry {
  const f = new Faces(), rnd = random(5);
  // Quay, kerbs, railing.
  f.box(-7.2, -3, -60, 0.7, 3.35, 260, 0x8d8579);
  for (let z = 68; z > -188; z -= 2.6) f.box(-7.05, 0.3, z, 0.07, 0.85, 0.07, 0x2c3a44);
  for (const y of [0.72, 1.12]) f.box(-7.05, y, -60, 0.05, 0.05, 256, 0x2c3a44);
  f.box(-4.15, 0, -60, 0.22, 0.17, 256, 0xa9a194);
  f.box(4.15, 0, -60, 0.22, 0.17, 256, 0xa9a194);
  // Lamps: a slender post, an arm over the road, a lantern.
  for (let i = 0; i < lamps.length; i += 2) {
    const x = lamps[i], z = lamps[i + 1], s = x < 0 ? -1 : 1, foot = x + s * 0.7;
    f.post(foot, 0.1, z, 0.11, 0.055, LAMP_H + 0.35, 0x24313a, 1, 0, 8);
    f.post(foot, 0.1, z, 0.17, 0.13, 0.5, 0x24313a, 1, 0, 8);
    f.box(foot - s * 0.38, LAMP_H + 0.36, z, 0.85, 0.06, 0.06, 0x24313a);
    f.post(x, LAMP_H + 0.14, z, 0.3, 0.05, 0.2, 0x24313a, 1, 0, 8);
    f.post(x, LAMP_H - 0.12, z, 0.1, 0.2, 0.26, 0xffd08a, 1, 9, 8);
  }
  // Benches and bollards on the promenade.
  for (let z = 25; z > -120; z -= 15) {
    f.box(-6.3, 0.42, z, 0.5, 0.06, 1.7, 0x7d5636);
    f.box(-6.55, 0.62, z, 0.06, 0.4, 1.7, 0x7d5636);
    for (const e of [-0.7, 0.7]) f.box(-6.3, 0.1, z + e, 0.45, 0.33, 0.07, 0x24313a);
  }
  // A row of houses, each with its own height, roof and lit windows.
  const walls = [0xefe3cf, 0xd98d6c, 0x86a9b8, 0xe2c177, 0xc9d4c0, 0xb86a5d, 0xf3ece0], roofs = [0x7a4537, 0x4b5560, 0x8b5a3e];
  let z = 58;
  for (let i = 0; z > -165; i++) {
    const w = 7 + rnd() * 4, floors = 2 + Math.floor(rnd() * 2.4), h = 0.5 + floors * 2.9, d = 9, x = 7.6 + rnd() * 0.5, wall = walls[(i * 3 + 1) % walls.length], c = z - w / 2, roof = roofs[i % 3];
    f.box(x + d / 2, 0, c, d, h, w - 0.12, wall);
    f.box(x + d / 2, 0, c, d + 0.12, 0.5, w - 0.1, 0x6d6a66);
    f.box(x + 0.08, h - 0.1, c, 0.5, 0.18, w, 0xf4eee2, 0.9);
    const top = h + 1.9 + rnd() * 1.2, e = 0.25;
    f.quad([x - e, h, c + w / 2], [x + d / 2, top, c + w / 2], [x + d / 2, top, c - w / 2], [x - e, h, c - w / 2], roof, 0.9 + rnd() * 0.2);
    f.quad([x + d + e, h, c - w / 2], [x + d / 2, top, c - w / 2], [x + d / 2, top, c + w / 2], [x + d + e, h, c + w / 2], roof, 0.8);
    f.tri([x, h, c + w / 2 - 0.06], [x + d, h, c + w / 2 - 0.06], [x + d / 2, top, c + w / 2 - 0.06], wall);
    f.tri([x + d, h, c - w / 2 + 0.06], [x, h, c - w / 2 + 0.06], [x + d / 2, top, c - w / 2 + 0.06], wall);
    f.box(x + d * 0.62, top - 1, c + w * 0.22, 0.7, 1.9, 0.7, 0x8b6a5a);
    const n = Math.floor(w / 2.1);
    for (let k = 0; k < floors; k++)
      for (let j = 0; j < n; j++) {
        const at = c + (j - (n - 1) / 2) * (w / n), y = 1.15 + k * 2.9, lit = rnd() < 0.62, door = k === 0 && j === i % n;
        const warm = [0xffc46b, 0xffb257, 0xffdca0][Math.floor(rnd() * 3)];
        if (door) {
          f.box(x - 0.02, 0.15, at, 0.1, 2.15, 1.05, [0x2f5d62, 0x7c2f2a, 0x35507a][i % 3]);
          continue;
        }
        f.box(x - 0.01, y - 0.1, at, 0.08, 1.75, 1.22, 0xf7f1e4);
        f.box(x - 0.05, y, at, 0.05, 1.55, 1.0, lit ? warm : 0x33424e, lit ? 0.85 : 1, lit ? 0.9 + rnd() * 1.2 : 0.02);
        f.box(x - 0.085, y, at, 0.03, 1.55, 0.06, 0xf7f1e4);
        f.box(x - 0.085, y + 0.82, at, 0.03, 0.05, 1.0, 0xf7f1e4);
      }
    z -= w;
  }
  // Land behind the houses, climbing away, with dark round trees.
  const land = (x: number, zz: number) => 0.4 + Math.max(0, x - 16) * 0.24 + 7 * Math.max(0, Math.min(1, (x - 24) / 70)) * (1 + Math.sin(zz * 0.031) * 0.6 + Math.sin(zz * 0.071 + x * 0.05) * 0.3);
  for (let i = 0; i < 12; i++)
    for (let j = 0; j < 30; j++) {
      const X = (k: number) => 15 + k * k * 1.55, Z = (k: number) => 190 - k * 14;
      const q = (a: number, b: number) => [X(a), land(X(a), Z(b)), Z(b)];
      f.quad(q(i, j), q(i + 1, j), q(i + 1, j + 1), q(i, j + 1), [0x6f8a45, 0x7b9450, 0x64803f][Math.floor(rnd() * 3)], 0.9 + rnd() * 0.15);
    }
  for (let i = 0; i < (small ? 90 : 210); i++) {
    const x = 20 + rnd() * 90, zz = 150 - rnd() * 330, y = land(x, zz), r = 1.6 + rnd() * 2.4;
    const g = new THREE.IcosahedronGeometry(r, small ? 0 : 1), p = g.attributes.position;
    for (let k = 0; k < p.count; k += 3) {
      const v = (o: number) => [x + p.getX(k + o), y + r * 0.8 + p.getY(k + o) * 1.15, zz + p.getZ(k + o)];
      f.tri(v(0), v(1), v(2), [0x4a6b38, 0x5b7a3c, 0x3f5f3a][i % 3], 0.75 + 0.3 * (p.getY(k) / r) + rnd() * 0.12);
    }
    g.dispose();
  }
  // Far coast on both sides of the bay.
  const ridge = (from: number, to: number, r: number, h: number, hex: number) => {
    const n = 40, up = Array.from({ length: n + 1 }, (_, i) => h * Math.sin((i / n) * Math.PI) ** 0.7 * (0.65 + 0.35 * Math.sin(i * 0.9) + rnd() * 0.22) + 0.3);
    for (let i = 0; i < n; i++) {
      const a = from + ((to - from) * i) / n, b = from + ((to - from) * (i + 1)) / n;
      const q = (t: number, y: number, k = 1) => [Math.sin(t) * r * k, y, -Math.cos(t) * r * k];
      f.quad(q(a, SEA_Y), q(b, SEA_Y), q(b, up[i + 1], 1.06), q(a, up[i], 1.06), hex, 0.94 + rnd() * 0.12);
    }
  };
  ridge(0.05, 1.3, 330, 46, 0x5f7a52);
  ridge(-0.15, 0.6, 420, 34, 0x6f8474);
  ridge(1.7, 3.6, 300, 52, 0x668250);
  ridge(2.6, 4.3, 380, 40, 0x7a917a);
  // The lighthouse on its rocks: white with two red bands, a gallery and a glass room.
  const { x: lx, z: lz } = LIGHTHOUSE;
  for (let i = 0; i < 46; i++) {
    const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 12, s = 1.4 + rnd() * 2.6, g = new THREE.IcosahedronGeometry(s, 0), p = g.attributes.position;
    const ox = lx + Math.cos(a) * r, oz = lz + Math.sin(a) * r * 1.2, oy = SEA_Y + 1.9 * (1 - r / 13);
    for (let k = 0; k < p.count; k += 3) {
      const v = (o: number) => [ox + p.getX(k + o) * 1.2, oy + p.getY(k + o) * 0.8, oz + p.getZ(k + o)];
      f.tri(v(0), v(1), v(2), 0x5f5a55, 0.75 + rnd() * 0.4);
    }
    g.dispose();
  }
  const bands = [0xf4efe6, 0xc23b2c, 0xf4efe6, 0xc23b2c, 0xf4efe6];
  for (let i = 0; i < 5; i++) f.post(lx, 2.2 + i * 4, lz, 2.7 - i * 0.26, 2.44 - i * 0.26, 4, bands[i], 1, 0, 24);
  f.post(lx, 22.2, lz, 2.3, 2.3, 0.35, 0x2c3a44, 1, 0, 24);
  for (let i = 0; i < 12; i++) f.post(lx + Math.cos((i / 12) * 6.283) * 2.2, 22.5, lz + Math.sin((i / 12) * 6.283) * 2.2, 0.05, 0.05, 1, 0x2c3a44, 1, 0, 5);
  f.post(lx, 23.3, lz, 1.02, 1.02, 2.4, 0xffe9bd, 0.8, 1.6, 16);
  f.post(lx, 25.7, lz, 1.45, 0.1, 1.5, 0xc23b2c, 1, 0, 16);
  for (let k = 0; k < 4; k++) f.box(lx + 2.3 - k * 0.24, 6 + k * 4.2, lz + 0.9, 0.3, 1.1, 0.7, 0xffc46b, 0.8, 1.5);
  f.box(lx + 7, 1, lz + 2, 6, 3.2, 5, 0xf4efe6);
  f.quad([lx + 3.6, 4.2, lz + 5], [lx + 10.4, 4.2, lz + 5], [lx + 10.4, 6, lz + 2], [lx + 3.6, 6, lz + 2], 0xc23b2c);
  f.box(lx + 6, 2.1, lz + 4.5, 1, 1.1, 0.1, 0xffc46b, 0.8, 1.6);
  f.box(lx + 8.4, 2.1, lz + 4.5, 1, 1.1, 0.1, 0xffc46b, 0.8, 1.6);
  // Sailing boats at anchor.
  for (const [x, zz, k, turn] of [[-17, -24, 1, 0.4], [-25, -43, 1.2, -0.3], [-14, -62, 0.9, 0.9], [-30, 22, 1.1, 2.2], [-19, 46, 1, 1.6]] as const) {
    const co = Math.cos(turn), si = Math.sin(turn), at = (u: number, v: number, w: number) => [x + (u * co + w * si) * k, SEA_Y + v * k, zz + (-u * si + w * co) * k];
    const deck = [[-0.5, -3.2], [0.5, -3.2], [1.05, -1], [1, 1], [0, 3.8], [-1, 1], [-1.05, -1]];
    deck.forEach(([u, w], i) => {
      const [a, b] = deck[(i + 1) % deck.length];
      f.quad(at(a * 0.7, -0.3, b * 0.86), at(u * 0.7, -0.3, w * 0.86), at(u, 0.85, w), at(a, 0.85, b), i % 2 ? 0xf4f0e8 : 0xe9e3d7);
      f.tri(at(u, 0.85, w), at(a, 0.85, b), at(0, 0.88, 0), 0xb08358);
    });
    const m = at(0, 0.8, 0.5);
    f.post(m[0], m[1], m[2], 0.07, 0.04, 9 * k, 0xe9e3d7, 1, 0, 5);
    f.box(m[0], m[1] + 9 * k, m[2], 0.16, 0.16, 0.16, 0xffe2a8, 1, 7);
    f.tri(at(0, 1.6, 0.4), at(0, 1.6, -2.6), at(0, 2, -2.6), 0x2c4a63);
    f.tri(at(0, 1.6, 0.4), at(0, 2, -2.6), at(0, 2.1, 0.4), 0x2c4a63);
  }
  return f.geometry();
}

export function noisePicture(side = 256): THREE.DataTexture {
  const data = new Uint8Array(side * side * 4);
  const hash = (x: number, y: number, s: number) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const value = (u: number, v: number, n: number, s: number) => {
    const x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y), e = (t: number) => t * t * t * (t * (t * 6 - 15) + 10), a = e(x - i), b = e(y - j);
    const at = (p: number, q: number) => hash(p % n, q % n, s);
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++)
      for (let k = 0; k < 4; k++) {
        const u = x / side, v = y / side;
        data[(y * side + x) * 4 + k] = 255 * (value(u, v, 6 + k, k) * 0.5 + value(u, v, 15 + k * 2, 5 + k) * 0.3 + value(u, v, 41, 9 + k) * 0.2);
      }
  const t = new THREE.DataTexture(data, side, side);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export function buildPlace(small: boolean) {
  const uNight = uniform(0), uWet = uniform(0), uTime = uniform(0), noise = noisePicture();
  const matter = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  const glow: N = attribute('glow', 'float'), ink: N = attribute('color', 'vec3');
  matter.emissiveNode = ink.mul(glow).mul(uNight.mul(0.95).add(0.05));
  matter.roughnessNode = mix(float(0.86), float(0.42), uWet);
  const still = new THREE.Mesh(standing(small), matter);
  still.castShadow = still.receiveShadow = true;

  // The road and both pavements: one sheet. Rain darkens it, and water stands where the noise is low.
  const road = new THREE.MeshStandardNodeMaterial();
  const at = positionWorld.xz;
  const puddle = Fn(() => fall(0.62, 0.36, texture(noise, at.mul(vec2(0.031, 0.021))).r.mul(0.72).add(texture(noise, at.mul(0.11)).g.mul(0.28))).mul(uWet))().toVar() as N;
  road.colorNode = Fn(() => {
    const ax = at.x.abs().toVar(), fine = texture(noise, at.mul(0.55)).toVar(), wide = texture(noise, at.mul(0.035)).toVar();
    const tar = mix(vec3(0.052, 0.054, 0.06), vec3(0.1, 0.1, 0.105), fine.r.mul(0.6).add(wide.g.mul(0.4)));
    const joint = max(smoothstep(0.47, 0.5, at.y.mul(0.8).fract().sub(0.5).abs()), smoothstep(0.47, 0.5, at.x.mul(0.8).fract().sub(0.5).abs()));
    const slab = mix(vec3(0.36, 0.335, 0.3), vec3(0.47, 0.44, 0.4), wide.r.mul(0.6).add(fine.b.mul(0.4))).mul(float(1).sub(joint.mul(0.4)));
    const dash = fall(0.075, 0.055, ax).mul(fall(0.24, 0.23, at.y.div(6).fract().sub(0.5).abs()));
    const edge = fall(0.06, 0.045, ax.sub(3.72).abs());
    const paint = max(dash, edge).mul(smoothstep(0.24, 0.5, fine.g));
    const dry = mix(mix(tar, vec3(0.72, 0.7, 0.64), paint), slab, smoothstep(4.0, 4.02, ax));
    return vec4(dry.mul(float(1).sub(uWet.mul(0.42)).sub(puddle.mul(0.25))), 1);
  })();
  const rough = Fn(() => mix(mix(float(0.88), float(0.3), uWet), float(0.045), puddle))().toVar() as N;
  road.roughnessNode = rough;
  road.normalNode = Fn(() => {
    const g = texture(noise, at.mul(0.9)).rg.sub(0.5).mul(float(0.16).mul(float(1).sub(puddle)));
    // Rings of rain in standing water, drawn from the same picture read quickly.
    const r = texture(noise, at.mul(0.5).add(vec2(uTime.mul(0.37), uTime.mul(-0.29)))).ba.sub(0.5).mul(puddle).mul(0.07);
    return normalize(cameraViewMatrix.mul(vec4(normalize(vec3(g.x.add(r.x), 1, g.y.add(r.y))), 0)).xyz);
  })();
  road.userData.reflectivity = puddle.mul(0.75).add(uWet.mul(0.18));
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(22, 280).rotateX(-Math.PI / 2).translate(4.1, 0.05, -60), road);
  sheet.receiveShadow = true;

  // The bay. Its colour is the sky's, from the environment, and the sun's glitter from the normals.
  const sea = new THREE.MeshStandardNodeMaterial({ roughness: 0.13 });
  sea.colorNode = Fn(() => {
    const far = cameraPosition.sub(positionWorld).length();
    return vec4(mix(vec3(0.012, 0.05, 0.062), vec3(0.02, 0.055, 0.075), smoothstep(10, 200, far)), 1);
  })();
  sea.normalNode = Fn(() => {
    const far = cameraPosition.sub(positionWorld).length().toVar(), t = uTime;
    const a = texture(noise, at.mul(0.019).add(vec2(t.mul(0.0032), t.mul(0.0051)))).rg.sub(0.5), b = texture(noise, at.mul(0.071).add(vec2(t.mul(-0.011), t.mul(0.008)))).ba.sub(0.5);
    const c = texture(noise, at.mul(0.27).add(vec2(t.mul(0.03), t.mul(0.021)))).rg.sub(0.5);
    const s = a.mul(0.24).add(b.mul(0.3)).add(c.mul(0.26).mul(fall(90, 8, far))).mul(mix(float(1), float(0.45), smoothstep(40, 260, far)));
    const n = normalize(vec3(s.x, 1, s.y)).toVar(), away = normalize(cameraPosition.sub(positionWorld)).toVar();
    // Seen this low, a steep ripple would mirror what lies under the sea. Real water shows its next wave there: bend
    // the reflection back above the horizon.
    const back = n.mul(n.dot(away).mul(2)).sub(away).toVar();
    return normalize(cameraViewMatrix.mul(vec4(normalize(vec3(back.x, back.y.abs().add(0.015), back.z).add(away)), 0)).xyz);
  })();
  sea.roughnessNode = mix(float(0.11), float(0.24), smoothstep(20, 240, cameraPosition.sub(positionWorld).length()));
  sea.userData.reflectivity = float(0.5);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600).rotateX(-Math.PI / 2).translate(0, SEA_Y, 0), sea);

  // The lighthouse's two beams: light on the air itself, strongest near the lamp and in mist.
  const uAir = uniform(0.2), beamMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
  const uTurn = uniform(new THREE.Vector2(0, 1));
  const reach = 150, wide = 7.5, cone = new THREE.ConeGeometry(wide, reach, small ? 20 : 36, 1, true).translate(0, -reach / 2, 0).rotateX(-Math.PI / 2);
  const along: N = attribute('along', 'float');
  const pos = cone.attributes.position, alongs = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) alongs[i] = Math.abs(pos.getZ(i)) / reach;
  cone.setAttribute('along', new THREE.BufferAttribute(alongs, 1));
  beamMat.colorNode = Fn(() => {
    const n = normalize(attribute('normal', 'vec3') as N), away = cameraPosition.sub(positionWorld).normalize();
    // The mesh only turns about the upright axis: bring the view into its space with the same turn.
    const v = vec3(away.x.mul(uTurn.y).sub(away.z.mul(uTurn.x)), away.y, away.x.mul(uTurn.x).add(away.z.mul(uTurn.y)));
    const soft = n.dot(v).abs().pow(2.2), fade = along.oneMinus().max(0).pow(1.7).mul(smoothstep(0, 0.02, along));
    const wisps = texture(noise, positionWorld.xz.mul(0.011).add(vec2(uTime.mul(0.004), 0))).r.mul(0.9).add(0.45);
    return vec4(vec3(1, 0.86, 0.62).mul(soft).mul(fade).mul(wisps).mul(uAir), 1);
  })();
  const beams = [0, Math.PI].map((turn) => {
    const m = new THREE.Mesh(cone, beamMat);
    m.position.set(LIGHTHOUSE.x, LIGHTHOUSE.lamp, LIGHTHOUSE.z);
    m.userData.turn = turn;
    m.frustumCulled = false;
    m.renderOrder = 4;
    return m;
  });
  // High thin clouds: one dome, drawn over the sky. The low sun lights them from below, most of all close to itself.
  const uSun = uniform(new THREE.Vector3(0, 1, 0)), uCloud = uniform(0.5), uGlow = uniform(new THREE.Color(1, 0.4, 0.16)), uGrey = uniform(new THREE.Color(0.2, 0.2, 0.27)), uBow = uniform(0);
  const veil = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.BackSide, fog: false });
  const cloud = Fn(() => {
    const d = normalize(positionWorld.sub(cameraPosition)).toVar(), flat = d.xz.div(d.y.max(0).add(0.09)).toVar();
    const p = vec2(flat.x.mul(0.83).add(flat.y.mul(0.56)), flat.y.mul(0.83).sub(flat.x.mul(0.56))).toVar(), drift = uTime.mul(0.0006);
    const bend = texture(noise, p.mul(0.021)).rg.sub(0.5).mul(0.16);
    const big = texture(noise, p.mul(vec2(0.022, 0.05)).add(bend).add(vec2(drift, 0))).r, mid = texture(noise, p.mul(vec2(0.05, 0.16)).add(bend.mul(2)).add(vec2(drift.mul(1.6), 0))).g;
    const thin = texture(noise, p.mul(vec2(0.13, 0.5)).add(bend.mul(3))).b;
    const thick = big.mul(0.56).add(mid.mul(0.31)).add(thin.mul(0.13)).toVar();
    const a = smoothstep(float(0.72).sub(uCloud.mul(0.34)), float(0.86).sub(uCloud.mul(0.18)), thick).toVar();
    const near = max(d.dot(uSun), 0).toVar(), edge = float(1).sub(a.mul(0.5));
    const light = mix(uGrey, uGlow, near.pow(3).mul(0.55).add(near.pow(24).mul(0.6)).add(0.1).mul(edge).clamp(0, 1));
    // The bow stands in the rain, in front of the clouds: the engine's sky draws it where the sky is clear, this where it is not.
    const bow = rainbowTerms(d, uSun, uBow);
    return vec4(light.mul(near.pow(40).mul(1.4).add(1)).mul(bow.darken).add(bow.add), a.mul(smoothstep(0.015, 0.13, d.y)).mul(0.86));
  })().toVar();
  veil.colorNode = cloud.rgb;
  veil.opacityNode = cloud.a;
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(1000, 40, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), veil);
  clouds.frustumCulled = false;
  clouds.renderOrder = -1;
  const group = new THREE.Group();
  group.add(clouds, still, sheet, water, ...beams);
  return {
    group, uNight, uWet, uTime, uAir, uSun, uBow, uCloud, uGlow, uGrey,
    lit: [matter, road] as THREE.NodeMaterial[],
    /** Turn the light; both beams share the soft edge, which is the same from both sides. */
    turn(angle: number) {
      beams.forEach((b) => (b.rotation.y = angle + (b.userData.turn as number)));
      uTurn.value.set(Math.sin(angle), Math.cos(angle));
    },
  };
}

/** A small rounded car that looks along +z: paint, glass, wheels and lamps in one mesh. */
export function carGeometry(hex: number): THREE.BufferGeometry {
  const f = new Faces();
  const body = [[-2.05, 0.35], [-2.1, 0.78], [-1.7, 0.95], [1.15, 0.9], [1.95, 0.74], [2.1, 0.5], [2.02, 0.3]], roof = [[-1.55, 0.94], [-1.05, 1.44], [0.2, 1.48], [1.05, 0.9]];
  const shell = (line: number[][], w0: number, w1: number, ink: (i: number) => number) => {
    const y0 = line[0][1], y1 = Math.max(...line.map((p) => p[1])), w = (y: number) => w0 + (w1 - w0) * ((y - y0) / (y1 - y0));
    for (let i = 0; i + 1 < line.length; i++) {
      const [z, y] = line[i], [b, c] = line[i + 1];
      f.quad([-w(y), y, z], [w(y), y, z], [w(c), c, b], [-w(c), c, b], ink(i), 1);
    }
    for (const s of [-1, 1]) for (let i = 1; i + 1 < line.length; i++) f.tri([s * w(line[0][1]), line[0][1], line[0][0]], [s * w(line[i][1]), line[i][1], line[i][0]], [s * w(line[i + 1][1]), line[i + 1][1], line[i + 1][0]], ink(-1), 0.92);
  };
  shell(body, 0.92, 0.84, () => hex);
  shell(roof, 0.8, 0.62, (i) => (i === 1 ? hex : 0x1a242c));
  for (const s of [-1, 1]) {
    for (const z of [-1.28, 1.28])
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * 6.283, b = ((i + 1) / 14) * 6.283, x = s * 0.94, q = (t: number, r: number) => [x, 0.33 + Math.sin(t) * r, z + Math.cos(t) * r];
        f.tri([x, 0.33, z], q(a, 0.33), q(b, 0.33), 0x17181a);
        f.tri([x + s * 0.01, 0.33, z], q(a, 0.19), q(b, 0.19), 0xb9bfc4);
      }
    f.box(s * 0.62, 0.55, 2.03, 0.36, 0.17, 0.06, 0xfff2d8, 1, 6);
    f.box(s * 0.66, 0.62, -2.08, 0.34, 0.13, 0.05, 0xff2412, 1, 2.4);
  }
  return f.geometry();
}
