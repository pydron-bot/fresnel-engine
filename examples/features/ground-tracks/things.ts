/** What moves here: a small open car, a walker with big boots, the dust they raise, and what stands around. */
import * as THREE from 'three/webgpu';
import { attribute, float, positionGeometry, positionLocal, smoothstep, uniform, varying, vec3, cameraWorldMatrix, vec4 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ReactingGround } from '../../../src/webgpu/terrain/reactingGround';
import { centreOf, landHeight, type Kind } from './ground';

/** 1 below `low`, 0 above `high`: a smoothstep whose edges stand the other way round has no defined result. */
const fall = (high: number, low: number, x: any) => float(1).sub(smoothstep(low, high, x)); // eslint-disable-line @typescript-eslint/no-explicit-any

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const paint = (g: THREE.BufferGeometry, hex: number, gain = 1): THREE.BufferGeometry => {
  const out = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex).multiplyScalar(gain);
  out.deleteAttribute('uv');
  const n = out.attributes.position.count, data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) data.set([c.r, c.g, c.b], i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(data, 3));
  return out;
};
const at = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const tube = (points: number[][], r: number, seg = 24) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, 'catmullrom', 0.12), seg, r, 7);

export const WHEEL = { r: 0.44, x: 0.86, front: 1.2, rear: -1.16, half: 0.17 };

/** The car looks along +z. */
export function buildCar(scene: THREE.Scene, small: boolean) {
  const side = new THREE.Shape();
  const line = [[-1.62, 0.02], [-1.7, 0.34], [-1.42, 0.52], [-0.5, 0.5], [-0.42, 0.3], [0.46, 0.3], [0.62, 0.56], [1.42, 0.44], [1.74, 0.28], [1.72, 0.02], [1.3, -0.16], [-1.3, -0.16]];
  line.forEach(([z, y], i) => (i ? side.lineTo(z, y) : side.moveTo(z, y)));
  side.closePath();
  const shell = new THREE.ExtrudeGeometry(side, { depth: 0.98, bevelEnabled: true, bevelSize: 0.09, bevelThickness: 0.1, bevelSegments: small ? 2 : 4, curveSegments: 6 });
  shell.translate(0, 0, -0.49).rotateY(-Math.PI / 2);
  const red = 0xe2451f, cream = 0xfff0d2, dark = 0x23262b, metal = 0xaab2ba;
  const parts = [paint(shell, red)];
  const stripe = at(box(0.3, 0.02, 1.0), 0, 0.605, 1.02, 0.15);
  parts.push(paint(stripe, cream), paint(at(box(0.2, 0.03, 0.6), 0, 0.625, -1.05, 0.0), cream));
  for (const s of [-1, 1]) {
    for (const z of [WHEEL.front, WHEEL.rear]) {
      const arch = new THREE.TorusGeometry(0.56, 0.085, 8, small ? 14 : 22, Math.PI * 0.9);
      arch.scale(1, 1, 2.6).rotateZ(Math.PI * 0.05).rotateY(Math.PI / 2);
      parts.push(paint(at(arch, s * WHEEL.x, 0.02, z), red, 0.9));
      parts.push(paint(at(new THREE.CylinderGeometry(0.035, 0.035, 0.5, 6), s * 0.6, 0, z, 0, 0, Math.PI / 2), metal));
    }
    parts.push(paint(tube([[s * 0.56, 0.42, 0.56], [s * 0.53, 1.12, 0.12], [s * 0.53, 1.16, -0.62], [s * 0.57, 0.46, -1.3]], 0.036), cream));
    parts.push(paint(at(new THREE.CylinderGeometry(0.17, 0.13, 0.12, 18), s * 0.4, 0.36, 1.74, Math.PI / 2), metal));
    parts.push(paint(at(box(0.3, 0.5, 0.12), s * 0.27, 0.62, -0.48, -0.16), 0x5a3a28), paint(at(box(0.3, 0.1, 0.4), s * 0.27, 0.42, -0.26), 0x6d4731));
    parts.push(paint(at(box(0.1, 0.09, 0.9), s * 0.62, 0.02, 0), dark));
  }
  for (const [y, z] of [[1.13, 0.1], [1.17, -0.62]]) parts.push(paint(at(new THREE.CylinderGeometry(0.034, 0.034, 1.06, 7), 0, y, z, 0, 0, Math.PI / 2), cream));
  parts.push(paint(at(box(1.0, 0.3, 0.02), 0, 0.74, 0.44, -0.55), 0x9fc6d2), paint(at(box(1.3, 0.1, 0.12), 0, 0.05, 1.86), metal));
  const spare = new THREE.TorusGeometry(0.3, 0.13, 8, 18);
  parts.push(paint(at(spare, 0, 0.62, -1.72, 0.3), dark));
  parts.push(paint(at(new THREE.TorusGeometry(0.15, 0.022, 6, 16), 0.27, 0.68, 0.16, -0.5), dark));
  const body = new THREE.Mesh(mergeGeometries(parts.map((p) => (p.computeVertexNormals(), p)))!, new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.08 }));
  body.castShadow = body.receiveShadow = true;
  const lampMat = new THREE.MeshBasicNodeMaterial();
  const uLamp = uniform(1), tint: N = attribute('color', 'vec3');
  lampMat.colorNode = tint.mul(uLamp);
  const lamps = new THREE.Mesh(mergeGeometries([
    paint(at(new THREE.SphereGeometry(0.135, 14, 8), -0.4, 0.36, 1.77), 0xffe9bf), paint(at(new THREE.SphereGeometry(0.135, 14, 8), 0.4, 0.36, 1.77), 0xffe9bf),
    paint(at(box(0.16, 0.08, 0.05), -0.42, 0.28, -1.76), 0xff2a18, 0.8), paint(at(box(0.16, 0.08, 0.05), 0.42, 0.28, -1.76), 0xff2a18, 0.8),
  ])!, lampMat);
  body.add(lamps);

  const tread: THREE.BufferGeometry[] = [];
  // Wind profile bottom (-y) to top (+y) and close the inner hub face so LatheGeometry normals face outward (no hollow tires!).
  const rim = [[0.0, -0.1], [0.2, -0.12], [0.26, -0.13], [0.3, -0.17], [0.4, -0.17], [WHEEL.r - 0.02, -0.12], [WHEEL.r - 0.02, 0.12], [0.4, 0.17], [0.3, 0.17], [0.26, 0.15], [0.2, 0.12], [0.0, 0.1]].map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y));
  const tyre = paint(new THREE.LatheGeometry(rim, small ? 20 : 30), 0x1e1f22);
  const c = tyre.attributes.color, p = tyre.attributes.position, hub = new THREE.Color(cream);
  for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i), p.getZ(i)) < 0.27) c.setXYZ(i, hub.r, hub.g, hub.b);
  tread.push(tyre);
  for (let i = 0; i < 18; i++)
    for (const s of [-1, 1]) {
      const a = ((i + (s > 0 ? 0.5 : 0)) / 18) * Math.PI * 2;
      tread.push(paint(box(0.055, 0.15, 0.09).translate(WHEEL.r - 0.01, s * 0.085, 0).rotateY(a), 0x26272b));
    }
  const wheelGeo = mergeGeometries(tread.map((g) => (g.computeVertexNormals(), g)))!.rotateZ(Math.PI / 2);
  const wheels = new THREE.InstancedMesh(wheelGeo, new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85 }), 4);
  wheels.castShadow = true;
  wheels.frustumCulled = false;
  scene.add(body, wheels);

  const st = { x: 0, z: 0, y: 0, yaw: 0, speed: 0, steer: 0, slip: 0, vx: 0, vz: 0, spin: 0, roll: 0, pitch: 0, travelled: 0 };
  const prev = new Float32Array(8);
  let fresh = true;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), qs = new THREE.Quaternion(), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), e = new THREE.Euler(0, 0, 0, 'YXZ');
  const stamp = { shape: 'tire' as const, ax: 0, az: 0, bx: 0, bz: 0, width: 0.17, depth: 1, rim: 0.9, expose: 0.8, phase: 0, slip: 0, wet: 0.2 };
  const wheelAt = (i: number, out: THREE.Vector3) => {
    const lx = i & 1 ? WHEEL.x : -WHEEL.x, lz = i < 2 ? WHEEL.front : WHEEL.rear, s = Math.sin(st.yaw), k = Math.cos(st.yaw);
    return out.set(st.x + lx * k + lz * s, 0, st.z - lx * s + lz * k);
  };
  return {
    state: st, body, wheels, uLamp,
    place(x: number, z: number, yaw: number) {
      Object.assign(st, { x, z, yaw, speed: 0, steer: 0, slip: 0, vx: 0, vz: 0, roll: 0, pitch: 0 });
      fresh = true;
    },
    /** `steer` −1..1, `want` m/s. A car that turns hard at speed slides a little and widens its tracks. */
    drive(dt: number, steer: number, want: number, kind: Kind, tracks: ReactingGround) {
      const grip = kind === 'snow' ? 3.4 : kind === 'mud' ? 4.2 : 6;
      const before = st.speed;
      st.speed += Math.max(-9 * dt, Math.min((kind === 'mud' ? 3.4 : 4.6) * dt, want - st.speed));
      st.steer += (steer - st.steer) * Math.min(1, dt * 7);
      st.yaw += st.steer * 0.62 * st.speed / 2.36 * dt / (1 + st.speed * 0.045);
      const fx = Math.sin(st.yaw) * st.speed, fz = Math.cos(st.yaw) * st.speed, k = 1 - Math.exp(-grip * dt);
      st.vx += (fx - st.vx) * k;
      st.vz += (fz - st.vz) * k;
      st.x += st.vx * dt;
      st.z += st.vz * dt;
      const across = st.vx * Math.cos(st.yaw) - st.vz * Math.sin(st.yaw);
      st.slip = Math.min(1, Math.abs(across) * 0.42);
      st.spin += (st.speed / WHEEL.r) * dt;
      st.travelled += st.speed * dt;
      const a = Math.min(1, dt * 6);
      st.roll += (across * 0.05 - st.steer * st.speed * 0.011 - st.roll) * a;
      st.pitch += (-(st.speed - before) / Math.max(dt, 1e-3) * 0.012 - st.pitch) * a;
      for (let i = 0; i < 4; i++) {
        wheelAt(i, v);
        const o = i * 2;
        if (!fresh && Math.hypot(v.x - prev[o], v.z - prev[o + 1]) < 0.045) continue;
        if (!fresh) {
          stamp.ax = prev[o]; stamp.az = prev[o + 1]; stamp.bx = v.x; stamp.bz = v.z;
          stamp.phase = st.travelled; stamp.slip = st.slip; stamp.depth = i < 2 ? 0.8 : 1; stamp.rim = 0.75 + st.slip * 0.5;
          tracks.stamp(stamp);
        }
        prev[o] = v.x; prev[o + 1] = v.z;
      }
      fresh = false;
    },
    pose(kind: Kind, sink: number) {
      let sum = 0, front = 0, left = 0;
      for (let i = 0; i < 4; i++) {
        wheelAt(i, v);
        v.y = landHeight(kind, v.x, v.z) + WHEEL.r - sink;
        sum += v.y / 4;
        front += i < 2 ? v.y / 2 : -v.y / 2;
        left += i & 1 ? v.y / 2 : -v.y / 2;
        qs.setFromEuler(e.set(st.spin, st.yaw + (i < 2 ? st.steer * 0.5 : 0), 0, 'YXZ'));
        wheels.setMatrixAt(i, m.compose(v, qs, one));
      }
      wheels.instanceMatrix.needsUpdate = true;
      st.y = sum;
      q.setFromEuler(e.set(-Math.atan(front / 2.36) + st.pitch, st.yaw, Math.atan(left / 1.72) + st.roll, 'YXZ'));
      body.position.set(st.x, sum + 0.12 + Math.sin(st.travelled * 2.1) * 0.012, st.z);
      body.quaternion.copy(q);
    },
    wheelAt,
  };
}

/** A small walker. Each boot stays where it was put until the other one has landed. */
export function buildWalker(scene: THREE.Scene, small: boolean) {
  const seg = small ? 12 : 20, blue = 0x2f6d86, cream = 0xf6ead2, dark = 0x2a3038, warm = 0xf0a53a;
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.5 });
  const make = (parts: THREE.BufferGeometry[]) => {
    const mesh = new THREE.Mesh(mergeGeometries(parts)!, mat);
    mesh.castShadow = true;
    scene.add(mesh);
    return mesh;
  };
  const torso = make([
    paint(new THREE.CapsuleGeometry(0.27, 0.26, 6, seg).scale(1, 1, 0.86), cream),
    paint(at(new THREE.CylinderGeometry(0.276, 0.262, 0.14, seg), 0, -0.13, 0).scale(1, 1, 0.88), blue),
    paint(at(box(0.36, 0.42, 0.2), 0, 0.05, -0.29), blue, 0.8), paint(at(box(0.26, 0.1, 0.23), 0, 0.28, -0.29), warm),
    paint(at(new THREE.TorusGeometry(0.2, 0.075, 8, seg), 0, 0.32, 0, Math.PI / 2), warm),
  ]);
  const head = make([
    paint(new THREE.SphereGeometry(0.265, seg, seg - 4).scale(1.08, 0.94, 0.98), cream),
    paint(at(new THREE.SphereGeometry(0.235, seg, seg - 4).scale(1.02, 0.7, 0.62), 0, 0.01, 0.13), 0x10202a),
    paint(at(new THREE.CylinderGeometry(0.012, 0.012, 0.2, 5), 0.13, 0.3, -0.04), dark), paint(at(new THREE.SphereGeometry(0.04, 8, 6), 0.13, 0.41, -0.04), warm),
  ]);
  const eyes = new THREE.Mesh(mergeGeometries([-1, 1].map((s) => at(new THREE.SphereGeometry(0.036, 8, 6).scale(1, 1.4, 0.5), s * 0.085, 0.03, 0.272)))!, new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(0.7, 2.2, 2.4) }));
  head.add(eyes);
  const boot = () => make([
    paint(new THREE.CapsuleGeometry(0.1, 0.17, 5, 10).rotateX(Math.PI / 2).scale(1, 0.78, 1).translate(0, 0.075, 0.05), warm, 0.85),
    paint(at(box(0.19, 0.04, 0.36), 0, 0.012, 0.05), dark), paint(at(new THREE.CylinderGeometry(0.085, 0.095, 0.12, 10), 0, 0.17, -0.04), warm, 0.85),
  ]);
  const boots = [boot(), boot()];
  const limb = (r: number, hex: number) => make([paint(new THREE.CapsuleGeometry(r, 1 - 2 * r, 3, 8), hex)]);
  const limbs = Array.from({ length: 8 }, (_, i) => limb(i < 4 ? 0.055 : 0.045, i % 2 ? cream : dark));
  const hands = [0, 1].map(() => make([paint(new THREE.SphereGeometry(0.07, 8, 6), warm)]));
  const all = [torso, head, ...boots, ...limbs, ...hands];

  const st = { x: 0, z: 0, yaw: 0, speed: 0, y: 0, phase: 0 };
  const planted = [new THREE.Vector3(), new THREE.Vector3()], from = [new THREE.Vector3(), new THREE.Vector3()], foot = [new THREE.Vector3(), new THREE.Vector3()], turned = [0, 0];
  let swing = 0;
  const stamp = { shape: 'foot' as const, ax: 0, az: 0, bx: 0, bz: 0, width: 0.115, depth: 0.95, rim: 0.7, expose: 0.6, phase: 1, slip: 0, wet: 0.1 };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), knee = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), d = new THREE.Vector3();
  const reach = (mesh: THREE.Mesh, p: THREE.Vector3, r: THREE.Vector3) => {
    d.copy(r).sub(p);
    const l = Math.max(0.01, d.length());
    mesh.position.copy(p).addScaledVector(d, 0.5);
    mesh.quaternion.setFromUnitVectors(up, d.divideScalar(l));
    mesh.scale.set(1, l, 1);
  };
  const STEP = 0.5;
  return {
    state: st,
    place(x: number, z: number, yaw: number) {
      Object.assign(st, { x, z, yaw, speed: 0, phase: 0 });
      for (let i = 0; i < 2; i++) {
        const s = i ? 1 : -1;
        planted[i].set(x + Math.cos(yaw) * 0.13 * s, 0, z - Math.sin(yaw) * 0.13 * s);
        from[i].copy(planted[i]);
        foot[i].copy(planted[i]);
        turned[i] = yaw;
      }
    },
    walk(dt: number, targetYaw: number, want: number, tracks: ReactingGround) {
      let turn = (targetYaw - st.yaw) % (Math.PI * 2);
      if (turn > Math.PI) turn -= Math.PI * 2;
      if (turn < -Math.PI) turn += Math.PI * 2;
      st.yaw += turn * Math.min(1, dt * 2.6);
      st.speed += (want - st.speed) * Math.min(1, dt * 4);
      st.x += Math.sin(st.yaw) * st.speed * dt;
      st.z += Math.cos(st.yaw) * st.speed * dt;
      st.phase += (Math.max(st.speed, 0) / STEP) * dt;
      if (st.phase >= 1) {
        // The boot in the air comes down here and leaves its print; the other one lifts.
        st.phase -= Math.floor(st.phase);
        planted[swing].copy(foot[swing]);
        stamp.ax = planted[swing].x; stamp.az = planted[swing].z;
        stamp.bx = stamp.ax + Math.sin(turned[swing]) * 0.2; stamp.bz = stamp.az + Math.cos(turned[swing]) * 0.2;
        stamp.phase = swing ? 1 : -1;
        tracks.stamp(stamp);
        swing ^= 1;
        from[swing].copy(planted[swing]);
      }
      const s = swing ? 1 : -1, ahead = STEP * 0.5 + st.speed * 0.05, k = st.phase, soft = k * k * (3 - 2 * k);
      a.set(st.x + Math.cos(st.yaw) * 0.13 * s + Math.sin(st.yaw) * ahead, 0, st.z - Math.sin(st.yaw) * 0.13 * s + Math.cos(st.yaw) * ahead);
      foot[swing].lerpVectors(from[swing], a, soft);
      foot[swing ^ 1].copy(planted[swing ^ 1]);
      turned[swing] = st.yaw;
    },
    pose(kind: Kind, seconds: number, lookX: number, lookZ: number, sink: number) {
      const going = Math.min(1, st.speed / 0.8), bob = Math.abs(Math.sin(st.phase * Math.PI)) * 0.045 * going;
      const ground = landHeight(kind, st.x, st.z);
      st.y = ground;
      const s = Math.sin(st.yaw), c = Math.cos(st.yaw), sway = (swing ? -1 : 1) * Math.sin(st.phase * Math.PI) * 0.05 * going;
      torso.position.set(st.x + c * sway, ground + 0.86 - sink * 0.6 + bob + Math.sin(seconds * 1.8) * 0.008, st.z - s * sway);
      torso.rotation.set(0.1 * going, st.yaw, -sway * 0.8, 'YXZ');
      head.position.copy(torso.position).add(a.set(s * 0.04, 0.6, c * 0.04));
      let look = (Math.atan2(lookX - st.x, lookZ - st.z) - st.yaw) % (Math.PI * 2);
      if (look > Math.PI) look -= Math.PI * 2;
      if (look < -Math.PI) look += Math.PI * 2;
      look = Math.max(-1.1, Math.min(1.1, look));
      const now = head.rotation.y - st.yaw, near = ((now + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      head.rotation.set(-0.02 + Math.sin(seconds * 1.1) * 0.03, st.yaw + near + (look - near) * 0.06, sway * 0.7, 'YXZ');
      for (let i = 0; i < 2; i++) {
        const sideways = i ? 1 : -1, moving = i === swing, lift = moving ? Math.sin(st.phase * Math.PI) * 0.2 * going : 0;
        const f = foot[i];
        f.y = landHeight(kind, f.x, f.z) + lift - (moving ? 0 : sink);
        boots[i].position.copy(f);
        boots[i].rotation.set(moving ? Math.sin(st.phase * Math.PI) * 0.45 - st.phase * 0.2 : 0, turned[i], 0, 'YXZ');
        // Hip, knee, ankle: the knee bends forward by whatever length is left over.
        a.copy(torso.position).add(b.set(c * 0.12 * sideways, -0.34, -s * 0.12 * sideways));
        b.copy(f).add(knee.set(0, 0.2, 0));
        const span = a.distanceTo(b), spare = Math.sqrt(Math.max(0, 0.27 * 0.27 - (span * span) / 4));
        knee.lerpVectors(a, b, 0.5).add(d.set(s * spare, 0, c * spare));
        reach(limbs[i * 2], a, knee);
        reach(limbs[i * 2 + 1], knee, b);
        // Arms swing against the legs.
        const w = (moving ? 1 : -1) * Math.cos(st.phase * Math.PI) * 0.55 * going;
        a.copy(torso.position).add(b.set(c * 0.29 * sideways, 0.2, -s * 0.29 * sideways));
        knee.copy(a).add(d.set(c * 0.07 * sideways + s * w * 0.2, -0.24, -s * 0.07 * sideways + c * w * 0.2));
        b.copy(knee).add(d.set(s * (w * 0.24 + 0.07), -0.19, c * (w * 0.24 + 0.07)));
        reach(limbs[4 + i * 2], a, knee);
        reach(limbs[5 + i * 2], knee, b);
        hands[i].position.copy(b);
      }
    },
    parts: all.length + 1,
  };
}

/** Loose ground thrown up behind the wheels. All of it is one draw; a grain that has settled is used again. */
export function buildSpray(scene: THREE.Scene, room: number) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.instanceCount = room;
  const place = new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const look = new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('place', place);
  g.setAttribute('look', look);
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const p: N = attribute('place', 'vec4'), l: N = attribute('look', 'vec4');
  const right = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz, high = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz;
  mat.positionNode = p.xyz.add(right.mul(positionLocal.x.mul(p.w))).add(high.mul(positionLocal.y.mul(p.w)));
  const uvAt = varying(positionGeometry.xy), tint: N = varying(l);
  const r = uvAt.length();
  mat.colorNode = vec4(tint.rgb.mul(vec3(1).mul(float(0.86).add(uvAt.y.mul(0.16)))), tint.a.mul(fall(1, 0.15, r)));
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  scene.add(mesh);
  const at = new Float32Array(room * 8); // x y z, vx vy vz, age, life
  const size = new Float32Array(room * 2), strength = new Float32Array(room);
  let next = 0;
  return {
    mesh,
    throwUp(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, from: number, to: number, cr: number, cg: number, cb: number, a: number) {
      const i = next;
      next = (next + 1) % room;
      at.set([x, y, z, vx, vy, vz, 0, life], i * 8);
      size[i * 2] = from;
      size[i * 2 + 1] = to;
      look.array[i * 4] = cr; look.array[i * 4 + 1] = cg; look.array[i * 4 + 2] = cb;
      strength[i] = a;
      look.needsUpdate = true;
    },
    clear() {
      for (let i = 0; i < room; i++) at[i * 8 + 7] = 0;
    },
    update(dt: number, fall: number, drag: number) {
      const keep = Math.exp(-drag * dt);
      for (let i = 0, o = 0; i < room; i++, o += 8) {
        const life = at[o + 7], age = (at[o + 6] += dt);
        if (age >= life) {
          place.array[i * 4 + 3] = 0;
          continue;
        }
        at[o + 4] -= fall * dt;
        for (let k = 0; k < 3; k++) {
          at[o + 3 + k] *= keep;
          at[o + k] += at[o + 3 + k] * dt;
          place.array[i * 4 + k] = at[o + k];
        }
        const t = age / life;
        place.array[i * 4 + 3] = size[i * 2] + (size[i * 2 + 1] - size[i * 2]) * Math.sqrt(t);
        look.array[i * 4 + 3] = strength[i] * Math.min(1, t * 12) * (1 - t) * (1 - t * 0.4);
      }
      place.needsUpdate = look.needsUpdate = true;
    },
  };
}

const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Trees, rocks, reeds and hills round each of the four grounds: one mesh each, one material for all. */
export function buildAround(scene: THREE.Scene, small: boolean) {
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  const make = (kind: Kind): THREE.Mesh => {
    const rnd = random({ snow: 11, sand: 23, mud: 37, grass: 53 }[kind]);
    const pos: number[] = [], col: number[] = [], c = new THREE.Color();
    const face = (a: number[], b: number[], d: number[], hex: number, gain: number) => {
      pos.push(...a, ...b, ...d);
      c.setHex(hex).multiplyScalar(gain);
      for (let i = 0; i < 3; i++) col.push(c.r, c.g, c.b);
    };
    const cone = (x: number, y: number, z: number, r0: number, r1: number, h: number, hex: number, low: number, high: number, sides = 9, rough = 0.22, topHex = hex) => {
      const ring: number[][] = [], top: number[][] = [];
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2 + rnd() * 0.3, k = 1 + (rnd() - 0.5) * 2 * rough;
        ring.push([x + Math.cos(a) * r0 * k, y - rnd() * rough * h * 0.3, z + Math.sin(a) * r0 * k]);
        top.push([x + Math.cos(a) * r1 * k, y + h, z + Math.sin(a) * r1 * k]);
      }
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides, g = low + (high - low) * rnd();
        face(ring[i], top[i], ring[j], hex, g);
        if (r1 > 0.01) face(top[i], top[j], ring[j], topHex, g * 1.12);
      }
    };
    const rock = (x: number, z: number, s: number, hex: number, capped: boolean) => {
      const g = new THREE.IcosahedronGeometry(s, 1), p = g.attributes.position, y = landHeight(kind, x, z);
      const shift = new Map<string, number>();
      for (let i = 0; i < p.count; i++) {
        const key = p.getX(i).toFixed(3) + p.getY(i).toFixed(3) + p.getZ(i).toFixed(3);
        const k = shift.get(key) ?? 0.75 + rnd() * 0.5;
        shift.set(key, k);
        p.setXYZ(i, p.getX(i) * k * 1.25, p.getY(i) * k * 0.8, p.getZ(i) * k);
      }
      const v = (i: number) => [x + p.getX(i), y + p.getY(i) + s * 0.25, z + p.getZ(i)];
      for (let i = 0; i < p.count; i += 3) {
        const a = v(i), b = v(i + 1), d = v(i + 2), ny = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]);
        const up = ny > s * s * 0.24;
        face(a, b, d, capped && up ? 0xeef3fa : hex, capped && up ? 0.92 : 0.8 + rnd() * 0.35);
      }
      g.dispose();
    };
    const cx = centreOf[kind];
    const place = (near: number, far: number): [number, number] => {
      const a = rnd() * Math.PI * 2, r = near + (far - near) * Math.sqrt(rnd());
      return [cx + Math.cos(a) * r, Math.sin(a) * r];
    };
    const trees = small ? 0.55 : 1;
    if (kind === 'snow')
      for (let i = 0; i < 150 * trees; i++) {
        const [x, z] = place(31, 105), y = landHeight(kind, x, z) - 0.2, h = 5 + rnd() * 6.5;
        cone(x, y, z, 0.2, 0.12, h * 0.25, 0x4a3426, 0.8, 1.1, 5, 0.05);
        for (let k = 0; k < 5; k++) cone(x, y + h * (0.1 + k * 0.165), z, h * (0.27 - k * 0.043), h * 0.012, h * 0.3, k % 2 ? 0x2d5240 : 0x264738, 0.75, 1.15, 9, 0.24);
        for (let k = 0; k < 5; k++) cone(x, y + h * (0.215 + k * 0.165), z, h * (0.2 - k * 0.033), 0.001, h * 0.21, 0xeaf1fa, 0.86, 1, 8, 0.3);
      }
    if (kind === 'mud')
      for (let i = 0; i < 135 * trees; i++) {
        const [x, z] = place(27, 95), y = landHeight(kind, x, z) - 0.2, h = 7 + rnd() * 8;
        cone(x, y, z, 0.27, 0.1, h * 0.72, 0x37291f, 0.7, 1.1, 6, 0.08);
        for (let k = 0; k < 5; k++) cone(x, y + h * (0.27 + k * 0.14), z, h * (0.2 - k * 0.031), 0.05, h * 0.23, k % 2 ? 0x31452f : 0x3b5234, 0.7, 1.15, 9, 0.35);
      }
    if (kind === 'grass')
      for (let i = 0; i < 62 * trees; i++) {
        const [x, z] = place(30, 100), y = landHeight(kind, x, z) - 0.2, h = 6 + rnd() * 4, hue = [0x6d8a34, 0x879a3c, 0x55782f, 0xc08a35][Math.floor(rnd() * 4)];
        cone(x, y, z, 0.3, 0.18, h * 0.42, 0x5a4230, 0.8, 1.1, 6, 0.06);
        for (let b = 0; b < 6; b++) {
          const g = new THREE.IcosahedronGeometry(h * (0.2 + rnd() * 0.1), 1), p = g.attributes.position;
          const ox = x + (rnd() - 0.5) * h * 0.46, oy = y + h * (0.48 + rnd() * 0.32), oz = z + (rnd() - 0.5) * h * 0.46;
          for (let k = 0; k < p.count; k += 3) {
            const t = (q: number) => [ox + p.getX(q) * 1.1, oy + p.getY(q) * 0.86, oz + p.getZ(q) * 1.1];
            face(t(k), t(k + 1), t(k + 2), hue, 0.62 + 0.5 * (p.getY(k) / (h * 0.3) * 0.5 + 0.5) + rnd() * 0.1);
          }
          g.dispose();
        }
      }
    if (kind === 'sand') {
      // Palms on the land side, bent over the beach.
      for (let i = 0; i < 40 * trees; i++) {
        const a = Math.PI + rnd() * Math.PI, r = 27 + rnd() * 34, x = cx + Math.cos(a) * r * 1.5, z = Math.sin(a) * r, y = landHeight(kind, x, z) - 0.2, h = 6 + rnd() * 4;
        const lean = 0.8 + rnd() * 1.4, la = Math.PI / 2 + (rnd() - 0.5) * 1.8, tip = [x + Math.cos(la) * lean * 1.6, y + h, z + Math.sin(la) * lean * 1.6];
        for (let k = 0; k < 6; k++) {
          const t = k / 6, u = (k + 1) / 6, w = (q: number) => [x + Math.cos(la) * lean * 1.6 * q * q, y + h * q, z + Math.sin(la) * lean * 1.6 * q * q];
          for (let j = 0; j < 6; j++) {
            const rr = 0.2 - 0.09 * t, p = (o: number[], q: number, m: number) => [o[0] + Math.cos((q / 6) * 6.283) * m, o[1], o[2] + Math.sin((q / 6) * 6.283) * m];
            const g = 0.75 + rnd() * 0.3;
            face(p(w(t), j, rr * 1.15), p(w(u), j, rr), p(w(t), j + 1, rr * 1.15), 0x8a6a4b, g);
            face(p(w(u), j, rr), p(w(u), j + 1, rr), p(w(t), j + 1, rr * 1.15), 0x8a6a4b, g);
          }
        }
        for (let f = 0; f < 11; f++) {
          const fa = (f / 11) * 6.283 + rnd() * 0.4, len = 2.6 + rnd() * 1.1, up = 0.55 + rnd() * 0.5, sx = Math.cos(fa), sz = Math.sin(fa);
          const q = (t: number, w: number) => [tip[0] + sx * len * t - sz * w, tip[1] + up * t * 2 - 2.9 * t * t - Math.abs(w) * 0.5, tip[2] + sz * len * t + sx * w];
          for (let k = 0; k < 4; k++) {
            const t = k / 4, u = (k + 1) / 4, w = 0.38 * Math.sin(Math.PI * (t * 0.85 + 0.15)), o = 0.38 * Math.sin(Math.PI * Math.min(0.99, u * 0.85 + 0.15)), g = 0.8 + rnd() * 0.35;
            for (const s of [-1, 1]) {
              face(q(t, 0), q(u, 0), q(t, s * w), 0x5d7d33, g * (s < 0 ? 1.15 : 0.85));
              face(q(u, 0), q(u, s * o), q(t, s * w), 0x5d7d33, g * (s < 0 ? 1.15 : 0.85));
            }
          }
        }
      }
    }
    for (let i = 0; i < 26; i++) {
      let [x, z] = place(24, 62);
      if (kind === 'sand') z = -Math.abs(z) * 0.8 - 6;
      rock(x, z, 0.4 + rnd() ** 3 * 2, { snow: 0x6d7683, sand: 0x9a7b5d, mud: 0x4c463e, grass: 0x807a6c }[kind], kind === 'snow');
    }
    // Two rows of hills behind everything.
    const hill = { snow: [0x9db0cb, 0xc6d3e6], sand: [0x7c8f6a, 0x9fb0a0], mud: [0x47584a, 0x6a7a74], grass: [0x748a48, 0x93a277] }[kind];
    for (let j = 0; j < 2; j++) {
      const r = 165 + j * 75, hAt = Array.from({ length: 72 }, (_, i) => {
        const a = (i / 72) * Math.PI * 2;
        const sea = kind === 'sand' ? Math.max(0, 1 - Math.max(0, Math.sin(a) + 0.12) * 5) : 1;
        return -8 * (1 - sea) + sea * (14 + j * 17 + 9 * Math.sin(a * 3 + j) + 6 * Math.sin(a * 7 + 2) + rnd() * 5) * (kind === 'snow' ? 1.45 : 1);
      });
      for (let i = 0; i < 72; i++) {
        const p = (k: number, low: boolean) => {
          const a = (k / 72) * Math.PI * 2, w = r + (low ? 0 : 22);
          return [cx + Math.cos(a) * w, low ? -9 : hAt[k % 72], Math.sin(a) * w];
        };
        const g = 0.9 + rnd() * 0.16;
        face(p(i, true), p(i, false), p(i + 1, true), hill[j], g);
        face(p(i, false), p(i + 1, false), p(i + 1, true), hill[j], g * 1.03);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  };
  return { snow: make('snow'), sand: make('sand'), mud: make('mud'), grass: make('grass') } as Record<Kind, THREE.Mesh>;
}
