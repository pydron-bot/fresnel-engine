/** Masts, posts, an awning's frame, the boat's rigging and a truck, for what waves on them. The quay is the ropes'. */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { QUAY } from '../ropes/places';
import { AWNING, CAB, CARGO, LINE, MASTS, MAST_TOP, MAST_Z, RIG } from './scene';

const join = (list: THREE.BufferGeometry[]): THREE.BufferGeometry => mergeGeometries(list.map((g) => { const f = g.index ? g.toNonIndexed() : g; f.deleteAttribute('uv'); return f; }));
const box = (w: number, h: number, d: number, x: number, y: number, z: number, r = 0.03): THREE.BufferGeometry => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)).translate(x, y, z);
const UP = new THREE.Vector3(0, 1, 0);
/** A round bar from here to there. */
const bar = (a: readonly number[], b: readonly number[], r0: number, r1 = r0, round = 12): THREE.BufferGeometry => {
  const p = new THREE.Vector3(...(a as [number, number, number])), q = new THREE.Vector3(...(b as [number, number, number])), way = q.clone().sub(p), long = way.length();
  return new THREE.CylinderGeometry(r1, r0, long, round).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, way.normalize())).translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
};
const solid = (list: THREE.BufferGeometry[], color: number, roughness = 0.6, metalness = 0): THREE.Mesh => {
  const m = new THREE.Mesh(join(list), new THREE.MeshStandardNodeMaterial({ color, roughness, metalness }));
  m.castShadow = m.receiveShadow = true;
  return m;
};

export function poles(rich: boolean): THREE.Group {
  const g = new THREE.Group(), masts = MASTS.slice(0, rich ? 3 : 1), lines = LINE.z.slice(0, rich ? 2 : 1);
  g.add(solid(masts.flatMap((x) => [bar([x, QUAY, MAST_Z], [x, MAST_TOP, MAST_Z], 0.06, 0.035), new THREE.SphereGeometry(0.075, 14, 10).translate(x, MAST_TOP + 0.05, MAST_Z), bar([x, QUAY, MAST_Z], [x, QUAY + 0.14, MAST_Z], 0.17, 0.13)]), 0xe9e6dc, 0.4));
  g.add(solid(lines.flatMap((z) => LINE.x.flatMap((x) => [bar([x, QUAY, z], [x, LINE.top + 0.1, z], 0.05), bar([x, LINE.top, z - 0.45], [x, LINE.top, z + 0.45], 0.03)])), 0x6d5236, 0.85));
  g.add(solid(AWNING.x.slice(0, rich ? 2 : 1).flatMap((x) => {
    const w = rich ? AWNING.wide : 5, z = AWNING.wall + AWNING.out - 0.035;
    return [bar([x - 0.04, AWNING.bar - 0.03, z], [x + w + 0.04, AWNING.bar - 0.03, z], 0.022), ...[x + 0.02, x + w - 0.02].flatMap((p) => [bar([p, AWNING.bar - 0.03, z], [p, AWNING.bar - 0.1, AWNING.wall - 0.05], 0.018), bar([p, AWNING.top - 0.02, AWNING.wall - 0.05], [p, AWNING.bar - 0.03, z], 0.016)])];
  }), 0x8d9296, 0.35, 0.7));
  return g;
}

/** Boom and forestay, for the ropes' boat. */
export function rigging(rich: boolean): THREE.Mesh {
  return solid([bar(RIG.bow, RIG.head, 0.008), ...(rich ? [bar([0.4, 2.7, 0], [RIG.end[0] - 0.15, RIG.end[1] - 0.05, 0.15], 0.035)] : []), bar(RIG.clew, [0.2, 1.1, 1.15], 0.008), bar([0.4, 5.05, 0], [-0.4, 1, 1.25], 0.006), bar([0.4, 5.05, 0], [-0.4, 1, -1.25], 0.006)], 0x4a3a2a, 0.6);
}

/** On the ground under its middle, its nose to +X. */
export function truck(): THREE.Group {
  const g = new THREE.Group(), [cx, cy] = CARGO.at, [long, high, wide] = CARGO.size, [bx, by] = CAB.at, [bl, bh, bw] = CAB.size;
  const wheel = (x: number, z: number): THREE.BufferGeometry => new THREE.TorusGeometry(0.33, 0.13, 12, 26).translate(x, 0.46, z), hub = (x: number, z: number): THREE.BufferGeometry => new THREE.CylinderGeometry(0.24, 0.24, 0.16, 16).rotateX(Math.PI / 2).translate(x, 0.46, z);
  const axles = [1.55, -1.5, -2.45], at = axles.flatMap((x) => [[x, 0.92], [x, -0.92]] as const);
  g.add(solid([box(bl, bh, bw, bx, by, 0, 0.16), box(0.5, 0.75, bw - 0.12, bx + 0.85, by - 0.5, 0, 0.12)], 0xc7cdc9, 0.35));
  g.add(solid([box(0.06, 0.62, bw - 0.34, bx + bl / 2 - 0.02, by + 0.42, 0, 0.02), box(0.7, 0.55, 0.03, bx + 0.12, by + 0.42, bw / 2), box(0.7, 0.55, 0.03, bx + 0.12, by + 0.42, -bw / 2)], 0x15202a, 0.1));
  g.add(solid([...at.map(([x, z]) => wheel(x, z)), box(5.2, 0.16, 0.75, -0.55, 0.66, 0)], 0x17181a, 0.9), solid(at.map(([x, z]) => hub(x, z)), 0x9a9fa3, 0.4, 0.6));
  g.add(solid([box(long + 0.5, 0.12, wide + 0.18, cx, cy - high / 2 - 0.06, 0, 0.02), box(0.08, 1.35, wide + 0.1, cx + long / 2 + 0.24, cy + 0.05, 0, 0.02)], 0x3c4246, 0.6, 0.3));
  g.add(solid([-1, 0, 1].map((k) => box(long / 3 - 0.09, high - 0.08, wide - 0.1, cx + (k * long) / 3, cy - 0.03, 0, 0.02)), 0x9b7446, 0.85));
  g.add(solid([box(0.05, 0.14, 0.26, bx + 1.1, by - 0.55, 0.72, 0.02), box(0.05, 0.14, 0.26, bx + 1.1, by - 0.55, -0.72, 0.02)], 0xf4ecd4, 0.2));
  return g;
}
