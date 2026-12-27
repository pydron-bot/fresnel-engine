/** The lake at dusk: a glowing sky with thin clouds and a far shore, still water that shows it again, and reeds. */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import type { Flock } from 'fresnel-engine/experimental';
import { falconGeometry } from './shapes';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const { attribute, cameraPosition, clamp, dot, exp, float, Fn, length, max, min, mix, normalize, normalWorld, positionGeometry, positionWorld, pow, sin, smoothstep, texture, uniform, varying, vec2, vec3, vec4 } = TSL as N;

const random = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

/** Clouded noise that repeats, in one channel for the shape and one for a finer one. */
export function noiseTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4), roll = random(77), grids = [4, 8, 16, 32, 64].map((n) => ({ n, v: Float32Array.from({ length: n * n }, roll) }));
  const at = (n: number, v: Float32Array, x: number, y: number): number => {
    const i = Math.floor(x), k = Math.floor(y), s = (t: number) => t * t * (3 - 2 * t), a = s(x - i), b = s(y - k), g = (p: number, q: number) => v[(q % n) * n + (p % n)];
    return (g(i, k) * (1 - a) + g(i + 1, k) * a) * (1 - b) + (g(i, k + 1) * (1 - a) + g(i + 1, k + 1) * a) * b;
  };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let a = 0, b = 0;
    grids.forEach(({ n, v }, k) => { const s = at(n, v, (x / size) * n, (y / size) * n); a += s * 0.5 ** (k + 1); if (k > 1) b += s * 0.5 ** (k - 1); });
    data.set([a * 255, (b / 0.875) * 255, 0, 255], (y * size + x) * 4);
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export interface Lake { scene: THREE.Scene; update(time: number): void; falcon: THREE.Mesh; perches: Float32Array; dispose(): void }

/** `far`: how far off the flock is. */
export function buildLake(noise: THREE.Texture, small: boolean, seats: number): Lake {
  const scene = new THREE.Scene(), time: N = uniform(0), n = (at: N): N => texture(noise, at);
  /** What the sky is by direction; the sun went down ahead (−z), a little to the right. */
  const sky = Fn(([d]: N[]) => {
    const h: N = max(d.y, 0).toVar(), flat: N = normalize(vec2(d.x, d.z).add(1e-5)).toVar(), to: N = dot(flat, vec2(0.17, -0.985)).mul(0.5).add(0.5).toVar(), warm: N = pow(to, 3).toVar();
    const zenith: N = mix(vec3(0.022, 0.032, 0.085), vec3(0.05, 0.075, 0.19), to), rose: N = mix(vec3(0.1, 0.09, 0.19), vec3(0.62, 0.2, 0.19), warm), gold: N = mix(vec3(0.2, 0.12, 0.17), vec3(2.1, 0.72, 0.16), warm);
    const c: N = mix(gold, rose, smoothstep(0, 0.2, h)).toVar();
    c.assign(mix(c, mix(rose, vec3(0.2, 0.17, 0.32), 0.65), smoothstep(0.1, 0.34, h)));
    c.assign(mix(c, zenith, smoothstep(0.24, 0.85, h)));
    c.addAssign(vec3(2.4, 0.85, 0.2).mul(exp(h.mul(-26))).mul(pow(to, 40)));
    // Thin clouds in streaks, lit from below.
    const p: N = vec2(d.x, d.z).div(h.add(0.1)).toVar(), a: N = n(p.mul(vec2(0.035, 0.12)).add(vec2(0.13, 0.31))).x, b: N = n(p.mul(vec2(0.13, 0.41)).add(vec2(time.mul(0.0004), 0.7))).y;
    const cloud: N = smoothstep(0.47, 0.78, a.mul(0.72).add(b.mul(0.28))).mul(smoothstep(0.015, 0.09, h)).mul(smoothstep(0.95, 0.3, h)).toVar();
    c.assign(mix(c, mix(vec3(0.13, 0.1, 0.18), vec3(1.7, 0.5, 0.3), warm.mul(smoothstep(0.75, 0.08, h))), cloud.mul(0.6)));
    // The far shore with its trees.
    const way: N = d.x.div(max(0.05, d.z.negate().add(1.0001).mul(0.5).add(0.3))).toVar(), top: N = n(vec2(way.mul(0.21), 0.37)).x.mul(0.02).add(n(vec2(way.mul(2.7), 0.81)).y.mul(0.0085)).sub(0.0015).toVar();
    c.assign(mix(c, mix(vec3(0.035, 0.028, 0.045), gold.mul(0.17), 0.3), smoothstep(top.add(0.0012), top.sub(0.0004), h)));
    return c;
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 32), new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false }));
  (dome.material as THREE.MeshBasicNodeMaterial).colorNode = sky(normalize(positionWorld.sub(cameraPosition)));
  dome.renderOrder = -2;
  scene.add(dome);

  const water = new THREE.Mesh(new THREE.CircleGeometry(1400, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicNodeMaterial({ fog: false }));
  (water.material as THREE.MeshBasicNodeMaterial).colorNode = Fn(() => {
    const p: N = positionWorld.xz, to: N = positionWorld.sub(cameraPosition).toVar(), far: N = length(to).toVar(), v: N = to.div(far).toVar(), calm: N = exp(far.mul(-0.018)).toVar();
    const a: N = n(p.mul(0.045).add(vec2(time.mul(0.006), time.mul(0.004)))), b: N = n(p.mul(vec2(0.021, 0.075)).sub(vec2(time.mul(0.003), time.mul(0.007)))), ruffled: N = smoothstep(0.42, 0.66, n(p.mul(0.0045).add(0.2)).x).toVar();
    const tilt: N = vec2(a.y.sub(0.5), b.y.sub(0.5)).mul(mix(0.035, 0.11, ruffled)).mul(calm.mul(0.85).add(0.15)).toVar(), normal: N = normalize(vec3(tilt.x, 1, tilt.y)).toVar();
    const r: N = v.sub(normal.mul(dot(v, normal).mul(2))).toVar(), up: N = normalize(vec3(r.x, max(r.y, 0.002), r.z)).toVar(), fresnel: N = pow(float(1).sub(max(0, dot(v.negate(), normal))), 4).mul(0.93).add(0.05).toVar();
    // Ruffled water shows more of the sky above, the gold of the horizon less.
    return mix(vec3(0.012, 0.014, 0.022), sky(up), clamp(fresnel, 0, 1)).mul(mix(1, 0.8, ruffled.mul(calm)));
  })();
  water.renderOrder = -1;
  scene.add(water);

  // Reeds: in front on both sides, and beds further out; each once more as the water shows it, in the same draw.
  const roll = random(4242), beds: [number, number, number, number, number][] = [[-7.5, -9, 3.4, 1.3, 0.3], [8.5, -10, 3.6, 1.4, 0.3], [-17, -21, 7, 2, 0.16], [20, -25, 8, 2.4, 0.15], [-44, -58, 21, 4.5, 0.12], [48, -70, 25, 5, 0.12]];
  const each = small ? 260 : 620, count = beds.length * each, data = new Float32Array(count * 2 * 4), more = new Float32Array(count * 2 * 4), perches = new Float32Array(Math.max(1, seats) * 3);
  let i = 0;
  const spot = (b: (typeof beds)[number]): [number, number] => { const a = roll() * Math.PI * 2, r = Math.sqrt(roll()); return [b[0] + Math.cos(a) * r * b[2], b[1] + Math.sin(a) * r * b[3]]; };
  for (const b of beds) for (let k = 0; k < each; k++) {
    const [x, z] = spot(b), high = (1.15 + roll() * 1.35) * (roll() < 0.1 ? 1.2 : 1), bend = (roll() - 0.35) * 0.55, wide = Math.max(0.011, -z * 0.00075) * (0.7 + roll() * 0.6), head = roll() < 0.24 ? 1 : 0, turn = roll();
    for (const m of [0, 1]) { data.set([x, z, high, bend], (i * 2 + m) * 4); more.set([wide, head, turn, m], (i * 2 + m) * 4); }
    i++;
  }
  // Birds sit in the further beds.
  for (let k = 0; k < seats; k++) { const [x, z] = spot(beds[2 + (k % 4)]); perches.set([x, 0.7 + roll() * 1.5, z], k * 3); }
  const reed = new THREE.InstancedBufferGeometry(), corners: number[] = [], index: number[] = [], joints = 6;
  for (let k = 0; k <= joints; k++) corners.push(-1, k / joints, 0, 1, k / joints, 0);
  for (let k = 0; k < joints; k++) index.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
  reed.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
  reed.setIndex(index);
  reed.setAttribute('aReed', new THREE.InstancedBufferAttribute(data, 4));
  reed.setAttribute('aMore', new THREE.InstancedBufferAttribute(more, 4));
  reed.instanceCount = count * 2;
  const reeds = new THREE.Mesh(reed, new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false })), look = reeds.material as THREE.MeshBasicNodeMaterial, high: N = varying(float(0), 'vReedHigh'), dim: N = varying(float(0), 'vReedDim');
  look.positionNode = Fn(() => {
    const a: N = attribute('aReed', 'vec4'), m: N = attribute('aMore', 'vec4'), t: N = positionGeometry.y.toVar(), t2: N = t.mul(t).toVar();
    const wind: N = sin(time.mul(0.9).add(a.x.mul(0.35)).add(a.y.mul(0.2))).mul(0.09).add(sin(time.mul(2.3).add(m.z.mul(40))).mul(0.025)).toVar(), to: N = a.w.add(wind).mul(t2).mul(a.z).toVar();
    // A bulrush has its head near the top; a leaf narrows to a point.
    const leaf: N = float(1).sub(t2.mul(t)).toVar(), rush: N = mix(0.45, 3, smoothstep(0.8, 0.83, t).mul(smoothstep(0.999, 0.96, t))).toVar(), side: N = positionGeometry.x.mul(m.x).mul(mix(leaf, rush, m.y)).toVar();
    const p: N = vec3(a.x.add(side).add(to), t.mul(a.z).mul(float(1).sub(a.w.mul(a.w).mul(t2).mul(0.4))), a.y.add(to.mul(m.z.sub(0.5)))).toVar(), e: N = cameraPosition;
    high.assign(t);
    dim.assign(m.w);
    const under: N = vec3(p.x, p.y.negate(), p.z).toVar(), on: N = mix(e, under, e.y.div(max(1e-3, e.y.add(p.y)))).toVar();
    const shaken: N = on.add(vec3(sin(on.z.mul(5).add(time.mul(1.6))).mul(0.006).mul(length(on.sub(e))).mul(0.4), 0.006, 0));
    return mix(p, shaken, m.w);
  })();
  look.colorNode = Fn(() => mix(vec3(0.012, 0.01, 0.012), vec3(0.075, 0.038, 0.02), high.mul(high)).mul(mix(1, 0.75, dim)))();
  reeds.frustumCulled = false;
  scene.add(reeds);

  const falcon = new THREE.Mesh(falconGeometry(), new THREE.MeshBasicNodeMaterial({ fog: false }));
  (falcon.material as THREE.MeshBasicNodeMaterial).colorNode = mix(vec3(0.012, 0.011, 0.016), vec3(0.16, 0.08, 0.06), max(0, normalWorld.z.negate()).mul(0.5).add(max(0, normalWorld.y.negate()).mul(0.3)));
  falcon.scale.setScalar(2.2);
  falcon.visible = false;
  scene.add(falcon);
  return {
    scene, falcon, perches,
    update(t) { time.value = t; },
    dispose() { for (const m of [dome, water, reeds, falcon]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } },
  };
}

/** How the falcon hunts: high up it waits, then folds its wings, falls through the flock and swings up again. */
export class Hunt {
  private t = -1;
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly at = new THREE.Vector3();
  private readonly was = new THREE.Vector3();
  private readonly curve = new THREE.CubicBezierCurve3();
  private side = 1;
  constructor(private readonly flock: Flock, private readonly hunter: THREE.Object3D, private readonly size: number, private readonly takes: number, private readonly reach: number) {}
  get on(): boolean { return this.t >= 0; }
  start(): void {
    if (this.on) return;
    this.t = 0;
    this.side = -this.side;
    const { home } = this.flock.world, s = this.size;
    this.from.set(home.x + s * 1.9 * this.side, home.y + s * 0.95, home.z - s * 0.2);
    this.to.set(home.x - s * 2.1 * this.side, home.y + s * 0.5, home.z + s * 0.2);
    this.curve.v0.copy(this.from);
    this.curve.v1.set(home.x + s * 0.7 * this.side, home.y + s * 0.35, home.z);
    this.curve.v2.set(home.x - s * 0.7 * this.side, home.y - s * 0.75, home.z);
    this.curve.v3.copy(this.to);
  }
  update(dt: number): void {
    if (!this.on) return;
    this.t += dt / this.takes;
    if (this.t >= 1) {
      this.t = -1;
      this.hunter.visible = false;
      this.flock.threat(1, null);
      return;
    }
    const k = this.t < 0.4 ? this.t * 0.8 + this.t * this.t * 0.55 : 0.408 + (this.t - 0.4) * 0.987;
    this.was.copy(this.curve.getPoint(Math.max(0, k - 0.01)));
    this.at.copy(this.curve.getPoint(Math.min(1, k)));
    this.hunter.visible = true;
    this.hunter.position.copy(this.at);
    this.hunter.lookAt(this.was.sub(this.at).negate().add(this.at));
    this.flock.threat(1, this.at, this.reach);
  }
}
