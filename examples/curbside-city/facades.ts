import * as T from 'three/webgpu';
import { shopWindows, windowStyle } from './shopWindows';
import type { PlanBuilding } from './cityPlan';
import type { Breach } from '../../src/world/breaches';

const styles = [
  ['HOTEL', '#bd2854'],
  ['CAFE', '#007e89'],
  ['LUNA', '#673fea'],
] as const;
const parts = ['Arcade', 'Loggia', 'Cornice', 'Blade', 'Counter'] as const;
const finishes = [0xffffff, 0xffd7af, 0xb6cde3, 0xe3aebb, 0x9be8cf].map((c) => new T.Color(c));
const cell = 32;
type Bay = {
  x: number;
  z: number;
  yaw: number;
  w: number;
  h: number;
  room: number;
  sign: number;
  balcony: boolean;
  finish: number;
  counter: boolean;
  distance: number;
};

/** Split only street-facing walls, with one sign per frontage at most. */
export function frontage(b: PlanBuilding): Bay[] {
  const bays: Bay[] = [];
  if (b.civic || b.height < 3.4) return bays;
  for (let side = 0; side < 4; side++) {
    if (!(b.street & (1 << side))) continue;
    const yaw = ((2 - side) * Math.PI) / 2,
      nx = Math.sin(yaw),
      nz = Math.cos(yaw);
    const dx = b.maxX - b.minX,
      dz = b.maxZ - b.minZ;
    const length = side % 2 ? dz : dx,
      depth = side % 2 ? dx : dz;
    if (length < 3.8) continue;
    const count = Math.max(1, Math.round(length / 5.5)),
      w = length / count;
    for (let i = 0; i < count; i++) {
      const offset = (i + 0.5) * w - length / 2;
      bays.push({
        x: (b.minX + b.maxX + nx * depth) / 2 + nz * offset,
        z: (b.minZ + b.maxZ + nz * depth) / 2 - nx * offset,
        w,
        h: b.height,
        yaw,
        distance: 0,
        room: windowStyle(b.district, b.lot, side, i),
        finish: (b.lot * 3 + side + Math.floor(i / 2)) % finishes.length,
        counter: b.district !== 'industrial' && (i + b.lot + side) % 3 === 1,
        balcony: b.height >= 7 && b.district !== 'industrial' && (b.lot + i) % 2 === 0,
        sign:
          b.height >= 7.9 &&
          b.district !== 'residential' &&
          i === Math.floor(count / 2) &&
          (b.lot + side) % 3 !== 0
            ? (b.lot + side * 2) % styles.length
            : -1,
      });
    }
  }
  return bays;
}

/** Omit bays that would bridge an open crater. Reinstated when damage is reset or recycled. */
export function breached(b: Bay, slots: readonly (Breach | null)[]) {
  return slots.some(
    (hit) =>
      hit &&
      Math.abs(hit.x - b.x) < hit.radius + b.w / 2 &&
      Math.abs(hit.z - b.z) < hit.radius + b.w / 2 &&
      Math.abs(Math.sin(b.yaw) * (hit.x - b.x) + Math.cos(b.yaw) * (hit.z - b.z)) < 0.2,
  );
}

function lettering([word, color]: (typeof styles)[number]) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 384;
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.fillRect(0, 0, 128, 384);
  g.strokeStyle = '#ffe6b1';
  g.lineWidth = 4;
  g.strokeRect(6, 6, 116, 372);
  g.shadowColor = '#ffd693';
  g.shadowBlur = 9;
  g.fillStyle = '#ffffee';
  g.font = '900 68px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < word.length; i++) g.fillText(word[i], 64, 18 + ((i + 0.5) * 352) / word.length);
  const map = new T.CanvasTexture(c);
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshBasicMaterial({ map });
}

export class StreetFronts {
  private windows?: ReturnType<typeof shopWindows>;
  private cells = new Map<string, Bay[]>();
  private batches: T.InstancedMesh[] = [];
  private signs: T.MeshBasicMaterial[] = [];
  private key = '';
  private matrix = new T.Matrix4();
  private scale = new T.Vector3();
  private disposed = false;
  constructor(
    private scene: T.Scene,
    buildings: readonly PlanBuilding[],
  ) {
    for (const b of buildings)
      for (const bay of frontage(b)) {
        const key = Math.floor(bay.x / cell) + ',' + Math.floor(bay.z / cell);
        if (!this.cells.has(key)) this.cells.set(key, []);
        this.cells.get(key)!.push(bay);
      }
  }
  install(root: T.Object3D, atlas?: T.Texture) {
    const sources = parts.map((name) => root.getObjectByName(name) as T.Mesh);
    const valid = sources.every((m) => m?.geometry?.hasAttribute('color'));
    root.traverse((o) => {
      if (o instanceof T.Mesh) {
        if (this.disposed || !valid || !sources.includes(o)) o.geometry.dispose();
        for (const mat of [o.material].flat()) mat.dispose();
      }
    });
    if (this.disposed || !valid) atlas?.dispose();
    if (this.disposed) return;
    if (!valid) throw new Error('Incomplete storefront kit');
    const enamel = new T.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.6 });
    enamel.name = 'street-enamel';
    const add = (geometry: T.BufferGeometry, material: T.Material, n: number) => {
      const m = new T.InstancedMesh(geometry, material, n);
      m.name = 'StreetFronts ' + this.batches.length;
      m.frustumCulled = false;
      m.count = 0;
      m.visible = false;
      m.instanceMatrix.setUsage(T.DynamicDrawUsage);
      this.batches.push(m);
      this.scene.add(m);
    };
    for (const m of sources) add(m.geometry, enamel, 192);
    const panel = new T.PlaneGeometry(1.06, 3.02);
    this.signs = styles.map(lettering);
    for (const sign of this.signs) add(panel, sign, 384);
    if (atlas) {
      this.windows = shopWindows(atlas, 192);
      add(this.windows.pane, this.windows.material, 192);
    }
  }
  /** Frame a real street window for a short showcase shot. No changes to player or world state. */
  findShop(p: T.Vector3, room: number) {
    let nearest: Bay | undefined;
    let distance = Infinity;
    for (const list of this.cells.values())
      for (const b of list) {
        if (b.counter || b.room !== room) continue;
        const d = (b.x - p.x) ** 2 + (b.z - p.z) ** 2;
        if (d < distance) {
          nearest = b;
          distance = d;
        }
      }
    return nearest;
  }
  get counts() {
    return this.batches.map((m) => m.count);
  }
  update(p: T.Vector3, night: number, small: boolean, slots: readonly (Breach | null)[]) {
    if (!this.batches.length) return;
    for (const sign of this.signs) sign.color.setScalar(1.25 + night * 1.6);
    if (this.windows) this.windows.night.value = night;
    const x = Math.round(p.x / 4) * 4,
      z = Math.round(p.z / 4) * 4,
      high = p.y > 32;
    let serial = 0;
    for (const hit of slots) if (hit) serial = Math.max(serial, hit.serial);
    const key = [x, z, high, small, serial].join('/');
    if (key === this.key) return;
    this.key = key;
    const radius = small ? 58 : 100,
      near: Bay[] = [];
    if (!high)
      for (let i = Math.floor((x - radius) / cell); i <= Math.floor((x + radius) / cell); i++)
        for (let j = Math.floor((z - radius) / cell); j <= Math.floor((z + radius) / cell); j++) {
          const bucket = this.cells.get(i + ',' + j);
          if (!bucket) continue;
          for (const b of bucket) {
            const dx = x - b.x,
              dz = z - b.z;
            b.distance = dx * dx + dz * dz;
            if (
              b.distance > radius * radius ||
              dx * Math.sin(b.yaw) + dz * Math.cos(b.yaw) < -5 ||
              (serial && breached(b, slots))
            )
              continue;
            near.push(b);
          }
        }
    near.sort((a, b) => a.distance - b.distance);
    for (const m of this.batches) m.count = 0;
    const put = (idx: number, b: Bay, y: number, scale = 1, out = 0, side = 0) => {
      const m = this.batches[idx];
      this.matrix.makeRotationY(b.yaw + (side * Math.PI) / 2).scale(this.scale.set(scale, 1, 1));
      this.matrix.setPosition(
        b.x + Math.sin(b.yaw) * out + Math.cos(b.yaw) * side * 0.114,
        y,
        b.z + Math.cos(b.yaw) * out - Math.sin(b.yaw) * side * 0.114,
      );
      if (idx < parts.length) m.setColorAt(m.count, finishes[b.finish]);
      m.setMatrixAt(m.count++, this.matrix);
    };
    for (const b of near.slice(0, small ? 64 : 192)) {
      const width = b.w / 5.5;
      put(b.counter ? 4 : 0, b, 0.025, width);
      if (!b.counter && this.windows) {
        const idx = parts.length + styles.length;
        this.windows.set(this.batches[idx].count, b.room);
        put(idx, b, 0.025, width);
      }
      if (b.balcony) put(1, b, 3.48, width);
      if (b.h >= 4.3) put(2, b, b.h - 0.73, width);
      if (b.sign >= 0) {
        put(3, b, 3.85);
        for (const side of [-1, 1]) put(parts.length + b.sign, b, 5.58, 1, 1.005, side);
      }
    }
    this.windows?.flush();
    for (const m of this.batches) {
      m.visible = m.count > 0;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
  dispose() {
    this.disposed = true;
    this.windows?.dispose();
    for (const m of this.batches) {
      m.removeFromParent();
      m.dispose();
    }
    for (const g of new Set(this.batches.map((m) => m.geometry))) g.dispose();
    for (const material of new Set(this.batches.flatMap((m) => m.material))) material.dispose();
    for (const m of this.signs) m.map?.dispose();
    this.batches = [];
    this.cells.clear();
  }
}
