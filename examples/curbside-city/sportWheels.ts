import { crashFrame } from './crashFrame';
import * as THREE from 'three/webgpu';
import type { WheelKey } from '../../src/experimental/roadConditions';
import type { CarBodyPose } from '../../src/vfx/carBody';
import type { SportDrive } from './sportDrive';

interface WheelPart {
  key: WheelKey;
  begin: number;
  end: number;
  hub: THREE.Vector3;
  angle: number;
  offsetY: number;
  camber: number;
}

// Metres of local permanent deformation, measured from the pristine panel.
const creaseAt = 0.08,
  buckleAt = 0.18,
  crushLimit = 0.29;

function faceNormal(
  positions: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  i: number,
  out: THREE.Vector3,
  a: THREE.Vector3,
  b: THREE.Vector3,
) {
  a.fromBufferAttribute(positions, i);
  b.fromBufferAttribute(positions, i + 1).sub(a);
  out.fromBufferAttribute(positions, i + 2).sub(a);
  return out.crossVectors(b, out).normalize();
}

/**
 * buildTaggedArchetypeGeometry emits nonindexed triangles in GLB traversal
 * order. Identify the four authored tyre/rim assemblies once, including child
 * meshes of multi-material nodes. Keep the library geometry and material
 * untouched. Steering still happens in the game's normal vertex shader.
 */
export function attachSportWheels(root: THREE.Object3D, source: THREE.Object3D | undefined, drive: SportDrive) {
  const mesh = root.children[0] as THREE.Mesh;
  if (!source || !mesh?.isMesh || !mesh.geometry.hasAttribute('aWheelPivot')) return null;
  const original = mesh.geometry;
  const positions = original.getAttribute('position');
  const normals = original.getAttribute('normal');
  const parts: WheelPart[] = [];
  const prepacked = original.userData?.wheelParts as
    | { key: WheelKey; hub: [number, number, number]; begin: number; end: number }[]
    | undefined;
  if (prepacked && prepacked.length === 4) {
    for (const p of prepacked) {
      parts.push({
        key: p.key,
        hub: new THREE.Vector3(p.hub[0], p.hub[1], p.hub[2]),
        begin: p.begin,
        end: p.end,
        angle: 0,
        offsetY: 0,
        camber: 0,
      });
    }
  } else {
    let offset = 0;
    const inverse = source.matrixWorld.clone().invert();
    source.traverse((node) => {
      const child = node as THREE.Mesh;
      if (!child.isMesh) return;
      const count = child.geometry.index?.count ?? child.geometry.getAttribute('position').count;
      const owner = /_wheel_[FR][LR]$/.test(node.name) ? node : node.parent;
      if (owner && /_wheel_[FR][LR]$/.test(owner.name)) {
        const key = owner.name.slice(-2).toLowerCase() as WheelKey;
        const hub = new THREE.Vector3().setFromMatrixPosition(owner.matrixWorld).applyMatrix4(inverse);
        const previous = parts.at(-1);
        if (previous && previous.key === key && previous.end === offset) previous.end += count;
        else parts.push({ key, hub, begin: offset, end: offset + count, angle: 0, offsetY: 0, camber: 0 });
      }
      offset += count;
    });
    if (offset !== positions.count) return null;
  }
  if (parts.length !== 4 || new Set(parts.map((p) => p.key)).size !== 4) return null;
  const geometry = original.clone();
  mesh.geometry = geometry;
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
  const norm = geometry.getAttribute('normal') as THREE.BufferAttribute;
  let track = 0,
    wheelbase = 0;
  for (const { key, hub } of parts) {
    drive.wheels[key].radius = Math.max(0.2, hub.y);
    track += hub.x * (key[1] === 'l' ? 0.5 : -0.5);
    wheelbase += hub.z * (key[0] === 'f' ? 0.5 : -0.5);
  }
  drive.fitAxles(Math.abs(wheelbase), Math.abs(track));

  const start = parts[0].begin * 3;
  const length = parts[3].end * 3 - start;
  const wheelRange = { start, count: length };
  const fullRange = { start: 0, count: positions.count * 3 };
  const a = new THREE.Vector3(),
    b = new THREE.Vector3();
  const before = new THREE.Vector3(),
    after = new THREE.Vector3();
  const rotate = new THREE.Quaternion();
  let frame: ReturnType<typeof crashFrame> | undefined;
  let impacts = 0,
    maxCrush = 0;

  function upload(attr: THREE.BufferAttribute, full = false) {
    // A repair/impact can precede multiple wheel updates before a visible draw.
    // Keep full uploads pending until the renderer has consumed the range.
    if (attr.updateRanges[0] !== fullRange) {
      attr.clearUpdateRanges();
      attr.updateRanges.push(full ? fullRange : wheelRange);
    }
    attr.needsUpdate = true;
  }

  return {
    get snapshot() {
      return {
        impacts,
        maxCrush,
        stage: maxCrush >= buckleAt ? 3 : maxCrush >= creaseAt ? 2 : maxCrush > 0 ? 1 : 0,
      };
    },
    // Contact in world metres. Use the undeformed triangle positions for the
    // falloff, so repeated strikes deepen the same dent without drifting.
    dent(car: { x: number; z: number; heading: number }, at: { x: number; z: number }, speed: number) {
      if (!(speed > 7)) return;
      const sn = Math.sin(car.heading),
        cs = Math.cos(car.heading);
      const x = (at.x - car.x) * cs - (at.z - car.z) * sn;
      const z = (at.x - car.x) * sn + (at.z - car.z) * cs;
      if (!Number.isFinite(x + z) || (x === 0 && z === 0)) return;
      const depth = Math.min(0.21, (speed - 7) * 0.012);
      const side = Math.abs(x) * Math.abs(wheelbase) > Math.abs(z) * Math.abs(track);
      const dx = side ? Math.sign(x) : 0,
        dz = side ? 0 : Math.sign(z);
      let buckled = false;
      let hit = false,
        part = 0;
      for (let i = 0; i < positions.count; i += 3) {
        if (i === parts[part]?.begin) {
          i = parts[part++].end - 3;
          continue;
        }
        let changed = false;
        for (let j = i; j < i + 3; j++) {
          const px = positions.getX(j),
            py = positions.getY(j),
            pz = positions.getZ(j);
          const q = 1 - ((x - px) ** 2 + (z - pz) ** 2) / 1.69 - Math.max(0, py - 0.7) ** 2;
          if (q <= 0) continue;
          const ox = pos.getX(j),
            oz = pos.getZ(j);
          const old = Math.abs(ox - px) + Math.abs(oz - pz);
          const crush = Math.min(crushLimit, old + depth * q * q);
          const delta = crush - old;
          if (delta < 1e-6) continue;
          // Smooth indentation, a raised crease, then a corrugated fold.
          // The same coordinates always buckle together, including decals.
          const ridge = Math.max(0, crush - creaseAt) * 0.28;
          const fold = Math.max(0, crush - buckleAt) * 0.38 * Math.sin(11 * px + 9 * pz + 4 * py);
          pos.setXYZ(j, ox - dx * delta, py + crush * 0.09 + ridge + fold, oz - dz * delta);
          if (dz && Math.abs(px) < .64 && py < .8 && crush >= buckleAt) buckled = true;
          maxCrush = Math.max(maxCrush, crush);
          changed = hit = true;
        }
        if (!changed) continue;
        // Rotate the original normals with each crumpled triangle, preserving
        // authored smoothing and avoiding a full-mesh normal rebuild.
        faceNormal(positions, i, before, a, b);
        faceNormal(pos, i, after, a, b);
        if (!before.lengthSq() || !after.lengthSq()) continue;
        rotate.setFromUnitVectors(before, after);
        for (let j = i; j < i + 3; j++) {
          a.fromBufferAttribute(normals, j).applyQuaternion(rotate);
          norm.setXYZ(j, a.x, a.y, a.z);
        }
      }
      if (!hit) return;
      impacts++;
      if (buckled) {
        frame ??= crashFrame(root, positions);
        frame.reveal(dz);
      }
      // The closest strut takes a transient kick. Repeated hard corner
      // impacts also shorten its resting length and impart negative camber.
      for (const { key, hub } of parts) {
        const q = Math.max(0, 1 - ((hub.x - x) ** 2 + (hub.z - z) ** 2) / 2.25);
        if (!q) continue;
        const wheel = drive.wheels[key];
        wheel.strut.kick(Math.min(1.7, depth * 11) * q);
        wheel.bend = Math.min(1, wheel.bend + Math.max(0, depth - 0.05) * 4.5 * q);
      }
      upload(pos, true);
      upload(norm, true);
    },
    repair() {
      if (!impacts) return;
      frame?.repair();
      pos.copyArray(positions.array);
      norm.copyArray(normals.array);
      for (const part of parts) part.angle = NaN;
      impacts = maxCrush = 0;
      drive.repairSuspension();
      upload(pos, true);
      upload(norm, true);
    },
    dispose() {
      frame?.dispose();
      mesh.geometry = original;
      geometry.dispose();
      drive.fitAxles();
      drive.repairSuspension();
      for (const { key } of parts) drive.wheels[key].radius = 0.31;
    },
    update(pose: CarBodyPose | null) {
      // On the road cancel chassis tilt at each hub. In flight the wheels
      // instead extend on their springs, independent of the jump trajectory.
      let changed = false;
      for (const part of parts) {
        const { key, hub, begin, end } = part;
        const wheel = drive.wheels[key];
        const offsetY = drive.airborne
          ? wheel.strut.value
          : pose
            ? Math.max(
                -0.14,
                Math.min(
                  0.14,
                  pose.pitch * hub.z - pose.roll * hub.x - Math.min(0.08, pose.lift) + (1 - pose.sy) * hub.y,
                ),
              )
            : 0;
        const camber = Math.sign(hub.x) * (0.35 * wheel.strut.value + 0.11 * wheel.bend);
        if (
          wheel.angle === part.angle &&
          Math.abs(offsetY - part.offsetY) < 1e-5 &&
          Math.abs(camber - part.camber) < 1e-5
        )
          continue;
        changed = true;
        part.angle = wheel.angle;
        part.offsetY = offsetY;
        part.camber = camber;
        const c = Math.cos(wheel.angle),
          s = Math.sin(wheel.angle);
        const cc = Math.cos(camber),
          sc = Math.sin(camber);
        for (let i = begin; i < end; i++) {
          const x = positions.getX(i) - hub.x,
            y = positions.getY(i) - hub.y,
            z = positions.getZ(i) - hub.z;
          const up = c * y - s * z;
          pos.setXYZ(i, hub.x + cc * x - sc * up, hub.y + sc * x + cc * up + offsetY, hub.z + s * y + c * z);
          const nx = normals.getX(i),
            ny = normals.getY(i),
            nz = normals.getZ(i);
          const nup = c * ny - s * nz;
          norm.setXYZ(i, cc * nx - sc * nup, sc * nx + cc * nup, s * ny + c * nz);
        }
      }
      if (changed) {
        upload(pos);
        upload(norm);
      }
    },
  };
}
