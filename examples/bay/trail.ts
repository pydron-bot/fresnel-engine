import { surfaceTile } from '../../src/experimental/surfaceTile';
import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRouteLocomotion, type HumanoidRig, type HumanoidAsset } from '../../src/kits/characters/index';

// The same stepped profile drives the visible deck, foot contacts and contact shadows.
const originX = 36,
  originZ = -4.45;
const points = [
  [0, 0],
  [1, 0],
  [3.7, 0],
  [4.1, 0],
  [5, -0.7],
  [6, -1.65],
  [7, -1.8],
  [8, -1.8],
  [10, -1.8],
  [13.27, -1.8],
].map(([x, z]) => ({ x: originX + x, z: originZ + z }));

type Slab = { start: number; end: number; near: number; far: number; low: number; high: number; label: string };
const slabs: Slab[] = [];
function slab(start: number, end: number, low: number, high: number, label: string, near = -3.42, far = -7.62) {
  slabs.push({ start, end, near, far, low, high, label });
}
slab(-1, 1.125, 0.06, 0.06, 'Walk', -3.42, -5.54);
for (let i = 0; i < 5; i++) {
  const top = 0.06 + (i + 1) * 0.115;
  slab(1.125 + i * 0.45, 1.125 + (i + 1) * 0.45, top, top, 'Stairs', -3.42, -5.54);
}
slab(3.375, 7.65, 0.635, 0.635, 'Turn');
slab(7.65, 10.35, 0.635, 0.135, 'Ramp', -5.15);
for (const [i, top] of [0.18, 0.123, 0.16, 0.09, 0.125].entries())
  slab(10.35 + i * 0.45, 10.35 + (i + 1) * 0.45, top, top, 'Flagstones', -5.15);
slab(12.6, 14.25, 0.09, 0.09, 'Finish', -5.15);

function surface(x: number) {
  return slabs.find((s) => x - originX < s.end) ?? slabs[slabs.length - 1];
}
export function trailHeight(x: number, z: number) {
  const s = surface(x);
  if (x - originX < s.start || x - originX > s.end || z < s.far || z > s.near) return 0;
  return T.MathUtils.lerp(s.low, s.high, (x - originX - s.start) / (s.end - s.start));
}

// Pack the plank and stone finishes into a small local atlas. The plain border
// supplies a white texel for painted metal, lights and rails in the same batch.
function deckMap(phone: boolean) {
  const n = phone ? 128 : 256;
  const data = new Uint8Array(n * n * 8).fill(255);
  for (const [i, kind] of (['cedar', 'granite'] as const).entries()) {
    const tile = surfaceTile(kind, n);
    for (let row = 0; row < n; row++) {
      data.set(tile.color.subarray(row * n * 4, (row + 1) * n * 4), (2 * row + i) * n * 4);
    }
  }
  for (let y = 0; y < 12; y++) data.fill(255, y * n * 8, y * n * 8 + 48);
  const map = new T.DataTexture(data, 2 * n, n);
  map.colorSpace = T.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.magFilter = T.LinearFilter;
  map.needsUpdate = true;
  return map;
}

function deck(phone: boolean) {
  const parts: T.BufferGeometry[] = [];
  const color = new T.Color();
  function paint(geometry: T.BufferGeometry, hex: number) {
    color.setHex(hex);
    const rgb = new Float32Array(3 * geometry.getAttribute('position').count);
    for (let i = 0; i < rgb.length; i += 3) color.toArray(rgb, i);
    geometry.setAttribute('color', new T.BufferAttribute(rgb, 3));
    parts.push(geometry);
  }
  function box(
    tint: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    slope = 0,
    finish?: 'cedar' | 'granite',
  ) {
    const g = new T.BoxGeometry(w, h, d);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i),
        v = uv.getY(i);
      if (finish === 'cedar') uv.setXY(i, 0.025 + v * 0.45, 0.12 + (Math.abs(x * 2.77) % 1) * 0.52 + u * 0.32);
      else if (finish === 'granite') uv.setXY(i, 0.51 + u * 0.12, 0.02 + v * 0.96);
      else uv.setXY(i, 0.005, 0.01);
    }
    if (slope) g.applyMatrix4(new T.Matrix4().makeShear(slope, 0, 0, 0, 0, 0));
    paint(g.translate(x + originX, y, z), tint);
  }
  const warm = 0xd3a878,
    brass = 0xe7aa52,
    ink = 0x214356;
  for (const [index, s] of slabs.entries()) {
    const x = (s.start + s.end) / 2,
      y = (s.low + s.high) / 2,
      z = (s.near + s.far) / 2;
    const w = s.end - s.start,
      d = s.near - s.far,
      slope = (s.high - s.low) / w;
    const stone = s.label === 'Flagstones';
    // Sloped top and painted edges share a shear so their x endpoints meet exactly.
    const depth = Math.max(s.low, s.high);
    box(ink, x, y - depth / 2 - 0.0001, z, w, depth, d, slope);
    const boards = stone ? 1 : Math.ceil(w / 0.225);
    for (let i = 0; i < boards; i++) {
      const dx = ((i + 0.5) * w) / boards - w / 2;
      box(
        stone ? [0x91a3a7, 0xbbac97, 0x9c9992][index % 3] : [warm, 0xbe8a61, 0xc89467, 0xd59e6f][(index + i) % 4],
        x + dx,
        y + dx * slope - 0.027,
        z,
        w / boards - 0.004,
        0.054,
        d + 0.036,
        slope,
        stone ? 'granite' : 'cedar',
      );
    }
    for (const edge of [s.far, s.near]) {
      const inside = edge === s.far ? 1 : -1;
      box(ink, x, y - 0.032, edge, w, 0.065, 0.084, slope);
      box(brass, x, y + 0.001, edge + inside * 0.076, w, 0.003, 0.024, slope);
    }
    if (s.label === 'Stairs' || stone) box(stone ? ink : brass, s.start + 0.026, s.low, z, 0.05, 0.005, d - 0.24);
  }
  // Rails along the seaward edge leave an unobstructed view of the feet.
  for (const [start, end, z] of [
    [-0.8, 3.24, -5.48],
    [3.5, 14.1, -7.54],
  ]) {
    const count = Math.ceil((end - start) / 1.32);
    for (let i = 0; i <= count; i++) {
      const x = T.MathUtils.lerp(start, end, i / count),
        y = trailHeight(originX + x, z);
      box(ink, x, y + 0.39, z, 0.092, 0.81, 0.092);
      box(brass, x, y + 0.78, z, 0.118, 0.043, 0.118);
      box(0xffefc4, x, y + 0.848, z, 0.095, 0.09, 0.095);
      if (i === count) continue;
      const width = (end - start) / count,
        rise = trailHeight(originX + x + width, z) - y;
      for (const level of [0.71, 0.36]) {
        box(
          level > 0.5 ? 0x914a30 : 0x416778,
          x + width / 2,
          y + level + rise / 2,
          z,
          width,
          level > 0.5 ? 0.06 : 0.023,
          0.044,
          rise / width,
        );
      }
    }
  }
  const merged = mergeGeometries(parts)!;
  for (const g of parts) g.dispose();
  const material = new T.MeshStandardMaterial({ vertexColors: true, map: deckMap(phone), roughness: 0.79 });
  const mesh = new T.Mesh(merged, material);
  mesh.name = 'Bay · Tidewalk';
  mesh.receiveShadow = true;
  mesh.castShadow = !phone;
  return mesh;
}

export function createTrail(
  scene: T.Scene,
  actor: T.Group,
  rig: HumanoidRig,
  asset: HumanoidAsset,
  phone: boolean,
) {
  const route = createRouteLocomotion(actor, rig, asset, {
    points,
    heightAt: trailHeight,
    stepLength: 0.45,
    speed: 1.08,
  });
  const surfaceMesh = deck(phone);
  scene.add(surfaceMesh);
  const shadowGeometry = new T.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
  const alpha = new Float32Array(shadowGeometry.getAttribute('position').count * 4).fill(1);
  for (let i = 7; i < alpha.length; i += 4) alpha[i] = 0;
  shadowGeometry.setAttribute('color', new T.BufferAttribute(alpha, 4));
  const shadowNodes = [rig.bones.footL, rig.bones.footR].map((foot) => {
    const mat = new T.MeshBasicMaterial({
      color: 0x211b24,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
    });
    const shadow = new T.Mesh(shadowGeometry, mat);
    shadow.scale.set(0.226, 1, 0.14);
    scene.add(shadow);
    const shoe = foot.getObjectByName('BayAthlete_' + foot.name);
    if (shoe) shoe.position.set(0, 0, 0);
    return { foot, shadow };
  });
  let disposed = false;
  const point = new T.Vector3();
  function shadows() {
    for (const { foot, shadow } of shadowNodes) {
      foot.localToWorld(point.set(0, -0.075, 0.055));
      const { x, z } = point;
      const s = surface(x),
        y = trailHeight(x, z);
      shadow.position.set(x, y + 0.005, z);
      shadow.rotation.z = Math.atan2(s.high - s.low, s.end - s.start);
      shadow.material.opacity = 0.58 * (1 - T.MathUtils.smoothstep(point.y - y, 0, 0.22));
    }
  }
  shadows();
  return {
    update(dt: number) {
      if (disposed) return;
      route.update(dt);
      shadows();
    },
    report() {
      const r = route.report();
      return { ...r, phase: r.done ? 'Standing' : surface(r.x).label };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      route.dispose();
      surfaceMesh.removeFromParent();
      surfaceMesh.geometry.dispose();
      surfaceMesh.material.map?.dispose();
      surfaceMesh.material.dispose();
      shadowGeometry.dispose();
      for (const { shadow } of shadowNodes) {
        shadow.removeFromParent();
        shadow.material.dispose();
      }
    },
  };
}
