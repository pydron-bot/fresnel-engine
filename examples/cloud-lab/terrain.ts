import * as THREE from 'three/webgpu';
import type { GameSky } from '../../src/webgpu';

export const SIZE = 32000;
const SEG = 320;
function hash2(x: number, y: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, y: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
/** Terrain height (m) at world x, z: ridged mountains, rising away from a green valley at the origin. */
export function heightAt(x: number, z: number): number {
  let ridge = 0, amp = 1, f = 1 / 5200, norm = 0;
  for (let o = 0; o < 6; o++) {
    const n = 1 - Math.abs(vnoise(x * f + o * 17.3, z * f - o * 9.1) * 2 - 1);
    ridge += n * n * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  ridge /= norm;
  const r = Math.hypot(x, z);
  const rise = THREE.MathUtils.smoothstep(r, 1800, 9000);
  const rolling = (vnoise(x / 1400, z / 1400) - 0.5) * 60;
  return 40 + rolling + rise * ridge * 2300;
}
/** Heights, normals and slope / height vertex colours for a terrain geometry already laid out in x, z. */
function shapeTerrain(geo: THREE.BufferGeometry): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const grass = new THREE.Color(0x4f6b3a), dry = new THREE.Color(0x7d7550), rock = new THREE.Color(0x6b665f), snow = new THREE.Color(0xe8edf2);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), slope = 1 - nrm.getY(i);
    c.copy(grass).lerp(dry, THREE.MathUtils.smoothstep(y, 250, 700));
    c.lerp(rock, Math.max(THREE.MathUtils.smoothstep(slope, 0.18, 0.4), THREE.MathUtils.smoothstep(y, 900, 1300)));
    c.lerp(snow, THREE.MathUtils.smoothstep(y, 1500, 1800) * (1 - THREE.MathUtils.smoothstep(slope, 0.35, 0.6)));
    col.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
}
/**
 * The far ring: the same mountains on a coarse 500 m grid from the fine square's edge out to the far plane, so the range
 * carries on to the horizon instead of ending in a cliff of haze (from high up the 32 km square's edge is in view and
 * reads as the mountains being culled). Cells inside the fine square are left out; a short skirt hides the seam.
 */
const FAR_HALF = 60000, FAR_CELL = 500;
function farRingGeometry(): THREE.BufferGeometry {
  const n = (FAR_HALF * 2) / FAR_CELL, inner = SIZE / 2;
  const verts: number[] = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) verts.push(-FAR_HALF + i * FAR_CELL, 0, -FAR_HALF + j * FAR_CELL);
  const idx: number[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x0 = -FAR_HALF + i * FAR_CELL, z0 = -FAR_HALF + j * FAR_CELL;
      if (x0 >= -inner && x0 + FAR_CELL <= inner && z0 >= -inner && z0 + FAR_CELL <= inner) continue;
      const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(idx);
  return geo;
}
export function createValley(sky?: GameSky): THREE.Group {
  const land = new THREE.Group();
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  shapeTerrain(geo);
  // Skirt: the fine square's border triangles pulled down 300 m, so no sky shows through the seam with the far ring.
  {
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const skirt: number[] = [], edge: number[] = [];
    const at = (i: number, j: number) => j * (SEG + 1) + i;
    for (let i = 0; i < SEG; i++) edge.push(at(i, 0));
    for (let j = 0; j < SEG; j++) edge.push(at(SEG, j));
    for (let i = SEG; i > 0; i--) edge.push(at(i, SEG));
    for (let j = SEG; j > 0; j--) edge.push(at(0, j));
    const base = pos.count;
    const p = Array.from(pos.array as Float32Array), nr = Array.from((geo.attributes.normal as THREE.BufferAttribute).array as Float32Array);
    const cl = Array.from((geo.attributes.color as THREE.BufferAttribute).array as Float32Array);
    for (const v of edge) {
      p.push(pos.getX(v), pos.getY(v) - 300, pos.getZ(v));
      nr.push(0, 1, 0);
      cl.push(cl[v * 3], cl[v * 3 + 1], cl[v * 3 + 2]);
    }
    const idx = Array.from(geo.index!.array);
    for (let k = 0; k < edge.length; k++) {
      const a = edge[k], b = edge[(k + 1) % edge.length], a2 = base + k, b2 = base + ((k + 1) % edge.length);
      idx.push(a, b, a2, b, b2, a2, a, a2, b, b, a2, b2);
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nr, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cl, 3));
    geo.deleteAttribute('uv');
    geo.setIndex(idx);
    geo.computeBoundingSphere();
  }
  const mat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95 });
  sky?.clouds?.injectCloudShadows(mat);
  const terrain = new THREE.Mesh(geo, mat);
  terrain.receiveShadow = true;
  terrain.castShadow = true;
  land.add(terrain);

  const farGeo = farRingGeometry();
  shapeTerrain(farGeo);
  const far = new THREE.Mesh(farGeo, mat);
  far.receiveShadow = true;
  land.add(far);

  const lakeMat = new THREE.MeshPhysicalNodeMaterial({ color: 0x1d3a4a, roughness: 0.06, metalness: 0.0, clearcoat: 1 });
  const lake = new THREE.Mesh(new THREE.CircleGeometry(1500, 96), lakeMat);
  lake.rotation.x = -Math.PI / 2;
  lake.position.set(900, 34, -1400);
  lake.receiveShadow = true;
  land.add(lake);
  return land;
}
