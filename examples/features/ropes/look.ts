/** A small quay in the evening: a boat, bollards, poles, a tractor with a crate behind it. */
import * as THREE from 'three/webgpu';
import { abs, dot, float, floor, fract, max, min, mix, mx_noise_float, positionGeometry, positionLocal, positionWorld, pow, reflect, cameraPosition, normalize, sin, smoothstep, step, uniform, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

import { BOLLARDS, CLEATS, CRATE, POLES, POLE_Z, POST_TOP, POST_Z, POSTS, QUAY } from './places';

type Node = ReturnType<typeof float>;

const strip = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
  const f = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(f.attributes)) if (k !== 'position' && k !== 'normal') f.deleteAttribute(k);
  return f;
};
const join = (list: THREE.BufferGeometry[]): THREE.BufferGeometry => mergeGeometries(list.map(strip));
const box = (w: number, h: number, d: number, x: number, y: number, z: number, r = 0.03): THREE.BufferGeometry => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)).translate(x, y, z);
const rod = (r0: number, r1: number, h: number, x: number, y: number, z: number, round = 14): THREE.BufferGeometry => new THREE.CylinderGeometry(r1, r0, h, round).translate(x, y + h / 2, z);
const paint = (color: number, roughness = 0.7, metalness = 0): THREE.MeshStandardNodeMaterial => new THREE.MeshStandardNodeMaterial({ color, roughness, metalness });
const solid = (g: THREE.BufferGeometry, m: THREE.Material): THREE.Mesh => {
  const mesh = new THREE.Mesh(g, m);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
};

const DAY = new THREE.Vector3(-0.45, 0.6, 0.55).normalize(), DUSK = new THREE.Vector3(-0.86, 0.12, 0.35).normalize();

/** Sky, sun and sea, from afternoon (0) to dusk (1). */
export class Air {
  readonly dusk = uniform(1);
  readonly time = uniform(0);
  readonly breeze = uniform(0.4);
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  readonly fill = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  private readonly way = uniform(new THREE.Vector3());

  constructor(scene: THREE.Scene, shadow: number) {
    const sky = (d: Node): Node => {
      const e = (d as unknown as { y: Node }).y, near = max(0, dot(d as never, this.way as never)) as unknown as Node;
      const day = mix(vec3(0.6, 0.71, 0.79), vec3(0.16, 0.38, 0.68), smoothstep(0, 0.6, e)), late = mix(mix(vec3(0.62, 0.23, 0.09), vec3(0.23, 0.13, 0.2), smoothstep(0, 0.15, e)), vec3(0.018, 0.035, 0.1), smoothstep(0.08, 0.5, e));
      return mix(day, late, this.dusk).add(mix(vec3(1, 0.9, 0.7), vec3(1, 0.5, 0.2), this.dusk).mul(near.pow(220).mul(2).add(near.pow(9).mul(0.22)))) as unknown as Node;
    };
    const dome = new THREE.Mesh(new THREE.SphereGeometry(400, 40, 24), new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false }));
    (dome.material as THREE.MeshBasicNodeMaterial).colorNode = sky(positionGeometry.normalize() as unknown as Node) as never;
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(shadow, shadow);
    Object.assign(this.sun.shadow.camera, { left: -20, right: 20, top: 16, bottom: -16, near: 1, far: 90 });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;

    // The sea: small waves as a slope, the sky in it.
    const p = positionWorld.xz, t = this.time, wave = (x: number, z: number, k: number, speed: number, high: number): Node => sin(p.x.mul(x * k).add(p.y.mul(z * k)).add(t.mul(speed))).mul(high) as unknown as Node;
    const calm = float(1).div(positionWorld.sub(cameraPosition).length().mul(0.03).add(1)), ruffle = this.breeze.mul(0.8).add(0.25);
    const wobble = mx_noise_float(vec3(p.mul(0.55), t.mul(0.35))), fine = mx_noise_float(vec3(p.mul(2.3).add(9), t.mul(0.8)));
    const sx = (wave(1, 0.35, 0.9, 1.2, 0.05).add(wave(-0.4, 1, 1.7, 1.9, 0.035)).add(wobble.mul(0.07)).add(fine.mul(0.1)).mul(calm).mul(ruffle)) as unknown as Node, sz = (wave(0.3, 1, 1.1, 1.4, 0.05).add(wave(1, -0.5, 2.1, 2.2, 0.03)).add(wobble.mul(-0.05)).add(fine.mul(0.11)).mul(calm).mul(ruffle)) as unknown as Node;
    const n = normalize(vec3(sx, 1, sz)), look = normalize(positionWorld.sub(cameraPosition)), back = reflect(look, n), up = vec3(back.x, abs(back.y).add(0.01), back.z).normalize();
    const fresnel = pow(float(1).sub(max(0, dot(look.negate(), n))), 5).mul(0.92).add(0.05), sea = new THREE.MeshBasicNodeMaterial();
    sea.colorNode = mix(mix(vec3(0.05, 0.17, 0.2), vec3(0.025, 0.05, 0.075), this.dusk), sky(up as unknown as Node) as never, fresnel);
    const water = new THREE.Mesh(new THREE.PlaneGeometry(800, 800).rotateX(-Math.PI / 2), sea);
    scene.add(dome, water, this.sun, this.sun.target, this.fill);
    this.set(1);
  }

  set(dusk: number): void {
    this.dusk.value = dusk;
    this.way.value.copy(DAY).lerp(DUSK, dusk).normalize();
    // The light comes from a little higher than the sun is drawn, or the quay would be all shadow.
    this.sun.position.copy(this.way.value).setY(Math.max(0.3, this.way.value.y)).multiplyScalar(45).add(new THREE.Vector3(0, 0, -4));
    this.sun.target.position.set(0, 0, -4);
    this.sun.color.set(0xfff0dc).lerp(new THREE.Color(0xff9a5c), dusk);
    this.sun.intensity = 3.4 - 2.5 * dusk;
    this.fill.color.set(0xcfe0f2).lerp(new THREE.Color(0x7d86b8), dusk);
    this.fill.groundColor.set(0x9a8a76).lerp(new THREE.Color(0x59434a), dusk);
    this.fill.intensity = 1.5 - 0.95 * dusk;
  }
}

export function quay(): THREE.Group {
  const g = new THREE.Group(), stone = new THREE.MeshStandardNodeMaterial({ roughness: 0.92 }), p = positionWorld;
  const row = floor(p.z.div(0.8)), slab = vec3(fract(p.x.div(1.6).add(row.mul(0.5))), 0, fract(p.z.div(0.8))), gap = min(min(slab.x, float(1).sub(slab.x)).mul(1.6), min(slab.z, float(1).sub(slab.z)).mul(0.8));
  const course = fract(p.y.div(0.4)), grain = mx_noise_float(p.mul(1.3)).mul(0.1).add(mx_noise_float(p.mul(9)).mul(0.07)).add(1);
  const top = step(QUAY - 0.01, p.y), joint = mix(smoothstep(0, 0.03, min(course, float(1).sub(course))), smoothstep(0.004, 0.025, gap), top);
  const wet = smoothstep(0.15, 0.55, p.y).oneMinus().mul(float(1).sub(top));
  stone.colorNode = vec3(0.44, 0.41, 0.37).mul(grain).mul(mix(0.6, 1, joint)).mul(mix(1, 0.45, wet));
  const base = solid(new THREE.BoxGeometry(120, 6, 40).translate(0, QUAY - 3, -20), stone);
  const iron = paint(0x24282b, 0.5, 0.5), wood = new THREE.MeshStandardNodeMaterial({ roughness: 0.88 });
  wood.colorNode = vec3(0.3, 0.215, 0.145).mul(mx_noise_float(vec3(positionLocal.x.mul(24), positionLocal.y.mul(1.4), positionLocal.z.mul(24))).mul(0.28).add(1));
  g.add(base);
  g.add(solid(join(BOLLARDS.flatMap(([x, z]) => [rod(0.2, 0.15, 0.36, x, QUAY, z, 20), new THREE.SphereGeometry(0.21, 20, 10).scale(1, 0.55, 1).translate(x, QUAY + 0.4, z), rod(0.26, 0.26, 0.05, x, QUAY, z, 20)])), iron));
  g.add(solid(join(POLES.flatMap((x) => [rod(0.17, 0.11, 8.4, x, QUAY, POLE_Z), box(0.12, 0.14, 2.3, x, QUAY + 7.7, POLE_Z)])), wood));
  g.add(solid(join(POLES.flatMap((x) => [-1, 0, 1].map((k) => rod(0.05, 0.035, 0.2, x, QUAY + 7.77, POLE_Z + k, 10)))), paint(0x5c7a74, 0.25)));
  g.add(solid(join(POSTS.flatMap((x) => [rod(0.075, 0.05, POST_TOP - QUAY + 0.05, x, QUAY, POST_Z), rod(0.14, 0.12, 0.12, x, QUAY, POST_Z), new THREE.SphereGeometry(0.07, 12, 8).translate(x, POST_TOP + 0.1, POST_Z)])), paint(0x30423c, 0.55, 0.2)));
  // A shed, to have something behind it all.
  const planks = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 }), board = fract(p.x.add(p.z).mul(4));
  planks.colorNode = vec3(0.42, 0.15, 0.115).mul(mix(0.55, 1, smoothstep(0, 0.1, board))).mul(grain);
  g.add(solid(new THREE.BoxGeometry(9, 3.4, 5).translate(9.5, QUAY + 1.7, -15), planks));
  g.add(solid(new THREE.CylinderGeometry(3.35, 3.35, 9.6, 3, 1).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2).scale(1, 0.55, 1).translate(9.5, QUAY + 4.3, -15), paint(0x3a3d42, 0.8)));
  // A davit with a hook over the water.
  g.add(solid(join([rod(0.1, 0.08, 3.1, 10.5, QUAY, -0.8), new THREE.CylinderGeometry(0.05, 0.07, 2.6, 12).rotateX(Math.PI / 2 - 0.25).translate(10.5, QUAY + 3.3, 0.4)]), paint(0xc9a227, 0.5, 0.2)));
  return g;
}

/** A small fishing boat, 9 m, bow to +X, its waterline at 0. */
export function boat(): THREE.Group {
  const g = new THREE.Group(), along = 26, round = 10, pos: number[] = [], index: number[] = [];
  const half = (t: number): number => 1.3 * Math.min(1, (1 - t) * 2.6) ** 0.62 * (0.86 + 0.14 * Math.min(1, t * 4)), sheer = (t: number): number => 0.86 + 0.62 * Math.max(0, t - 0.35) ** 1.7;
  for (let i = 0; i <= along; i++) for (let j = 0; j <= round * 2; j++) {
    const t = i / along, a = ((j / round - 1) * Math.PI) / 2, y = 1 - Math.cos(a) ** 0.55, rake = 0.55 * Math.max(0, t - 0.8) * 5 * y;
    pos.push(-4.5 + t * 8.4 + rake, -0.55 + (sheer(t) + 0.55) * y, Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.7 * half(t));
  }
  const w = round * 2 + 1;
  for (let i = 0; i < along; i++) for (let j = 0; j < w - 1; j++) index.push(i * w + j, i * w + j + 1, (i + 1) * w + j, i * w + j + 1, (i + 1) * w + j + 1, (i + 1) * w + j);
  // The stern, flat across.
  for (let j = 0; j < round; j++) index.push(j, w - 1 - j, j + 1, j + 1, w - 1 - j, w - 2 - j);
  const hull = new THREE.BufferGeometry().setIndex(index);
  hull.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  hull.computeVertexNormals();
  const skin = new THREE.MeshStandardNodeMaterial({ roughness: 0.45, side: THREE.DoubleSide }), y = positionGeometry.y;
  skin.colorNode = mix(mix(vec3(0.36, 0.07, 0.05), vec3(0.9, 0.88, 0.82), step(0.06, y)), vec3(0.08, 0.25, 0.34), step(0.42, y));
  const deckShape = new THREE.Shape(Array.from({ length: 41 }, (_, i) => { const s = i <= 20 ? 1 : -1, t = (i <= 20 ? i : 40 - i) / 20; return new THREE.Vector2(-4.5 + t * 8.4 + 0.4 * Math.max(0, t - 0.8) * 5, s * half(t) * 0.97); }));
  const deck = new THREE.ShapeGeometry(deckShape).rotateX(-Math.PI / 2), dp = deck.getAttribute('position');
  for (let i = 0; i < dp.count; i++) dp.setY(i, sheer(Math.min(1, (dp.getX(i) + 4.5) / 8.8)) - 0.2);
  deck.computeVertexNormals();
  const teak = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, side: THREE.DoubleSide });
  teak.colorNode = vec3(0.45, 0.31, 0.19).mul(mix(0.6, 1, smoothstep(0, 0.12, fract(positionGeometry.z.mul(8)))));
  const [bow, stern] = [CLEATS.bow, CLEATS.stern];
  g.add(solid(hull, skin), solid(deck, teak));
  g.add(solid(join([box(2.1, 1.7, 1.5, -1.5, 1.5, 0, 0.08), box(2.5, 0.09, 1.8, -1.4, 2.4, 0)]), paint(0xe8e2d2, 0.5)));
  g.add(solid(join([box(0.03, 0.5, 1.2, -0.44, 1.85, 0), box(1.5, 0.5, 0.03, -1.5, 1.85, 0.755), box(1.5, 0.5, 0.03, -1.5, 1.85, -0.755)]), paint(0x1c2a33, 0.12)));
  g.add(solid(join([rod(0.055, 0.035, 4.45, CLEATS.mast[0], 0.7, 0), new THREE.CylinderGeometry(0.03, 0.03, 2.4, 10).rotateZ(Math.PI / 2 - 0.12).translate(1.5, 1.9, 0)]), paint(0xa87a45, 0.6)));
  g.add(solid(join([bow, stern, [bow[0], bow[1], -bow[2]], [stern[0], stern[1], -stern[2]]].flatMap(([x, y, z]) => [box(0.26, 0.05, 0.06, x, y, z, 0.02), box(0.07, 0.09, 0.05, x, y - 0.05, z, 0.01)])), paint(0x9aa0a4, 0.3, 0.8)));
  return g;
}


/** About the middle of its box, 0.45 m over its wheels' feet. */
export function tractor(): THREE.Group {
  const g = new THREE.Group(), wheel = (r: number, w: number, x: number, z: number): THREE.BufferGeometry => new THREE.TorusGeometry(r * 0.72, r * 0.28, 12, 28).scale(1, 1, w / (r * 0.56)).translate(x, r - 0.45, z);
  g.add(solid(join([box(1.35, 0.55, 0.62, 0.55, 0.38, 0, 0.12), box(0.9, 0.3, 0.9, -0.62, 0.32, 0, 0.08), box(0.5, 0.06, 1.42, -0.72, 0.68, 0, 0.03)]), paint(0x2f6b3c, 0.4)));
  g.add(solid(join([wheel(0.55, 0.3, -0.7, 0.66), wheel(0.55, 0.3, -0.7, -0.66), wheel(0.32, 0.2, 0.85, 0.5), wheel(0.32, 0.2, 0.85, -0.5), box(0.4, 0.34, 0.42, -0.72, 0.75, 0, 0.06), box(2.2, 0.16, 0.3, 0, 0, 0)]), paint(0x191a1b, 0.85)));
  g.add(solid(join([rod(0.03, 0.03, 0.6, 0.75, 0.6, 0.2, 10), new THREE.TorusGeometry(0.17, 0.02, 8, 22).rotateY(Math.PI / 2 - 0.5).translate(-0.25, 0.92, 0), box(0.2, 0.05, 0.1, -1.2, -0.2, 0)]), paint(0x3d4144, 0.4, 0.6)));
  return g;
}
export function crate(): THREE.Group {
  const g = new THREE.Group(), [w, h, d] = CRATE.size, wood = new THREE.MeshStandardNodeMaterial({ roughness: 0.85 }), q = positionGeometry;
  wood.colorNode = vec3(0.56, 0.4, 0.24).mul(mix(0.5, 1, smoothstep(0, 0.06, fract(q.y.mul(5))))).mul(mx_noise_float(vec3(q.x.mul(3), q.y.mul(30), q.z.mul(3))).mul(0.2).add(1));
  const edge = 0.1, bars: THREE.BufferGeometry[] = [];
  for (const y of [-1, 1]) for (const z of [-1, 1]) bars.push(box(w + 0.03, edge, edge, 0, (y * (h - edge)) / 2, (z * (d - edge + 0.03)) / 2, 0.01), box(edge, edge, d + 0.03, (z * (w - edge + 0.03)) / 2, (y * (h - edge)) / 2, 0, 0.01), box(edge, h, edge, (y * (w - edge + 0.03)) / 2, 0, (z * (d - edge + 0.03)) / 2, 0.01));
  g.add(solid(new THREE.BoxGeometry(w - 0.06, h - 0.02, d - 0.06), wood), solid(join(bars), paint(0x7a5836, 0.85)), solid(new THREE.TorusGeometry(0.07, 0.016, 8, 20).translate(...CRATE.ring), paint(0x9aa0a4, 0.3, 0.8)));
  return g;
}
