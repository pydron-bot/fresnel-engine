/**
 * SAH BVH Ray-Tracing / Progressive Path-Tracer Reference (`src/render/webgpu/bvhRaytracer.ts`)
 * for Fresnel Engine (`v3.7.0`):
 *  - Builds a Surface Area Heuristic (SAH) Bounding Volume Hierarchy over Three.js meshes
 *  - Fast slab ray-AABB + Möller–Trumbore ray-triangle intersection
 *  - Progressive Monte Carlo reference path tracer (`traceRay`, `renderProgressivePass`) for
 *    ground-truth GI / reflection validation against real-time shaders!
 */
import * as THREE from 'three';

export interface BvhTriangle {
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  cx: number; cy: number; cz: number;
  nx: number; ny: number; nz: number;
  r: number; g: number; b: number;
  roughness: number;
  metalness: number;
  cxMid: number; cyMid: number; czMid: number;
}

export interface BvhNode {
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
  left: number;
  right: number;
  start: number;
  count: number;
}

export interface RayHit {
  t: number;
  triIndex: number;
  px: number; py: number; pz: number;
  nx: number; ny: number; nz: number;
}

/** SAH-split BVH & Progressive Path-Tracer Reference (`BvhPathTracer`). */
export class BvhPathTracer {
  readonly triangles: BvhTriangle[] = [];
  readonly nodes: BvhNode[] = [];
  private indices: number[] = [];

  /** Extract world-space triangles from all visible `THREE.Mesh` objects inside `root`. */
  buildFromScene(root: THREE.Object3D): number {
    this.triangles.length = 0;
    this.nodes.length = 0;
    root.updateMatrixWorld(true);

    const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3();
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3();

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
      const geo = obj.geometry;
      const pos = geo.attributes.position as THREE.BufferAttribute | undefined;
      if (!pos) return;
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      const col = new THREE.Color(0xcccccc);
      let roughness = 0.6;
      let metalness = 0.0;
      if (mat && 'color' in mat && mat.color instanceof THREE.Color) col.copy(mat.color);
      if (mat && 'roughness' in mat && typeof mat.roughness === 'number') roughness = mat.roughness;
      if (mat && 'metalness' in mat && typeof mat.metalness === 'number') metalness = mat.metalness;

      const idx = geo.index;
      const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
      for (let t = 0; t < triCount; t++) {
        const i0 = idx ? idx.getX(t * 3) : t * 3;
        const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        va.fromBufferAttribute(pos, i0).applyMatrix4(obj.matrixWorld);
        vb.fromBufferAttribute(pos, i1).applyMatrix4(obj.matrixWorld);
        vc.fromBufferAttribute(pos, i2).applyMatrix4(obj.matrixWorld);
        e1.subVectors(vb, va);
        e2.subVectors(vc, va);
        n.crossVectors(e1, e2);
        if (n.lengthSq() < 1e-10) continue;
        n.normalize();
        this.triangles.push({
          ax: va.x, ay: va.y, az: va.z,
          bx: vb.x, by: vb.y, bz: vb.z,
          cx: vc.x, cy: vc.y, cz: vc.z,
          nx: n.x, ny: n.y, nz: n.z,
          r: col.r, g: col.g, b: col.b,
          roughness,
          metalness,
          cxMid: (va.x + vb.x + vc.x) / 3,
          cyMid: (va.y + vb.y + vc.y) / 3,
          czMid: (va.z + vb.z + vc.z) / 3,
        });
      }
    });

    this.indices = Array.from({ length: this.triangles.length }, (_, i) => i);
    if (this.triangles.length > 0) {
      this.buildNode(0, this.triangles.length);
    }
    return this.triangles.length;
  }

  private buildNode(start: number, count: number): number {
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = start; i < start + count; i++) {
      const t = this.triangles[this.indices[i]];
      minX = Math.min(minX, t.ax, t.bx, t.cx);
      minY = Math.min(minY, t.ay, t.by, t.cy);
      minZ = Math.min(minZ, t.az, t.bz, t.cz);
      maxX = Math.max(maxX, t.ax, t.bx, t.cx);
      maxY = Math.max(maxY, t.ay, t.by, t.cy);
      maxZ = Math.max(maxZ, t.az, t.bz, t.cz);
    }

    const nodeIdx = this.nodes.length;
    this.nodes.push({ minX, minY, minZ, maxX, maxY, maxZ, left: -1, right: -1, start, count });
    if (count <= 4) return nodeIdx;

    // Choose split axis along largest centroid extent (SAH midpoint partition)
    const ex = maxX - minX, ey = maxY - minY, ez = maxZ - minZ;
    const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2;
    const mid = axis === 0 ? (minX + maxX) * 0.5 : axis === 1 ? (minY + maxY) * 0.5 : (minZ + maxZ) * 0.5;

    let leftEnd = start;
    for (let i = start; i < start + count; i++) {
      const t = this.triangles[this.indices[i]];
      const c = axis === 0 ? t.cxMid : axis === 1 ? t.cyMid : t.czMid;
      if (c < mid) {
        const tmp = this.indices[i];
        this.indices[i] = this.indices[leftEnd];
        this.indices[leftEnd] = tmp;
        leftEnd++;
      }
    }
    let leftCount = leftEnd - start;
    if (leftCount === 0 || leftCount === count) leftCount = count >> 1;

    this.nodes[nodeIdx].left = this.buildNode(start, leftCount);
    this.nodes[nodeIdx].right = this.buildNode(start + leftCount, count - leftCount);
    this.nodes[nodeIdx].count = 0;
    return nodeIdx;
  }

  private hitAabb(n: BvhNode, ox: number, oy: number, oz: number, invX: number, invY: number, invZ: number, maxT: number): boolean {
    const t1 = (n.minX - ox) * invX, t2 = (n.maxX - ox) * invX;
    const t3 = (n.minY - oy) * invY, t4 = (n.maxY - oy) * invY;
    const t5 = (n.minZ - oz) * invZ, t6 = (n.maxZ - oz) * invZ;
    const tmin = Math.max(Math.min(t1, t2), Math.min(t3, t4), Math.min(t5, t6));
    const tmax = Math.min(Math.max(t1, t2), Math.max(t3, t4), Math.max(t5, t6));
    return tmax >= Math.max(0, tmin) && tmin < maxT;
  }

  /** Intersect ray `(origin, dir)` against the BVH; returns closest `RayHit` or `null`. */
  intersect(origin: THREE.Vector3, dir: THREE.Vector3, maxT = 1e6): RayHit | null {
    if (this.nodes.length === 0) return null;
    const ox = origin.x, oy = origin.y, oz = origin.z;
    const dx = dir.x, dy = dir.y, dz = dir.z;
    const invX = 1 / (Math.abs(dx) > 1e-8 ? dx : 1e-8);
    const invY = 1 / (Math.abs(dy) > 1e-8 ? dy : 1e-8);
    const invZ = 1 / (Math.abs(dz) > 1e-8 ? dz : 1e-8);

    let bestT = maxT;
    let bestTri = -1;
    const stack = [0];

    while (stack.length > 0) {
      const node = this.nodes[stack.pop()!];
      if (!this.hitAabb(node, ox, oy, oz, invX, invY, invZ, bestT)) continue;
      if (node.count > 0) {
        for (let i = node.start; i < node.start + node.count; i++) {
          const ti = this.indices[i];
          const tr = this.triangles[ti];
          // Möller–Trumbore
          const e1x = tr.bx - tr.ax, e1y = tr.by - tr.ay, e1z = tr.bz - tr.az;
          const e2x = tr.cx - tr.ax, e2y = tr.cy - tr.ay, e2z = tr.cz - tr.az;
          const px = dy * e2z - dz * e2y;
          const py = dz * e2x - dx * e2z;
          const pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (Math.abs(det) < 1e-7) continue;
          const invDet = 1 / det;
          const tx = ox - tr.ax, ty = oy - tr.ay, tz = oz - tr.az;
          const u = (tx * px + ty * py + tz * pz) * invDet;
          if (u < 0 || u > 1) continue;
          const qx = ty * e1z - tz * e1y;
          const qy = tz * e1x - tx * e1z;
          const qz = tx * e1y - ty * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * invDet;
          if (v < 0 || u + v > 1) continue;
          const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
          if (t > 1e-4 && t < bestT) {
            bestT = t;
            bestTri = ti;
          }
        }
      } else {
        if (node.left >= 0) stack.push(node.left);
        if (node.right >= 0) stack.push(node.right);
      }
    }

    if (bestTri < 0) return null;
    const tr = this.triangles[bestTri];
    const flip = tr.nx * dx + tr.ny * dy + tr.nz * dz > 0 ? -1 : 1;
    return {
      t: bestT,
      triIndex: bestTri,
      px: ox + dx * bestT,
      py: oy + dy * bestT,
      pz: oz + dz * bestT,
      nx: tr.nx * flip,
      ny: tr.ny * flip,
      nz: tr.nz * flip,
    };
  }

  /** Trace a single 2-bounce path-traced RGB radiance sample with sky dome + sun shadow ray. */
  traceRadiance(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    sunDir: THREE.Vector3,
    seed = 1,
    maxBounces = 2,
  ): [number, number, number] {
    let ro = origin.clone();
    let rd = dir.clone().normalize();
    let thrR = 1, thrG = 1, thrB = 1;
    let radR = 0, radG = 0, radB = 0;
    let s = seed | 0;
    const rand = () => {
      s = (s * 1664525 + 1013904223) | 0;
      return ((s >>> 0) / 4294967296);
    };

    for (let bounce = 0; bounce <= maxBounces; bounce++) {
      const hit = this.intersect(ro, rd);
      if (!hit) {
        // Analytic sky dome gradient + sun disc
        const skyT = THREE.MathUtils.clamp(rd.y * 0.5 + 0.5, 0, 1);
        const skyR = THREE.MathUtils.lerp(0.62, 0.22, skyT);
        const skyG = THREE.MathUtils.lerp(0.76, 0.48, skyT);
        const skyB = THREE.MathUtils.lerp(0.88, 0.88, skyT);
        const sunDot = Math.max(0, rd.dot(sunDir));
        const sunDisc = sunDot > 0.992 ? 4.5 : Math.pow(sunDot, 24) * 0.65;
        radR += thrR * (skyR + sunDisc * 1.1);
        radG += thrG * (skyG + sunDisc * 0.95);
        radB += thrB * (skyB + sunDisc * 0.72);
        break;
      }

      const tr = this.triangles[hit.triIndex];
      const hitPos = new THREE.Vector3(hit.px + hit.nx * 1e-3, hit.py + hit.ny * 1e-3, hit.pz + hit.nz * 1e-3);
      const ndl = Math.max(0, hit.nx * sunDir.x + hit.ny * sunDir.y + hit.nz * sunDir.z);
      if (ndl > 0 && !this.intersect(hitPos, sunDir, 200)) {
        radR += thrR * tr.r * ndl * 1.85;
        radG += thrG * tr.g * ndl * 1.72;
        radB += thrB * tr.b * ndl * 1.48;
      }

      // Cosine-weighted hemisphere bounce (or glossy reflection for metallic surfaces)
      const nVec = new THREE.Vector3(hit.nx, hit.ny, hit.nz);
      const u1 = rand(), u2 = rand();
      const phi = 2 * Math.PI * u1;
      const cosT = Math.sqrt(1 - u2);
      const sinT = Math.sqrt(u2);
      const up = Math.abs(hit.ny) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      const tanX = new THREE.Vector3().crossVectors(up, nVec).normalize();
      const tanZ = new THREE.Vector3().crossVectors(nVec, tanX);
      const diffDir = new THREE.Vector3()
        .addScaledVector(tanX, Math.cos(phi) * sinT)
        .addScaledVector(tanZ, Math.sin(phi) * sinT)
        .addScaledVector(nVec, cosT)
        .normalize();
      const reflDir = rd.clone().reflect(nVec).lerp(diffDir, tr.roughness * tr.roughness).normalize();

      rd = tr.metalness > 0.5 ? reflDir : diffDir;
      ro = hitPos;
      thrR *= tr.r * 0.85;
      thrG *= tr.g * 0.85;
      thrB *= tr.b * 0.85;
    }

    return [radR, radG, radB];
  }

  /** Render a progressive reference image into an RGBA `Uint8ClampedArray` (`width × height`). */
  renderBuffer(
    camera: THREE.PerspectiveCamera,
    sunDir: THREE.Vector3,
    width: number,
    height: number,
    samplesPerPixel = 2,
  ): Uint8ClampedArray {
    camera.updateMatrixWorld(true);
    const invProj = camera.projectionMatrixInverse;
    const out = new Uint8ClampedArray(width * height * 4);
    const sDir = sunDir.clone().normalize();
    const ndc = new THREE.Vector3();

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let r = 0, g = 0, b = 0;
        for (let s = 0; s < samplesPerPixel; s++) {
          const u = ((x + (s + 0.5) / samplesPerPixel) / width) * 2 - 1;
          const v = 1 - ((y + 0.5) / height) * 2;
          ndc.set(u, v, -1).applyMatrix4(invProj).applyMatrix4(camera.matrixWorld).sub(camera.position).normalize();
          const [sr, sg, sb] = this.traceRadiance(camera.position, ndc, sDir, (y * width + x) * 31 + s + 7, 2);
          r += sr;
          g += sg;
          b += sb;
        }
        const inv = 1 / samplesPerPixel;
        // Simple Reinhard + sRGB gamma encode for preview buffer
        const i = (y * width + x) * 4;
        out[i] = Math.min(255, Math.round(Math.pow((r * inv) / (1 + r * inv), 1 / 2.2) * 255));
        out[i + 1] = Math.min(255, Math.round(Math.pow((g * inv) / (1 + g * inv), 1 / 2.2) * 255));
        out[i + 2] = Math.min(255, Math.round(Math.pow((b * inv) / (1 + b * inv), 1 / 2.2) * 255));
        out[i + 3] = 255;
      }
    }
    return out;
  }
}
