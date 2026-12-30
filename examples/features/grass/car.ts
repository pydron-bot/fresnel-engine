/**
 * Procedural metallic coupe for the evening meadow grass feature page.
 * Proportions match Curbside's chase-camera reference (~4.45 m long, 1.88 m wide, 1.35 m tall).
 * Forward axis is +Z. Wheels are instanced in exact alignment with `CAR_WHEEL`.
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const CAR_WHEEL = {
  radius: 0.34,
  halfWidth: 0.14,
  x: 0.88,
  frontZ: 1.38,
  rearZ: -1.32,
} as const;

export interface CarState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  steer: number;
  spin: number;
}

export interface MeadowCar {
  readonly group: THREE.Group;
  readonly state: CarState;
  wheelWorld(index: number, out: THREE.Vector3): THREE.Vector3;
  pose(heightAt: (x: number, z: number) => number): void;
  drive(t: number, dt: number, heightAt: (x: number, z: number) => number): void;
}

function norm(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  out.deleteAttribute('uv');
  out.computeVertexNormals();
  return out;
}

function place(g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
  return g;
}

/** Gentle sweeping figure-eight / oval loop across the 72 m meadow. */
export function carPath(t: number, out: { x: number; z: number }): void {
  const w = 0.21;
  out.x = Math.sin(t * w) * 19.5;
  out.z = Math.sin(t * w * 2) * 8.5 + Math.cos(t * w) * 3.0;
}

export function buildMeadowCar(scene: THREE.Scene, small: boolean): MeadowCar {
  const group = new THREE.Group();
  group.name = 'meadow: car';
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  // Side silhouette extruded across width (x in local space after rotateY).
  const side = new THREE.Shape();
  const profile: [number, number][] = [
    [-2.14, 0.22],
    [-2.20, 0.50],
    [-2.02, 0.80],
    [-1.48, 0.88],
    [-0.90, 1.31],
    [0.24, 1.33],
    [0.98, 0.89],
    [1.86, 0.77],
    [2.16, 0.58],
    [2.20, 0.25],
    [1.92, 0.19],
    [-1.88, 0.19],
  ];
  profile.forEach(([z, y], i) => (i ? side.lineTo(z, y) : side.moveTo(z, y)));
  side.closePath();

  const shell = new THREE.ExtrudeGeometry(side, {
    depth: 1.56,
    bevelEnabled: true,
    bevelSize: 0.11,
    bevelThickness: 0.12,
    bevelSegments: small ? 2 : 4,
    curveSegments: 6,
  });
  shell.translate(0, 0, -0.78);
  shell.rotateY(-Math.PI / 2);
  shell.computeVertexNormals();

  const paintMat = new THREE.MeshStandardNodeMaterial({
    color: 0x1d2d3d,
    roughness: 0.22,
    metalness: 0.78,
  });
  const shellMesh = new THREE.Mesh(shell, paintMat);
  shellMesh.castShadow = shellMesh.receiveShadow = true;
  bodyGroup.add(shellMesh);

  // Subtle hood/fender lower cladding + splitter + rear diffuser.
  const trimParts = [
    norm(place(new THREE.BoxGeometry(1.78, 0.08, 4.30), 0, 0.23, 0)),
    norm(place(new THREE.BoxGeometry(1.68, 0.06, 0.24), 0, 0.21, 2.15)),
    norm(place(new THREE.BoxGeometry(1.66, 0.12, 0.18), 0, 0.25, -2.18)),
    // Wheel well dark liners so sunlight does not leak behind tires.
    norm(place(new THREE.BoxGeometry(1.56, 0.42, 0.86), 0, 0.36, CAR_WHEEL.frontZ)),
    norm(place(new THREE.BoxGeometry(1.56, 0.42, 0.86), 0, 0.36, CAR_WHEEL.rearZ)),
  ];
  // Side mirrors.
  for (const s of [-1, 1]) {
    trimParts.push(norm(place(new THREE.BoxGeometry(0.18, 0.09, 0.14), s * 0.96, 0.91, 0.62)));
  }
  const trimMesh = new THREE.Mesh(mergeGeometries(trimParts)!, new THREE.MeshStandardNodeMaterial({ color: 0x181b1f, roughness: 0.75, metalness: 0.2 }));
  trimMesh.castShadow = true;
  bodyGroup.add(trimMesh);

  // Tinted cabin greenhouse wrap (tucked neatly inside tapered cabin sides).
  const glassParts = [
    // Windshield
    norm(place(new THREE.BoxGeometry(1.48, 0.54, 0.04), 0, 1.09, 0.62, -0.92)),
    // Rear window
    norm(place(new THREE.BoxGeometry(1.44, 0.48, 0.04), 0, 1.09, -1.16, 0.98)),
    // Side windows flush with extruded cabin side (zero protruding corners).
    norm(place(new THREE.BoxGeometry(0.03, 0.27, 1.02), 0.892, 1.06, -0.34, 0, 0, 0)),
    norm(place(new THREE.BoxGeometry(0.03, 0.27, 1.02), -0.892, 1.06, -0.34, 0, 0, 0)),
  ];
  const glassMat = new THREE.MeshStandardNodeMaterial({ color: 0x0a131c, roughness: 0.06, metalness: 0.90 });
  bodyGroup.add(new THREE.Mesh(mergeGeometries(glassParts)!, glassMat));

  // Headlights (warm white) and taillights (crimson bar) — slight HDR emissive for evening bloom.
  const headGeo = mergeGeometries([
    norm(place(new THREE.BoxGeometry(0.36, 0.11, 0.08), -0.60, 0.56, 2.22)),
    norm(place(new THREE.BoxGeometry(0.36, 0.11, 0.08), 0.60, 0.56, 2.22)),
  ])!;
  const headMat = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(2.2, 1.85, 1.35) });
  bodyGroup.add(new THREE.Mesh(headGeo, headMat));

  const tailGeo = mergeGeometries([
    norm(place(new THREE.BoxGeometry(0.42, 0.09, 0.07), -0.58, 0.66, -2.23)),
    norm(place(new THREE.BoxGeometry(0.42, 0.09, 0.07), 0.58, 0.66, -2.23)),
    norm(place(new THREE.BoxGeometry(0.76, 0.035, 0.06), 0, 0.66, -2.23)),
  ])!;
  const tailMat = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(2.1, 0.16, 0.08) });
  bodyGroup.add(new THREE.Mesh(tailGeo, tailMat));

  // Wheels: rubber tire + brushed alloy 5-spoke rim.
  const tireGeo = new THREE.CylinderGeometry(CAR_WHEEL.radius, CAR_WHEEL.radius, CAR_WHEEL.halfWidth * 2, small ? 18 : 26);
  tireGeo.rotateZ(Math.PI / 2);
  const rimParts: THREE.BufferGeometry[] = [
    norm(place(new THREE.CylinderGeometry(0.225, 0.225, CAR_WHEEL.halfWidth * 2.04, small ? 14 : 20), 0, 0, 0, 0, 0, Math.PI / 2)),
  ];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    rimParts.push(norm(place(new THREE.BoxGeometry(CAR_WHEEL.halfWidth * 2.12, 0.36, 0.045), 0, 0, 0, a)));
  }
  const tireMat = new THREE.MeshStandardNodeMaterial({ color: 0x16171a, roughness: 0.88, metalness: 0.05 });
  const rimMat = new THREE.MeshStandardNodeMaterial({ color: 0xbac2cb, roughness: 0.26, metalness: 0.92 });
  const rimGeo = mergeGeometries(rimParts)!;

  const wheels: THREE.Group[] = [];
  for (let i = 0; i < 4; i++) {
    const pivot = new THREE.Group();
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, rimMat);
    spin.add(tire, rim);
    pivot.add(spin);
    const sx = i & 1 ? CAR_WHEEL.x : -CAR_WHEEL.x;
    const sz = i < 2 ? CAR_WHEEL.frontZ : CAR_WHEEL.rearZ;
    pivot.position.set(sx, CAR_WHEEL.radius, sz);
    group.add(pivot);
    wheels.push(pivot);
  }

  scene.add(group);

  const state: CarState = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 0, steer: 0, spin: 0 };
  const p0 = { x: 0, z: 0 }, p1 = { x: 0, z: 0 }, p2 = { x: 0, z: 0 };

  const wheelWorld = (index: number, out: THREE.Vector3): THREE.Vector3 => {
    const lx = index & 1 ? CAR_WHEEL.x : -CAR_WHEEL.x;
    const lz = index < 2 ? CAR_WHEEL.frontZ : CAR_WHEEL.rearZ;
    const s = Math.sin(state.yaw), c = Math.cos(state.yaw);
    return out.set(state.x + lx * c + lz * s, 0, state.z - lx * s + lz * c);
  };

  const pose = (heightAt: (x: number, z: number) => number): void => {
    const s = Math.sin(state.yaw), c = Math.cos(state.yaw);
    const hf = heightAt(state.x + s * 1.4, state.z + c * 1.4);
    const hb = heightAt(state.x - s * 1.4, state.z - c * 1.4);
    const hr = heightAt(state.x + c * 0.85, state.z - s * 0.85);
    const hl = heightAt(state.x - c * 0.85, state.z + s * 0.85);
    state.y = (hf + hb + hr + hl) * 0.25;
    state.pitch = Math.atan2(hb - hf, 2.8);
    state.roll = Math.atan2(hl - hr, 1.7);
    group.position.set(state.x, state.y, state.z);
    group.rotation.order = 'YXZ';
    group.rotation.set(state.pitch, state.yaw, state.roll);
    for (let i = 0; i < 4; i++) {
      wheels[i].rotation.y = i < 2 ? state.steer : 0;
      wheels[i].children[0].rotation.x = state.spin;
    }
  };

  const drive = (t: number, dt: number, heightAt: (x: number, z: number) => number): void => {
    const eps = 0.05;
    carPath(t, p0);
    carPath(t + eps, p1);
    carPath(t - eps, p2);
    const dx = p1.x - p0.x, dz = p1.z - p0.z;
    const yaw = Math.atan2(dx, dz);
    const prevYaw = Math.atan2(p0.x - p2.x, p0.z - p2.z);
    let dyaw = yaw - prevYaw;
    dyaw -= Math.round(dyaw / (Math.PI * 2)) * Math.PI * 2;
    state.x = p0.x;
    state.z = p0.z;
    state.yaw = yaw;
    state.speed = Math.hypot(dx, dz) / eps;
    state.steer = THREE.MathUtils.clamp((dyaw / eps) * 0.72, -0.42, 0.42);
    state.spin += (state.speed * dt) / CAR_WHEEL.radius;
    pose(heightAt);
  };

  return { group, state, wheelWorld, pose, drive };
}
