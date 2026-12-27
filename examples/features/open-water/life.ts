/** What lives in the bay: fish, weed that sways, dolphins. The fish and the weed move in their shaders. */
import * as THREE from 'three/webgpu';
import { attribute, cos, float, Fn, mix, normalize, positionGeometry, pow, sin, smoothstep, uniform, varying, vec3 } from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const random = (seed: number) => (): number => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** The light under water, shared by all that lives there. */
export const uTime = uniform(0);
export const uSunLight = uniform(new THREE.Color(1, 1, 1));
export const uSkyLight = uniform(new THREE.Color(0.3, 0.4, 0.5));

/** A fish 1 long, nose along +z: a slim body and a tail. */
function fishShape(): THREE.BufferGeometry {
  const rings = [[0.5, 0.01, 0.01], [0.34, 0.08, 0.045], [0.12, 0.14, 0.065], [-0.12, 0.12, 0.05], [-0.32, 0.045, 0.02], [-0.4, 0.03, 0.01]], round = 6;
  const p: number[] = [], index: number[] = [];
  for (const [z, h, w] of rings) for (let i = 0; i < round; i++) p.push(Math.sin((i / round) * Math.PI * 2) * w, Math.cos((i / round) * Math.PI * 2) * h, z);
  for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < round; i++) {
    const a = r * round + i, b = r * round + ((i + 1) % round);
    index.push(a, a + round, b, b, a + round, b + round);
  }
  const t = p.length / 3;
  p.push(0, 0, -0.36, 0, 0.13, -0.56, 0, -0.13, -0.56, 0, 0, -0.47);
  index.push(t, t + 1, t + 3, t, t + 3, t + 2, t, t + 3, t + 1, t, t + 2, t + 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export interface School {
  x: number;
  y: number;
  z: number;
  /** Radius of the round they swim, m. */
  round: number;
  count: number;
  length: number;
}

/** Schools of fish, one draw for all. */
export function fish(schools: readonly School[]): THREE.InstancedMesh {
  const total = schools.reduce((n, s) => n + s.count, 0), g = fishShape(), where = new Float32Array(total * 4), how = new Float32Array(total * 4), rand = random(5);
  let i = 0;
  for (const s of schools) for (let k = 0; k < s.count; k++, i++) {
    // Close together along the round, thick in the middle.
    const spread = (rand() + rand() + rand()) / 1.5 - 1;
    where.set([s.x, s.y + spread * s.round * 0.16 + (rand() - 0.5) * 0.5, s.z, s.round * (1 + (rand() - 0.5) * 0.42)], i * 4);
    how.set([(rand() + rand() - 1) * 0.9 + s.x, 0.8 + rand() * 0.12, s.length * (0.75 + rand() * 0.5), rand()], i * 4);
  }
  g.setAttribute('aWhere', new THREE.InstancedBufferAttribute(where, 4));
  g.setAttribute('aHow', new THREE.InstancedBufferAttribute(how, 4));
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  m.name = 'fish';
  m.lights = false;
  const w: N = attribute('aWhere', 'vec4'), h: N = attribute('aHow', 'vec4'), n: N = attribute('normal', 'vec3');
  // Round and round, 0.9 m/s; the round itself wanders.
  const turn: N = h.x.add(uTime.mul(0.9).mul(h.y).div(w.w)).add(sin(uTime.mul(0.23).add(h.w.mul(6))).mul(0.12));
  const ahead: N = vec3(cos(turn), 0, sin(turn).negate()), side: N = vec3(ahead.z, 0, ahead.x.negate());
  const wide: N = w.w.add(sin(uTime.mul(0.31).add(h.x)).mul(0.5));
  const middle: N = vec3(w.x.add(sin(turn).mul(wide)).add(sin(uTime.mul(0.11)).mul(1.5)), w.y.add(sin(turn.mul(2).add(h.w.mul(2))).mul(0.35)), w.z.add(cos(turn).mul(wide).mul(0.7)));
  m.positionNode = Fn(() => {
    const p: N = positionGeometry.mul(h.z);
    // The tail beats, the head hardly.
    const beat: N = sin(uTime.mul(9).mul(h.y).add(h.w.mul(40)).add(positionGeometry.z.mul(5))).mul(smoothstep(0.35, -0.5, positionGeometry.z)).mul(h.z).mul(0.11);
    return middle.add(side.mul(p.x.add(beat))).add(ahead.mul(p.z)).add(vec3(0, p.y, 0));
  })();
  const nx: N = varying(normalize(side.mul(n.x).add(ahead.mul(n.z)).add(vec3(0, n.y, 0))), 'vFishNormal');
  const flash: N = varying(pow(sin(uTime.mul(1.7).add(h.w.mul(50)).add(h.x.mul(9))).mul(0.5).add(0.5), 10), 'vFishFlash');
  m.colorNode = Fn(() => {
    const up: N = nx.y, back: N = vec3(0.09, 0.16, 0.2), belly: N = vec3(0.62, 0.7, 0.72);
    const skin: N = mix(belly, back, smoothstep(-0.1, 0.5, up));
    return skin.mul(uSkyLight.mul(up.mul(0.4).add(0.9)).add(uSunLight.mul(smoothstep(-0.2, 1, up).mul(0.6).add(0.15)))).add(uSunLight.mul(flash).mul(0.35).mul(up.abs().oneMinus()));
  })();
  const mesh = new THREE.InstancedMesh(g, m, total);
  mesh.name = 'fish';
  mesh.frustumCulled = false;
  const one = new THREE.Matrix4();
  for (let k = 0; k < total; k++) mesh.setMatrixAt(k, one);
  return mesh;
}

/** Ribbons of weed standing on the bed, swaying with the swell. */
export function weed(spots: readonly { x: number; y: number; z: number; tall: number }[]): THREE.InstancedMesh {
  const parts = 12, g = new THREE.PlaneGeometry(1, 1, 1, parts).translate(0, 0.5, 0), a = new Float32Array(spots.length * 4), b = new Float32Array(spots.length * 2), rand = random(9);
  spots.forEach((s, i) => {
    a.set([s.x, s.y, s.z, s.tall], i * 4);
    b.set([rand() * 6.283, rand()], i * 2);
  });
  g.setAttribute('aSpot', new THREE.InstancedBufferAttribute(a, 4));
  g.setAttribute('aKind', new THREE.InstancedBufferAttribute(b, 2));
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  m.name = 'weed';
  m.lights = false;
  const s: N = attribute('aSpot', 'vec4'), k: N = attribute('aKind', 'vec2'), up: N = positionGeometry.y;
  const lean: N = up.mul(up).mul(s.w);
  const sway: N = sin(uTime.mul(0.9).sub(up.mul(2.2)).add(s.x.mul(0.35)).add(k.y.mul(1.2)));
  // Narrow at the foot and the tip, with a frilled edge.
  const wide: N = smoothstep(0, 0.12, up).mul(smoothstep(1.02, 0.6, up)).mul(k.y.mul(0.1).add(0.13)).mul(sin(up.mul(38).add(k.y.mul(9))).mul(0.16).add(1));
  const twist: N = k.x.add(up.mul(k.y.sub(0.5).mul(5)));
  m.positionNode = vec3(
    s.x.add(cos(twist).mul(positionGeometry.x).mul(wide)).add(sway.mul(lean).mul(0.2)).add(lean.mul(0.12)),
    s.y.add(up.mul(s.w)).sub(lean.mul(0.06)),
    s.z.add(sin(twist).mul(positionGeometry.x).mul(wide)).add(cos(uTime.mul(0.7).sub(up.mul(1.9)).add(s.z.mul(0.3))).mul(lean).mul(0.13)),
  );
  // Light falls through the blades: green-gold at the tips.
  const v: N = varying(up, 'vWeedUp'), own: N = varying(k.y, 'vWeedKind');
  m.colorNode = mix(vec3(0.035, 0.045, 0.012), mix(vec3(0.2, 0.19, 0.03), vec3(0.32, 0.22, 0.05), own), v).mul(uSkyLight.mul(1.1).add(uSunLight.mul(v.mul(0.9).add(0.12))));
  const mesh = new THREE.InstancedMesh(g, m, spots.length);
  mesh.name = 'weed';
  mesh.frustumCulled = false;
  const one = new THREE.Matrix4();
  for (let i = 0; i < spots.length; i++) mesh.setMatrixAt(i, one);
  void float;
  return mesh;
}

/** Dolphins that keep up with a boat and leap in turn. */
export class Dolphins {
  readonly mesh: THREE.InstancedMesh;
  /** Where each one breaks the surface this frame, going in or out: x, z, or null. */
  readonly splashes: ({ x: number; z: number } | null)[];
  private readonly was: boolean[];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1.25, 1.25, 1.25);
  private readonly out: { x: number; z: number }[];

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, readonly count = 3) {
    this.mesh = new THREE.InstancedMesh(geometry, material, count);
    this.mesh.name = 'dolphins';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.splashes = Array.from({ length: count }, () => null);
    this.out = Array.from({ length: count }, () => ({ x: 0, z: 0 }));
    this.was = Array.from({ length: count }, () => false);
  }

  update(time: number, boat: { x: number; z: number; yaw: number }, heightAt: (x: number, z: number) => number): void {
    const fx = Math.sin(boat.yaw), fz = Math.cos(boat.yaw);
    for (let i = 0; i < this.count; i++) {
      const every = 4.6, t = (time / every + i * 0.29) % 1, up = 0.3;
      // To starboard and ahead, each in its own line; a leap takes a third of the time.
      const side = -(5.2 + i * 1.9), ahead = 2.5 - i * 2.6 + Math.sin(time * 0.4 + i) * 1.2;
      const x = boat.x + fx * ahead + fz * side, z = boat.z + fz * ahead - fx * side, water = heightAt(x, z);
      const air = t < up, k = t / up, arc = air ? 4 * k * (1 - k) : 0, dive = air ? 0 : Math.sin(((t - up) / (1 - up)) * Math.PI);
      this.p.set(x, water - 0.35 + arc * 1.75 - dive * 1.4, z);
      const pitch = air ? (k - 0.5) * 1.75 : -Math.cos(((t - up) / (1 - up)) * Math.PI) * -0.75;
      this.q.setFromEuler(this.e.set(pitch, boat.yaw, 0));
      this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
      this.splashes[i] = null;
      if (air !== this.was[i]) {
        this.was[i] = air;
        this.out[i].x = x;
        this.out[i].z = z;
        this.splashes[i] = this.out[i];
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
