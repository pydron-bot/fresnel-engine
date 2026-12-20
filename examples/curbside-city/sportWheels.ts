import * as THREE from 'three/webgpu';
import type { WheelKey } from '../../src/experimental/roadConditions';
import type { CarBodyPose } from '../../src/vfx/carBody';
import type { SportDrive } from './sportDrive';

interface WheelPart {
  key: WheelKey;
  begin: number;
  end: number;
  hub: THREE.Vector3;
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
      else parts.push({ key, hub, begin: offset, end: offset + count });
    }
    offset += count;
  });
  if (offset !== positions.count || parts.length !== 4 || new Set(parts.map((p) => p.key)).size !== 4) return null;
  const geometry = original.clone();
  mesh.geometry = geometry;
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
  const norm = geometry.getAttribute('normal') as THREE.BufferAttribute;
  for (const { key, hub } of parts) drive.wheels[key].radius = Math.max(0.2, hub.y);
  const start = parts[0].begin * 3;
  const length = parts[3].end * 3 - start;
  let dented = false;
  let uploadBody = false;
  return {
    // Contact in world metres. Fold nearby sheet metal toward the chassis,
    // excluding tyres, and bound repeated impacts against the pristine shape.
    dent(car: { x: number; z: number; heading: number }, at: { x: number; z: number }, speed: number) {
      const sn = Math.sin(car.heading),
        cs = Math.cos(car.heading);
      const x = (at.x - car.x) * cs - (at.z - car.z) * sn;
      const z = (at.x - car.x) * sn + (at.z - car.z) * cs;
      const depth = Math.min(0.24, Math.max(0, speed - 7) * 0.016);
      for (let i = 0; i < positions.count; i++) {
        const px = positions.getX(i),
          pz = positions.getZ(i);
        const q = 1 - ((x - px) ** 2 + (z - pz) ** 2) / 1.69;
        if (q <= 0 || parts.some((part) => i >= part.begin && i < part.end)) continue;
        const crush = depth * q * q;
        const k = Math.min(0.15, Math.abs(pos.getX(i) - px) / Math.max(0.01, Math.abs(px)) + crush * 0.58);
        const m = Math.min(0.14, Math.abs(pos.getZ(i) - pz) / Math.max(0.01, Math.abs(pz)) + crush * 0.49);
        pos.setXYZ(i, px * (1 - k), Math.min(positions.getY(i) + 0.08, pos.getY(i) + crush * 0.24), pz * (1 - m));
      }
      dented = uploadBody = true;
    },
    repair() {
      if (!dented) return;
      pos.copyArray(positions.array);
      dented = false;
      uploadBody = true;
    },
    dispose() {
      mesh.geometry = original;
      geometry.dispose();
    },
    update(pose: CarBodyPose | null) {
      // Keep the hubs planted under body dive/roll. Preserve blast hops and ramp height.
      for (const { key, hub, begin, end } of parts) {
        const angle = drive.wheels[key].angle;
        const c = Math.cos(angle),
          s = Math.sin(angle);
        const offsetY = pose
          ? Math.max(
              -0.14,
              Math.min(
                0.14,
                pose.pitch * hub.z - pose.roll * hub.x - Math.min(0.08, pose.lift) + (1 - pose.sy) * hub.y,
              ),
            )
          : 0;
        for (let i = begin; i < end; i++) {
          const y = positions.getY(i) - hub.y,
            z = positions.getZ(i) - hub.z;
          pos.setY(i, hub.y + c * y - s * z + offsetY);
          pos.setZ(i, hub.z + s * y + c * z);
          const ny = normals.getY(i),
            nz = normals.getZ(i);
          norm.setY(i, c * ny - s * nz);
          norm.setZ(i, s * ny + c * nz);
        }
      }
      for (const attr of [pos, norm]) {
        attr.clearUpdateRanges();
        if (attr === pos && uploadBody) attr.addUpdateRange(0, positions.count * 3);
        else attr.addUpdateRange(start, length);
        attr.needsUpdate = true;
      }
      uploadBody = false;
    },
  };
}
