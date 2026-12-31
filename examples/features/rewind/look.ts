/** What one sees of the crossing: the cars' pieces with their dents, all the loose things, and sparks, glass and dust by how long ago a blow was. */
import * as THREE from 'three/webgpu';
import { dot, abs, atan, attribute, float, floor, fract, hash, instanceIndex, max, min, mix, mx_noise_float, normalWorld, positionGeometry, positionLocal, positionWorld, smoothstep, step, uniformArray, uv, vec2, vec3 } from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import type { RewindMark } from 'fresnel-engine/experimental';
import { buildTrafficArchetype, FLEET_BY_ID } from '../../night-drive/vehicles/trafficFleet';
import { BOXES, HULLS, SIZES, type Blow, type Crash, type PieceName, type Thing } from './crash';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const SUN = new THREE.Vector3(-0.62, 0.36, 0.5).normalize();

/** Low evening sun over a crossing. */
export function place(scene: THREE.Scene, renderer: THREE.WebGPURenderer, shadow: number): void {
  const sky = (glow: number): THREE.MeshBasicNodeMaterial => {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false }), d: N = positionGeometry.normalize(), near: N = max(0, d.dot(vec3(SUN.x, SUN.y, SUN.z)));
    m.colorNode = mix(mix(vec3(0.98, 0.66, 0.42), vec3(0.72, 0.66, 0.68), smoothstep(-0.02, 0.2, d.y)), vec3(0.2, 0.33, 0.55), smoothstep(0.12, 0.85, d.y)).mul(mix(0.5, 1, smoothstep(-0.5, 0, d.y))).add(vec3(1, 0.72, 0.4).mul(near.pow(220).mul(glow).add(near.pow(7).mul(0.28))));
    return m;
  };
  const dome = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 20), sky(2)), room = new THREE.Scene(), pmrem = new THREE.PMREMGenerator(renderer);
  dome.frustumCulled = false;
  room.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), sky(10)));
  scene.environment = pmrem.fromScene(room, 0.03).texture;
  scene.environmentIntensity = 0.62;
  pmrem.dispose();
  scene.fog = new THREE.Fog(0xd9a883, 45, 190);
  const sun = new THREE.DirectionalLight(0xffc993, 4.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadow, shadow);
  Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 110 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  sun.position.copy(SUN).multiplyScalar(55).add(new THREE.Vector3(4, 0, 2));
  sun.target.position.set(4, 0, 2);
  scene.add(dome, sun, sun.target);

  // The road: worn tar, a line down each street, stripes to walk over.
  const road = new THREE.MeshStandardNodeMaterial({ roughness: 0.86 }), at: N = positionWorld.xz, a: N = abs(at), grain: N = mx_noise_float(positionWorld.mul(vec3(26, 1, 26))).mul(0.09).add(mx_noise_float(positionWorld.mul(0.7)).mul(0.1)).add(1);
  const line = (side: N, along: N): N => step(abs(side), 0.07).mul(step(fract(along.div(4)), 0.5)).mul(step(8.6, abs(along)));
  const walk = (side: N, along: N): N => step(abs(abs(along).sub(7.4)), 0.95).mul(step(fract(side.div(1.1).add(0.25)), 0.5)).mul(step(abs(side), 5.6));
  const white: N = min(1, line(at.x, at.y).add(line(at.y, at.x)).add(walk(at.x, at.y)).add(walk(at.y, at.x))).mul(smoothstep(-0.5, 0.05, mx_noise_float(positionWorld.mul(5))).mul(0.5).add(0.45));
  road.colorNode = mix(vec3(0.062, 0.062, 0.068).mul(grain), vec3(0.62, 0.6, 0.55), white);
  road.roughnessNode = mix(float(0.88), float(0.6), white);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(320, 320).rotateX(-Math.PI / 2), road);
  ground.receiveShadow = true;
  scene.add(ground);
  const slabs = new THREE.MeshStandardNodeMaterial({ roughness: 0.92 }), t: N = fract(at.div(1.2));
  slabs.colorNode = vec3(0.4, 0.37, 0.34).mul(mix(0.55, 1, smoothstep(0.004, 0.02, min(min(t.x, float(1).sub(t.x)), min(t.y, float(1).sub(t.y)))))).mul(hash(dot(at.div(1.2).floor(), vec2(3, 57)).add(900)).mul(0.14).add(0.9)).mul(grain);
  const houses = [0xa8583f, 0xc9a878, 0x6d7c86, 0x8f4a44], corners = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
  corners.forEach(([x, z], i) => {
    const pavement = new THREE.Mesh(new RoundedBoxGeometry(40, 0.28, 40, 2, 0.05), slabs), h = 11 + ((i * 5) % 4) * 2.4;
    pavement.position.set(x * 26, 0, z * 26);
    pavement.receiveShadow = true;
    const wall = new THREE.MeshStandardNodeMaterial({ roughness: 0.85 }), p: N = positionWorld, side: N = mix(p.x, p.z, step(0.5, abs(normalWorld.x))), cell: N = vec2(side.div(2.5), p.y.sub(0.14).div(3.2)), c: N = fract(cell), front: N = step(abs(normalWorld.y), 0.5);
    const glass: N = step(0.24, c.x).mul(step(c.x, 0.76)).mul(step(0.24, c.y)).mul(step(c.y, 0.8)).mul(front), shop: N = step(p.y, 3.34).mul(front), sill: N = step(0.19, c.y).mul(step(c.y, 0.24)).mul(step(0.2, c.x)).mul(step(c.x, 0.8)).mul(front), base = new THREE.Color(houses[i]), lit: N = step(0.62, hash(dot(cell.floor(), vec2(17, 131)).add(500 + i * 77)));
    const bricks: N = smoothstep(0.02, 0.08, fract(p.y.mul(7))).mul(0.12).add(0.9);
    wall.colorNode = mix(mix(vec3(base.r, base.g, base.b).mul(bricks), vec3(0.75, 0.7, 0.62), sill), vec3(0.03, 0.035, 0.045), glass);
    wall.roughnessNode = mix(float(0.88), float(0.12), glass);
    wall.emissiveNode = vec3(1, 0.62, 0.3).mul(glass).mul(lit).mul(mix(float(0.55), float(1.1), shop));
    const house = new THREE.Mesh(new THREE.BoxGeometry(30, h, 30), wall);
    house.position.set(x * 26.5, h / 2 + 0.1, z * 26.5);
    house.castShadow = house.receiveShadow = true;
    scene.add(pavement, house);
  });
  // An awning over the stall.
  const cloth = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, side: THREE.DoubleSide });
  cloth.colorNode = mix(vec3(0.72, 0.09, 0.07), vec3(0.85, 0.8, 0.7), step(0.5, fract(positionWorld.x.mul(1.25))));
  const awning = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 2).rotateX(-Math.PI / 2 + 0.34), cloth);
  awning.position.set(10.2, 3.05, 10.6);
  awning.castShadow = true;
  scene.add(awning);
}

const DENTS = 6;
/** The model of one car, cut into its pieces along the parts it is made of. */
function cut(id: 'coupe' | 'sedan', paint: number): Map<PieceName, THREE.BufferGeometry> {
  const g = buildTrafficArchetype({ ...FLEET_BY_ID.get(id)!, paintHex: paint }, 'near'), p = g.getAttribute('position').array as Float32Array, nrm = g.getAttribute('normal').array as Float32Array, col = g.getAttribute('color').array as Float32Array, ix = g.index!.array, n = p.length / 3;
  const weld = new Map<string, number>(), up = Int32Array.from({ length: n }, (_, i) => i), root = (i: number): number => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < n; i++) { const k = `${Math.round(p[i * 3] * 2000)},${Math.round(p[i * 3 + 1] * 2000)},${Math.round(p[i * 3 + 2] * 2000)}`, had = weld.get(k); if (had === undefined) weld.set(k, i); else up[root(i)] = root(had); }
  for (let t = 0; t < ix.length; t += 3) { const a = root(ix[t]); up[root(ix[t + 1])] = a; up[root(ix[t + 2])] = root(a); }
  const boxes = new Map<number, number[]>();
  for (let i = 0; i < n; i++) { const r = root(i); let b = boxes.get(r); if (!b) boxes.set(r, (b = [9, 9, 9, -9, -9, -9])); for (let k = 0; k < 3; k++) { b[k] = Math.min(b[k], p[i * 3 + k]); b[k + 3] = Math.max(b[k + 3], p[i * 3 + k]); } }
  const pieceOf = new Map<number, PieceName>();
  for (const [r, b] of boxes) {
    const cx = (b[0] + b[3]) / 2, cz = (b[2] + b[5]) / 2, tall = b[4] - b[1];
    let name: PieceName = 'body';
    // What is round, beside the car and as high as a wheel turns with it; the arches over it don't.
    if (Math.abs(cx) > 0.6 && b[4] < 0.72 && b[5] - b[2] < 0.72 && Math.abs(b[5] - b[2] - tall) < 0.06) name = `wheel${(cz > 0 ? 0 : 2) + (cx > 0 ? 0 : 1)}` as PieceName;
    else for (const [k, [lo, hi]] of Object.entries(BOXES)) if (b.every((v, i) => (i < 3 ? v >= lo[i] - 0.03 : v <= hi[i - 3] + 0.03))) { name = k as PieceName; break; }
    pieceOf.set(r, name);
  }
  const out = new Map<PieceName, { p: number[]; n: number[]; c: number[] }>();
  for (let t = 0; t < ix.length; t++) { const i = ix[t], name = pieceOf.get(root(i))!; let o = out.get(name); if (!o) out.set(name, (o = { p: [], n: [], c: [] })); for (let k = 0; k < 3; k++) { o.p.push(p[i * 3 + k]); o.n.push(nrm[i * 3 + k]); o.c.push(col[i * 3 + k]); } }
  g.dispose();
  return new Map([...out].map(([name, o]) => { const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(o.p, 3)); q.setAttribute('normal', new THREE.Float32BufferAttribute(o.n, 3)); q.setAttribute('color', new THREE.Float32BufferAttribute(o.c, 3)); return [name, q]; }));
}

const COLORS: Record<Thing['kind'], readonly [number, number]> = { crate: [0x9a6b3c, 0xb98a52], melon: [0x2f6b2a, 0x6d9a35], barrel: [0x24507a, 0xa8461f], brick: [0x8e3f2b, 0xb0583c], cone: [0xe8561c, 0xe8561c], bin: [0x2f4a3a, 0x2f4a3a] };

export class Look {
  readonly group = new THREE.Group();
  private readonly cars: { pieces: { mesh: THREE.Mesh; id: number; offset: THREE.Vector3 }[]; dents: THREE.Vector4[]; ways: THREE.Vector4[] }[];
  private readonly lots: { mesh: THREE.InstancedMesh; things: Thing[] }[] = [];
  private readonly sparks: THREE.InstancedMesh;
  private readonly glass: THREE.InstancedMesh;
  private readonly dust: THREE.InstancedMesh;
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Vector3(1, 1, 1);

  constructor(private readonly crash: Crash, small: boolean) {
    this.cars = (['coupe', 'sedan'] as const).map((id, i) => {
      const dents = Array.from({ length: DENTS }, () => new THREE.Vector4(0, -99, 0, 0)), ways = Array.from({ length: DENTS }, () => new THREE.Vector4()), dn: N = uniformArray(dents), wn: N = uniformArray(ways);
      const paint = new THREE.MeshPhysicalNodeMaterial({ vertexColors: true, metalness: 0.35, roughness: 0.36, clearcoat: small ? 0 : 0.8, clearcoatRoughness: 0.12, side: THREE.DoubleSide });
      // Pressed in around each blow, in creases: more in the middle, none half a car away.
      const place0: N = attribute('own', 'vec3'), crease: N = mx_noise_float(place0.mul(5.5)).mul(0.55).add(mx_noise_float(place0.mul(13)).mul(0.25)).add(1);
      let to: N = positionLocal, bent: N = float(0);
      for (let k = 0; k < DENTS; k++) { const d: N = place0.sub(dn.element(k).xyz), near: N = float(1).sub(d.length().div(wn.element(k).w.max(0.01))).clamp(0, 1), much: N = near.mul(near).mul(dn.element(k).w); to = to.add(wn.element(k).xyz.mul(much).mul(crease)); bent = max(bent, much); }
      paint.positionNode = to;
      paint.roughnessNode = mix(float(0.36), float(0.72), smoothstep(0.02, 0.2, bent));
      paint.colorNode = attribute('color', 'vec3').mul(mix(float(1), float(0.45), smoothstep(0.05, 0.3, bent).mul(smoothstep(-0.1, 0.4, mx_noise_float(place0.mul(9))))));
      const pieces = [...cut(id, i ? 0xd8d3c6 : 0xa3180f)].map(([name, g]) => {
        const own = crash.cars[i], id2 = own.pieces.get(name)!, offset = new THREE.Vector3(0, 0.52, 0);
        if (name.startsWith('wheel')) { const w = own.wheels[+name[5]]; offset.set(w.x, w.r, w.z); }
        else if (name !== 'body') { const [lo, hi] = BOXES[name as keyof typeof BOXES], flat = name === 'hood' || name === 'trunk'; offset.set(0, flat ? 0.82 : (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2); }
        g.setAttribute('own', g.getAttribute('position').clone());
        g.translate(-offset.x, -offset.y, -offset.z);
        const mesh = new THREE.Mesh(g, paint);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        this.group.add(mesh);
        return { mesh, id: id2, offset };
      });
      return { pieces, dents, ways };
    });
    const hull = (points: readonly number[]): THREE.BufferGeometry => { const v: THREE.Vector3[] = []; for (let i = 0; i < points.length; i += 3) v.push(new THREE.Vector3(points[i], points[i + 1], points[i + 2])); return new ConvexGeometry(v); };
    const box = (s: readonly [number, number, number], r: number): THREE.BufferGeometry => new RoundedBoxGeometry(s[0], s[1], s[2], 2, r);
    const make: Record<Thing['kind'], () => [THREE.BufferGeometry, THREE.MeshStandardNodeMaterial]> = {
      crate: () => { const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.82 }), u: N = uv(), b: N = fract(u.y.mul(4)); m.colorNode = vec3(1).mul(mix(0.35, 1, smoothstep(0.03, 0.12, min(b, float(1).sub(b))))).mul(mx_noise_float(vec3(u.x.mul(4), u.y.mul(40), 1)).mul(0.2).add(0.95)); return [box(SIZES.crate, 0.015), m]; },
      melon: () => { const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.35 }), a: N = positionGeometry; m.colorNode = vec3(1).mul(mix(0.45, 1.2, smoothstep(-0.3, 0.3, atan(a.x, a.z).mul(9).add(mx_noise_float(a.mul(30))).sin()))); return [new THREE.SphereGeometry(0.15, 20, 14), m]; },
      barrel: () => { const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.45, metalness: 0.6 }); m.colorNode = vec3(1).mul(mix(0.5, 1, smoothstep(0.01, 0.03, abs(abs(positionGeometry.y).sub(0.16))))); return [hull(HULLS.barrel), m]; },
      brick: () => [box(SIZES.brick, 0.012), new THREE.MeshStandardNodeMaterial({ roughness: 0.93 })],
      cone: () => { const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.6 }); m.colorNode = mix(vec3(1), vec3(1.1, 2.6, 6), step(abs(positionGeometry.y.sub(0.02)), 0.075)); return [hull(HULLS.cone), m]; },
      bin: () => [hull(HULLS.bin), new THREE.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0.2 })],
    };
    for (const kind of Object.keys(make) as Thing['kind'][]) {
      const things = crash.things.filter((t) => t.kind === kind), [g, m] = make[kind](), mesh = new THREE.InstancedMesh(g, m, things.length), a = new THREE.Color(COLORS[kind][0]), b = new THREE.Color(COLORS[kind][1]), c = new THREE.Color();
      things.forEach((t, i) => mesh.setColorAt(i, c.copy(a).lerp(b, t.tone)));
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.lots.push({ mesh, things });
      this.group.add(mesh);
    }
    const bits = (g: THREE.BufferGeometry, m: THREE.Material, most: number): THREE.InstancedMesh => { const o = new THREE.InstancedMesh(g, m, most); o.count = 0; o.frustumCulled = false; this.group.add(o); return o; };
    const hot = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(6, 2.6, 0.7), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.sparks = bits(new THREE.BoxGeometry(0.012, 0.012, 1), hot, small ? 240 : 700);
    this.glass = bits(new THREE.TetrahedronGeometry(0.035), new THREE.MeshStandardNodeMaterial({ color: 0xcfe6ea, roughness: 0.08, metalness: 0.3 }), small ? 240 : 900);
    const puff = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false }), u: N = uv().sub(0.5).length().mul(2);
    puff.colorNode = vec3(0.62, 0.5, 0.42);
    puff.opacityNode = smoothstep(1, 0.1, u).mul(attribute('see', 'float')).mul(mx_noise_float(vec3(uv().mul(4), float(instanceIndex))).mul(0.5).add(0.8));
    this.dust = bits(new THREE.PlaneGeometry(1, 1), puff, small ? 60 : 160);
    this.dust.geometry.setAttribute('see', new THREE.InstancedBufferAttribute(new Float32Array(small ? 60 : 160), 1));
    this.dust.renderOrder = 3;
  }

  /** Everything where the world has it, and what blows did as long after them as it is. */
  draw(time: number, camera: THREE.Camera): void {
    const { crash: { world, time: tape }, p, q, m, s } = this;
    for (const c of this.cars) for (const o of c.pieces) { world.pose(o.id, o.mesh.position, o.mesh.quaternion); }
    s.setScalar(1);
    for (const { mesh, things } of this.lots) { things.forEach((t, i) => { world.pose(t.id, p, q); mesh.setMatrixAt(i, m.compose(p, q, s)); }); mesh.instanceMatrix.needsUpdate = true; }
    // The hardest blows on each car dent it, in the seventh of a second they take.
    this.cars.forEach((c, i) => {
      const own = tape.marks.filter((b) => b.what.car === i && b.time <= time).sort((a, b) => b.what.power - a.what.power).slice(0, DENTS);
      for (let k = 0; k < DENTS; k++) {
        const b = own[k], much = b ? Math.min(1, (time - b.time) / 0.14) * (0.12 + 0.34 * b.what.power) : 0;
        c.dents[k].set(...(b?.what.at ?? [0, -99, 0]), much);
        c.ways[k].set(...(b?.what.into ?? [0, 0, 0]), 0.55 + 0.75 * (b?.what.power ?? 0));
      }
    });
    this.bits(time, camera, tape.marks);
  }

  private bits(time: number, camera: THREE.Camera, marks: readonly RewindMark<Blow>[]): void {
    const { p, q, m, s, sparks, glass, dust } = this, to = new THREE.Vector3(), ahead = new THREE.Vector3(0, 0, 1), see = dust.geometry.getAttribute('see') as THREE.InstancedBufferAttribute;
    let a = 0, b = 0, d = 0;
    for (let i = marks.length - 1; i >= 0; i--) {
      const { time: was, what: w } = marks[i], age = time - was;
      if (age < 0) continue;
      const r = (k: number): number => { const v = Math.sin((w.seed + 1) * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
      const metal = w.car >= 0;
      if (metal && age < 1.1) for (let k = 0; k < 70 * w.power && a < sparks.instanceMatrix.count; k++) {
        const long = 0.25 + r(k) * 0.8;
        if (age > long) continue;
        const v = 4 + 11 * r(k + 0.3), turn = r(k + 0.6) * Math.PI * 2, rise = r(k + 0.9) * 5.5, vx = Math.cos(turn) * v * 0.6 + w.nx * 3, vz = Math.sin(turn) * v * 0.6 + w.nz * 3, y = w.y + rise * age - 4.9 * age * age;
        p.set(w.x + vx * age, Math.max(0.02, y), w.z + vz * age);
        to.set(vx, y > 0.02 ? rise - 9.8 * age : 0.4, vz);
        const fast = to.length();
        q.setFromUnitVectors(ahead, to.divideScalar(fast));
        sparks.setMatrixAt(a++, m.compose(p, q, s.set(1, 1, 0.035 * fast * (1 - age / long))));
      }
      // Glass flies, bounces once and lies there.
      if (metal && w.power > 0.35) for (let k = 0; k < 110 * w.power && b < glass.instanceMatrix.count; k++) {
        const turn = r(k + 40) * Math.PI * 2, v = 1 + 5.5 * r(k + 41) ** 2, up = 1 + 3.4 * r(k + 42), h = w.y + 0.35 * r(k + 43), land = (up + Math.sqrt(up * up + 19.6 * h)) / 9.8, up2 = 0.28 * Math.abs(up - 9.8 * land), hop = (2 * up2) / 9.8, on = Math.min(age, land) + 0.45 * Math.min(Math.max(0, age - land), hop);
        const y = age < land ? h + up * age - 4.9 * age * age : age < land + hop ? up2 * (age - land) - 4.9 * (age - land) ** 2 : 0;
        const x = w.x + Math.cos(turn) * v * on, z = w.z + Math.sin(turn) * v * on, kerb = Math.abs(x) > 6 && Math.abs(z) > 6 ? 0.14 : 0;
        p.set(x, Math.max(kerb, y) + 0.012, z);
        q.setFromAxisAngle(to.set(r(k + 44) - 0.5, r(k + 45) - 0.5, r(k + 46) - 0.5).normalize(), 9 * r(k + 47) + 16 * on);
        glass.setMatrixAt(b++, m.compose(p, q, s.setScalar(0.4 + r(k + 48))));
      }
      if (age < 2.4) for (let k = 0; k < 14 * w.power && d < see.count; k++) {
        const long = 1.1 + 1.3 * r(k + 60);
        if (age > long) continue;
        const turn = r(k + 61) * Math.PI * 2, out = (0.6 + 2.6 * r(k + 62)) * (1 - Math.exp(-2.4 * age)), f = age / long;
        p.set(w.x + Math.cos(turn) * out, w.y * 0.5 + 0.25 + 0.7 * f, w.z + Math.sin(turn) * out);
        see.setX(d, 0.34 * w.power * Math.min(1, age * 9) * (1 - f) ** 1.6);
        dust.setMatrixAt(d++, m.compose(p, camera.quaternion, s.setScalar(0.7 + 2.3 * Math.sqrt(f))));
      }
    }
    for (const [o, n] of [[sparks, a], [glass, b], [dust, d]] as const) { o.count = n; o.visible = n > 0; o.instanceMatrix.needsUpdate = true; }
    see.needsUpdate = true;
  }
}
