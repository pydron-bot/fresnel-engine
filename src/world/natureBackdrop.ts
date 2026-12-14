/**
 * Kit-built landscape backdrop (v6.6.2): low-poly model pieces (trees, cliffs, rocks: e.g. Kenney's Nature Kit, CC0)
 * scattered over the rolling hills of `createHorizonBackdrop` past a map's edge, all baked into ONE mesh: each
 * piece's flat materials become vertex colours through a palette keyed by material name (so one kit recolours per
 * map: snowy pines, sandstone cliffs), merged with the hills into a single geometry under one material. One draw,
 * a few tens of thousands of triangles, fogged like the world, no shadows.
 *
 * `scatterOnRing` lays pieces out over the ring (seeded); `bakeKitPiece` / `mergeBackdrop` do the baking.
 */
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { edgeRadius, ringHeight } from './horizonBackdrop';

/** Material name → colour (sRGB hex). Unlisted materials keep their own colour. */
export type KitPalette = Readonly<Record<string, number>>;

/**
 * A model's parts as one non-indexed geometry in the model's space (its current pose): position, normal and a
 * vertex colour per part from `palette[material.name]` (else the material's colour). Textured parts are skipped.
 */
export function bakeKitPiece(model: THREE.Object3D, palette: KitPalette = {}): THREE.BufferGeometry | null {
  model.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const parts: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry.attributes.position) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    const groups = src.groups.length > 0 ? src.groups : [{ start: 0, count: src.attributes.position.count, materialIndex: 0 }];
    const n = src.attributes.position.count;
    const cols = new Float32Array(n * 3);
    for (const g of groups) {
      const mat = mats[g.materialIndex ?? 0] as THREE.MeshStandardMaterial | undefined;
      const hex = mat ? palette[mat.name] : undefined;
      if (hex !== undefined) c.setHex(hex);
      else c.copy(mat?.color ?? c.setRGB(1, 1, 1));
      for (let i = g.start; i < Math.min(n, g.start + g.count); i++) {
        cols[i * 3] = c.r;
        cols[i * 3 + 1] = c.g;
        cols[i * 3 + 2] = c.b;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', src.attributes.position.clone());
    if (src.attributes.normal) g.setAttribute('normal', src.attributes.normal.clone());
    else g.computeVertexNormals();
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    g.applyMatrix4(m.multiplyMatrices(toRoot, mesh.matrixWorld));
    parts.push(g);
    src.dispose();
  });
  if (parts.length === 0) return null;
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

/** Where a piece sits on the ring, and how it stands. */
export interface RingSpot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Scale (uniform unless `stretchY`). */
  scale: number;
  stretchY: number;
  /** The ring's own coordinates: angle, rad, and 0 (foot) .. 1 (outer edge). */
  a: number;
  t: number;
}

export interface RingLayout {
  cx: number;
  cz: number;
  halfX: number;
  halfZ: number;
  gap: number;
  width: number;
  /** The hills' height and seed (`ringHeight`), and the foot's height. */
  height: number;
  seed: number;
  base: number;
}

/**
 * `count` spots over the ring between `tFrom` and `tTo` across it (seeded: the same every load), standing on the
 * hills, scaled `scale[0]..scale[1]` (× `stretch` in height), facing the map (`face`: the piece's −z toward the
 * centre) or turned at random.
 */
export function scatterOnRing(
  ring: RingLayout,
  count: number,
  o: { tFrom: number; tTo: number; scale: readonly [number, number]; stretch?: readonly [number, number]; face?: boolean; seed: number; sink?: number },
): RingSpot[] {
  let s = (o.seed * 2654435761) >>> 0 || 1;
  const rand = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const out: RingSpot[] = [];
  for (let i = 0; i < count; i++) {
    const a = ((i + rand() * 0.9) / count) * Math.PI * 2;
    const t = o.tFrom + (o.tTo - o.tFrom) * rand();
    const r = edgeRadius(a, ring.halfX, ring.halfZ) + ring.gap + ring.width * t * t;
    const x = ring.cx + Math.cos(a) * r;
    const z = ring.cz + Math.sin(a) * r;
    const y = ring.base + ringHeight(a, t, ring.height, ring.seed) - (o.sink ?? 0);
    const scale = o.scale[0] + (o.scale[1] - o.scale[0]) * rand();
    const stretchY = o.stretch ? o.stretch[0] + (o.stretch[1] - o.stretch[0]) * rand() : 1;
    // Facing the centre: the piece's −z along (centre − spot).
    const yaw = o.face ? Math.atan2(x - ring.cx, z - ring.cz) + (rand() - 0.5) * 0.5 : rand() * Math.PI * 2;
    out.push({ x, y, z, yaw, scale, stretchY, a, t });
  }
  return out;
}

/** The hills ring and every piece at its spots, baked into one geometry (non-indexed: position, normal, colour). */
export function mergeBackdrop(hills: THREE.BufferGeometry, pieces: readonly { geometry: THREE.BufferGeometry; spots: readonly RingSpot[] }[]): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [hills.index ? hills.toNonIndexed() : hills.clone()];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const sc = new THREE.Vector3();
  for (const piece of pieces) {
    for (const s of piece.spots) {
      m.compose(p.set(s.x, s.y, s.z), q.setFromAxisAngle(up, s.yaw), sc.set(s.scale, s.scale * s.stretchY, s.scale));
      parts.push(piece.geometry.clone().applyMatrix4(m));
    }
  }
  for (const g of parts) for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
  const merged = mergeGeometries(parts, false)!;
  parts.forEach((g) => g.dispose());
  merged.computeBoundingSphere();
  return merged;
}
