import * as T from 'three/webgpu';
import { CrowdNavigation } from '../../src/ai/crowdNavigation';
import { buildHumanoid, buildHumanoidRig, mergeRigidParts, type HumanoidSlot } from '../../src/assets/humanoid';
import { locomotion } from '../../src/experimental/locomotion';

const planters = [-1.18, 1.18].map((z) => ({ minX: -0.95, maxX: 0.95, minZ: z - 0.25, maxZ: z + 0.25 }));
const barrier = { minX: -0.1, maxX: 0.1, minZ: -0.95, maxZ: 0.95 };
const shirts = [0xb44432, 0x167586, 0xf4b448, 0x4e689e, 0x477e53, 0xda855e];
const skin = [0x9a583c, 0xe3a27a, 0x75402c, 0xe9b991, 0x9b5940, 0xd08965];
function color(slot: HumanoidSlot, i: number) {
  if (slot === 'skin') return skin[i];
  if (slot === 'shirt') return shirts[i];
  if (slot === 'pants') return i % 3 === 0 ? 0x384655 : i % 3 === 1 ? 0x503b32 : 0x405975;
  if (slot === 'hair') return i % 3 === 0 ? 0x261b19 : i % 3 === 1 ? 0x64483c : 0x2e2320;
  if (slot === 'shoes') return i % 2 ? 0xe0d6bb : 0x2b2d32;
  return 0xf5d48b;
}

/** Two-way foot traffic through the East Quay planters. Only exists at the crowd stop. */
export function createBayCrowd(scene: T.Scene, phone: boolean) {
  const group = new T.Group();
  group.name = 'East Quay crossing';
  group.position.set(47, 0, -5.2);
  scene.add(group);
  const count = phone ? 4 : 6;
  const nav = new CrowdNavigation({ minX: -5.3, maxX: 5.3, minZ: -2.95, maxZ: 2.95 }, 0.31);
  nav.setObstacles(planters);
  const material = new T.MeshStandardMaterial({ roughness: 0.84 });
  const cube = new T.BoxGeometry();
  const leaf = new T.IcosahedronGeometry(1, 0);
  const stamp = new T.Object3D();
  const tint = new T.Color();

  // Bake the repeated planter trim, foliage and barrier bars to instance buffers.
  function props(geometry: T.BufferGeometry, capacity: number) {
    const mesh = new T.InstancedMesh(geometry, material, capacity);
    mesh.count = 0;
    mesh.castShadow = !phone;
    mesh.receiveShadow = true;
    group.add(mesh);
    return {
      mesh,
      put(x: number, y: number, z: number, w: number, h: number, d: number, c: number, angle = 0) {
        stamp.position.set(x, y, z);
        stamp.scale.set(w, h, d);
        stamp.rotation.z = angle;
        stamp.updateMatrix();
        mesh.setMatrixAt(mesh.count, stamp.matrix);
        mesh.setColorAt(mesh.count++, tint.setHex(c));
      },
    };
  }
  const trim = props(cube, 40),
    plants = props(leaf, 90),
    gate = props(cube, 24);
  for (const r of planters) {
    const z = (r.minZ + r.maxZ) / 2;
    trim.put(0, 0.22, z, 1.88, 0.42, 0.48, 0x44342f);
    for (let j = 0; j < 4; j++) trim.put(0, 0.08 + j * 0.11, z, 1.9, 0.096, 0.5, j % 2 ? 0xa86036 : 0xb76a3d);
    for (const sign of [-1, 1]) {
      trim.put(sign * 0.74, 0.25, z, 0.065, 0.48, 0.516, 0x364547);
      trim.put(0, 0.47, z + sign * 0.22, 1.9, 0.055, 0.055, 0xd1915d);
    }
    for (let i = 0; i < 9; i++) {
      const x = (i - 4) * 0.19;
      plants.put(x, 0.48, z, 0.19, 0.18, 0.21, 0x345436);
      plants.put(x - 0.03, 0.58, z - 0.06, 0.105, 0.22, 0.12, 0x517e43, -0.48);
      plants.put(x + 0.03, 0.59, z + 0.06, 0.108, 0.19, 0.11, 0x719542, 0.58);
      plants.put(
        x,
        0.75 + 0.065 * Math.cos(i * 2),
        z + 0.08 * Math.sin(i),
        0.07,
        0.06,
        0.08,
        i % 2 ? 0xffb647 : 0xef6845,
      );
    }
  }
  for (const sign of [-1, 1]) {
    gate.put(0, 0.45, sign * 0.84, 0.11, 0.9, 0.11, 0x344348);
    gate.put(0, 0.91, sign * 0.84, 0.14, 0.065, 0.14, 0xffc051);
    for (let j = 0; j < 4; j++) trim.put(sign * (0.48 + j * 0.53), 0.005, 0, 0.26, 0.009, 0.048, 0xffedc5);
  }
  for (const y of [0.33, 0.75]) {
    for (let i = 0; i < 9; i++) gate.put(0, y, (i - 4) * 0.18, 0.13, 0.13, 0.18, i % 2 ? 0xffefd4 : 0xe24f29);
  }
  gate.mesh.visible = false;
  const asset = buildHumanoid('Quay walker', { palette: {}, walkSpeed: 1.2, hair: 'short', wristCuffs: true });
  const clips = ['Idle', 'Walk'].map((name) => asset.clips.find((c) => c.name === name)!);
  const body = asset.parts.filter((part) => part.lod === (phone ? 1 : 0) && part.variant === undefined);
  const clothes = new T.MeshStandardMaterial({ roughness: 0.84, vertexColors: true });
  const walkers = Array.from({ length: count }, (_, i) => {
    const direction = i % 2 ? -1 : 1;
    const z = direction * (i < 2 ? 0.22 : i < 4 ? -0.68 : 1.15);
    const agent = nav.add(
      { x: -direction * (1.9 + Math.floor(i / 2) * 1.28), z },
      { x: direction * 4.7, z },
      1.12 + i * 0.044,
    );
    const rig = buildHumanoidRig(asset.dims);
    const root = new T.Group();
    root.add(rig.root);
    // One skinned draw per walker, its slots' colours painted over the body's baked shade.
    const painted = body.map((part) => {
      const geometry = part.geometry.clone();
      const shade = geometry.getAttribute('color');
      const rgb = new Float32Array(geometry.getAttribute('position').count * 3);
      tint.setHex(color(part.slot, i));
      for (let v = 0; v < rgb.length; v += 3) {
        const k = shade ? shade.getX(v / 3) : 1;
        rgb.set([tint.r * k, tint.g * k, tint.b * k], v);
      }
      geometry.setAttribute('color', new T.BufferAttribute(rgb, 3));
      rig.bones[part.bone].add(new T.Mesh(geometry, clothes));
      return geometry;
    });
    const skin = mergeRigidParts(root);
    for (const geometry of painted) geometry.dispose();
    for (const mesh of skin) {
      mesh.castShadow = !phone;
      mesh.receiveShadow = true;
    }
    group.add(root);
    root.rotation.y = (direction * Math.PI) / 2;
    root.scale.setScalar(0.95 + 0.035 * (i % 3));
    const gait = locomotion(rig.root, clips, [0, 1.2], { blendDuration: 0.12 });
    gait.step(1.2, i * 0.18);
    return { agent, root, rig, gait, direction, z, skin };
  });
  // Fade the contact patches at their edges without a texture lookup. All
  // foot shadows share one draw, including those on the mobile tier.
  const patch = new T.CircleGeometry(1, 18);
  const rgba = new Float32Array(patch.attributes.position.count * 4).fill(1);
  for (let i = 1; i < patch.attributes.position.count; i++) rgba[i * 4 + 3] = 0;
  patch.setAttribute('color', new T.BufferAttribute(rgba, 4));
  const shadow = new T.InstancedMesh(
    patch,
    new T.MeshBasicMaterial({
      color: 0x37271c,
      transparent: true,
      vertexColors: true,
      opacity: 0.42,
      depthWrite: false,
    }),
    2 * count,
  );
  shadow.frustumCulled = false;
  group.add(shadow);

  let closed = false,
    disposed = false;
  function tryGate() {
    if (gate.mesh.visible !== closed && nav.setObstacles(closed ? [...planters, barrier] : planters))
      gate.mesh.visible = closed;
  }
  function update(dt: number) {
    if (disposed || !Number.isFinite(dt) || dt < 0) return;
    dt = Math.min(dt, 0.25);
    nav.update(dt);
    tryGate();
    for (const [i, w] of walkers.entries()) {
      const { agent, root, gait } = w;
      if (agent.status === 'arrived') {
        w.direction *= -1;
        nav.retarget(agent, { x: w.direction * 4.7, z: w.z });
      }
      const speed = Math.hypot(agent.vx, agent.vz);
      if (speed > 0.01) {
        const delta = Math.atan2(agent.vx, agent.vz) - root.rotation.y;
        root.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-12 * dt));
      }
      gait.step(speed, dt * Math.max(1, speed / 1.2));
      root.position.set(agent.x, 0, agent.z);
      root.updateMatrix();
      root.updateWorldMatrix(true, true);
      for (let j = 0; j < 2; j++) {
        const foot = j ? w.rig.bones.footR : w.rig.bones.footL;
        group.worldToLocal(stamp.position.set(0, -0.075, 0.06).applyMatrix4(foot.matrixWorld));
        const size = 1 - T.MathUtils.smoothstep(stamp.position.y, 0, 0.28);
        stamp.position.y = 0.014;
        stamp.rotation.set(-Math.PI / 2, 0, root.rotation.y, 'YXZ');
        stamp.scale.set(0.25 * size, 0.35 * size, 1);
        stamp.updateMatrix();
        shadow.setMatrixAt(i * 2 + j, stamp.matrix);
      }
    }
    shadow.instanceMatrix.needsUpdate = true;
  }
  update(0);
  return {
    update,
    setClosed(value: boolean) {
      if (!disposed) {
        closed = value;
        tryGate();
      }
    },
    report() {
      return {
        closed,
        pending: closed !== gate.mesh.visible,
        agents: count,
        arrivals: nav.arrivals,
        reroutes: nav.reroutes,
        avoiding: nav.agents.filter((a) => a.avoiding).length,
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      scene.remove(group);
      for (const w of walkers) {
        w.gait.dispose();
        for (const mesh of w.skin) {
          mesh.geometry.dispose();
          mesh.skeleton.dispose();
        }
      }
      clothes.dispose();
      for (const { geometry } of asset.parts) geometry.dispose();
      shadow.dispose();
      shadow.material.dispose();
      shadow.geometry.dispose();
      for (const { mesh } of [trim, plants, gate]) mesh.dispose();
      leaf.dispose();
      cube.dispose();
      material.dispose();
    },
  };
}
