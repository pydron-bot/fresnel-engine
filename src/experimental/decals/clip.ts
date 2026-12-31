/**
 * Pure CPU OBB-to-mesh Sutherland–Hodgman triangle clipper for persistent placed decals.
 * Wraps cleanly around 90° corners, curbs, uneven terrain, and car bodies without bleeding through thin walls.
 */
import * as THREE from 'three/webgpu';
import type { PlacedDecalSpec } from './schema';

export interface ClippedDecalGeometry {
  /** World-space positions (flat Float32Array, length = 3 × vertexCount). */
  readonly positions: Float32Array;
  /** World-space smooth/face normals (flat Float32Array, length = 3 × vertexCount). */
  readonly normals: Float32Array;
  /** Local decal UVs in `[0, 1]²` (flat Float32Array, length = 2 × vertexCount). */
  readonly uvs: Float32Array;
  readonly vertexCount: number;
  readonly triangleCount: number;
}

export interface ClipOptions {
  /** Reject triangles whose normal dotted with decal normal is below this (default `0.2`, prevents thin-wall bleed). */
  minNormalDot?: number;
  /** Base offset along surface normal in metres (default `0.004`). */
  baseBias?: number;
  /** Additional offset per `layer` step in metres (default `0.0012`). */
  layerBias?: number;
}

interface ClipVert {
  px: number; py: number; pz: number; // decal-local position
  nx: number; ny: number; nz: number; // world-space normal
}

const PLANES: readonly [number, number, number, number][] = [
  [1, 0, 0, 1],
  [-1, 0, 0, 1],
  [0, 1, 0, 1],
  [0, -1, 0, 1],
  [0, 0, 1, 1],
  [0, 0, -1, 1],
];

/** Clip polygon against one plane of the unit cube `[-hx, hx] × [-hy, hy] × [-hz, hz]`. */
function clipAgainstPlane(
  poly: ClipVert[],
  axis: 0 | 1 | 2,
  sign: 1 | -1,
  half: number,
): ClipVert[] {
  if (poly.length === 0) return poly;
  const out: ClipVert[] = [];
  const dist = (v: ClipVert) => {
    const c = axis === 0 ? v.px : axis === 1 ? v.py : v.pz;
    return sign * c + half;
  };
  let prev = poly[poly.length - 1];
  let prevD = dist(prev);
  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i];
    const currD = dist(curr);
    const prevIn = prevD >= 0;
    const currIn = currD >= 0;
    if (currIn !== prevIn) {
      const denom = prevD - currD;
      const t = Math.abs(denom) > 1e-8 ? prevD / denom : 0;
      const nx = prev.nx + (curr.nx - prev.nx) * t;
      const ny = prev.ny + (curr.ny - prev.ny) * t;
      const nz = prev.nz + (curr.nz - prev.nz) * t;
      const nl = Math.hypot(nx, ny, nz) || 1;
      out.push({
        px: prev.px + (curr.px - prev.px) * t,
        py: prev.py + (curr.py - prev.py) * t,
        pz: prev.pz + (curr.pz - prev.pz) * t,
        nx: nx / nl,
        ny: ny / nl,
        nz: nz / nl,
      });
    }
    if (currIn) out.push(curr);
    prev = curr;
    prevD = currD;
  }
  return out;
}

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _normalMat = new THREE.Matrix3();
const _instMat = new THREE.Matrix4();
const _worldMat = new THREE.Matrix4();

/** Build the orthonormal world↔decal basis for a {@link PlacedDecalSpec}. */
export function buildDecalBasis(spec: PlacedDecalSpec): {
  right: THREE.Vector3;
  up: THREE.Vector3;
  outNormal: THREE.Vector3;
  center: THREE.Vector3;
} {
  const outNormal = new THREE.Vector3(spec.normal[0], spec.normal[1], spec.normal[2]).normalize();
  const ref = Math.abs(outNormal.y) > 0.92 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(ref, outNormal).normalize();
  const up = new THREE.Vector3().crossVectors(outNormal, right).normalize();
  if (spec.angle) {
    right.applyAxisAngle(outNormal, spec.angle);
    up.applyAxisAngle(outNormal, spec.angle);
  }
  return {
    right,
    up,
    outNormal,
    center: new THREE.Vector3(spec.position[0], spec.position[1], spec.position[2]),
  };
}

function isTargetAllowed(mesh: THREE.Mesh, spec: PlacedDecalSpec): boolean {
  if (!spec.includeMovers && mesh.userData?.isMover) return false;
  if (!spec.targets || spec.targets.length === 0) return true;
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  const matName = mat?.name ?? '';
  return spec.targets.includes(mesh.name) || spec.targets.includes(matName);
}

/**
 * Clip one or more target meshes (including `InstancedMesh`) against `spec`'s oriented bounding box.
 * Returns world-space triangles offset along their surface normal to eliminate z-fighting.
 */
export function clipMeshesToDecalBox(
  roots: readonly THREE.Object3D[],
  spec: PlacedDecalSpec,
  opts: ClipOptions = {},
): ClippedDecalGeometry {
  const minDot = opts.minNormalDot ?? 0.2;
  const layer = spec.layer ?? 0;
  const bias = (opts.baseBias ?? 0.004) + layer * (opts.layerBias ?? 0.0012);
  const hx = spec.size[0] * 0.5;
  const hy = spec.size[1] * 0.5;
  const hz = spec.size[2] * 0.5;
  const boundR = Math.hypot(hx, hy, hz);
  const { right, up, outNormal, center } = buildDecalBasis(spec);

  const posOut: number[] = [];
  const normOut: number[] = [];
  const uvOut: number[] = [];

  const toLocal = (wx: number, wy: number, wz: number): [number, number, number] => {
    const dx = wx - center.x;
    const dy = wy - center.y;
    const dz = wz - center.z;
    return [
      dx * right.x + dy * right.y + dz * right.z,
      dx * up.x + dy * up.y + dz * up.z,
      dx * outNormal.x + dy * outNormal.y + dz * outNormal.z,
    ];
  };

  const toWorld = (lx: number, ly: number, lz: number, nx: number, ny: number, nz: number) => {
    posOut.push(
      center.x + right.x * lx + up.x * ly + outNormal.x * lz + nx * bias,
      center.y + right.y * lx + up.y * ly + outNormal.y * lz + ny * bias,
      center.z + right.z * lx + up.z * ly + outNormal.z * lz + nz * bias,
    );
    normOut.push(nx, ny, nz);
    uvOut.push(
      Math.min(1, Math.max(0, lx / spec.size[0] + 0.5)),
      Math.min(1, Math.max(0, ly / spec.size[1] + 0.5)),
    );
  };

  const clipMatrix = (mesh: THREE.Mesh, matWorld: THREE.Matrix4) => {
    const geo = mesh.geometry;
    const posAttr = geo.getAttribute('position');
    if (!posAttr) return;
    const normAttr = geo.getAttribute('normal');
    const index = geo.getIndex();
    const triCount = index ? Math.floor(index.count / 3) : Math.floor(posAttr.count / 3);
    _normalMat.getNormalMatrix(matWorld);

    // Quick bounding-sphere test in world space
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    if (geo.boundingSphere) {
      const bs = geo.boundingSphere;
      const sx = Math.hypot(matWorld.elements[0], matWorld.elements[1], matWorld.elements[2]);
      const sy = Math.hypot(matWorld.elements[4], matWorld.elements[5], matWorld.elements[6]);
      const sz = Math.hypot(matWorld.elements[8], matWorld.elements[9], matWorld.elements[10]);
      const maxS = Math.max(sx, sy, sz);
      _v.copy(bs.center).applyMatrix4(matWorld);
      if (_v.distanceTo(center) > bs.radius * maxS + boundR) return;
    }

    const readV = (idx: number): ClipVert => {
      _v.fromBufferAttribute(posAttr, idx).applyMatrix4(matWorld);
      const [px, py, pz] = toLocal(_v.x, _v.y, _v.z);
      if (normAttr) {
        _n.fromBufferAttribute(normAttr, idx).applyMatrix3(_normalMat).normalize();
      } else {
        _n.set(0, 1, 0);
      }
      return { px, py, pz, nx: _n.x, ny: _n.y, nz: _n.z };
    };

    for (let t = 0; t < triCount; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3;
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      const a = readV(i0);
      const b = readV(i1);
      const c = readV(i2);

      // Cheap AABB rejection in decal local space
      if (Math.max(a.px, b.px, c.px) < -hx || Math.min(a.px, b.px, c.px) > hx) continue;
      if (Math.max(a.py, b.py, c.py) < -hy || Math.min(a.py, b.py, c.py) > hy) continue;
      if (Math.max(a.pz, b.pz, c.pz) < -hz || Math.min(a.pz, b.pz, c.pz) > hz) continue;

      // Face normal rejection (prevents thin-wall and back-face projection bleed)
      const fnx = (a.nx + b.nx + c.nx) / 3;
      const fny = (a.ny + b.ny + c.ny) / 3;
      const fnz = (a.nz + b.nz + c.nz) / 3;
      const fnl = Math.hypot(fnx, fny, fnz) || 1;
      if ((fnx * outNormal.x + fny * outNormal.y + fnz * outNormal.z) / fnl < minDot) continue;

      let poly: ClipVert[] = [a, b, c];
      for (const p of PLANES) {
        const axis = p[0] !== 0 ? 0 : p[1] !== 0 ? 1 : 2;
        const sign = (p[axis] > 0 ? 1 : -1) as 1 | -1;
        const half = axis === 0 ? hx : axis === 1 ? hy : hz;
        poly = clipAgainstPlane(poly, axis, sign, half);
        if (poly.length < 3) break;
      }
      if (poly.length < 3) continue;

      for (let k = 1; k + 1 < poly.length; k++) {
        const v0 = poly[0];
        const v1 = poly[k];
        const v2 = poly[k + 1];
        toWorld(v0.px, v0.py, v0.pz, v0.nx, v0.ny, v0.nz);
        toWorld(v1.px, v1.py, v1.pz, v1.nx, v1.ny, v1.nz);
        toWorld(v2.px, v2.py, v2.pz, v2.nx, v2.ny, v2.nz);
      }
    }
  };

  for (const root of roots) {
    root.updateMatrixWorld(true);
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      if (!isTargetAllowed(mesh, spec)) return;
      const inst = mesh as unknown as THREE.InstancedMesh;
      if (inst.isInstancedMesh) {
        for (let i = 0; i < inst.count; i++) {
          inst.getMatrixAt(i, _instMat);
          _worldMat.multiplyMatrices(inst.matrixWorld, _instMat);
          clipMatrix(mesh, _worldMat);
        }
      } else {
        clipMatrix(mesh, mesh.matrixWorld);
      }
    });
  }

  return {
    positions: new Float32Array(posOut),
    normals: new Float32Array(normOut),
    uvs: new Float32Array(uvOut),
    vertexCount: posOut.length / 3,
    triangleCount: posOut.length / 9,
  };
}
